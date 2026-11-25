import { randomUUID } from 'node:crypto';
import { mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { z } from 'zod';

export const projectIdSchema = z.uuid().describe('已创建项目的 projectId');
const titleSchema = z.string().trim().min(1).max(120);
const reply = (value) => ({ content: [{ type: 'text', text: JSON.stringify(value) }] });

export function createProjectStore(directory = process.env.LINGSTYLE_DATA_DIR || join(homedir(), '.lingstyle-design')) {
  const root = join(resolve(directory), 'projects');
  const pathFor = (id) => join(root, projectIdSchema.parse(id));
  const dumpPath = './dump.json';
  // 同一项目的变更使用目录锁，支持多个 MCP 进程共享数据目录。
  async function mutate(id, operation) {
    await mkdir(root, { recursive: true, mode: 0o700 });
    const lock = `${pathFor(id)}.lock`;
    const deadline = Date.now() + 5000;
    while (true) {
      try { await mkdir(lock); break; }
      catch (error) {
        if (error.code !== 'EEXIST') throw error;
        if (Date.now() >= deadline) throw new Error('项目正在写入，请稍后重试；若服务异常退出，请检查项目锁目录');
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
    }
    try { return await operation(); }
    finally { await rm(lock, { recursive: true, force: true }); }
  }
  async function writeJson(target, value) {
    const temporary = `${target}.${randomUUID()}.tmp`;
    try {
      await writeFile(temporary, JSON.stringify(value, null, 2), { encoding: 'utf8', mode: 0o600 });
      await rename(temporary, target);
    } finally { await rm(temporary, { force: true }); }
  }
  // 先写完整临时目录，再发布项目，避免列表看到创建了一半的项目。
  async function publish(metadata, data) {
    const target = pathFor(metadata.id);
    const temporary = `${target}.${randomUUID()}.tmp`;
    try {
      await mkdir(temporary, { mode: 0o700 });
      await writeJson(join(temporary, 'dump.json'), data);
      await writeJson(join(temporary, 'project.json'), metadata);
      await rename(temporary, target);
    } finally { await rm(temporary, { recursive: true, force: true }); }
  }
  async function readMetadata(id) {
    try { return JSON.parse(await readFile(join(pathFor(id), 'project.json'), 'utf8')); }
    catch (error) {
      if (error.code !== 'ENOENT') throw error;
      // 兼容上一版的 projects/<id>.json，迁移成功后再移除旧文件。
      const legacyPath = `${pathFor(id)}.json`;
      let legacy;
      try { legacy = JSON.parse(await readFile(legacyPath, 'utf8')); }
      catch (cause) {
        if (cause.code === 'ENOENT') throw new Error('项目不存在');
        throw cause;
      }
      const { data, ...info } = legacy;
      const metadata = { ...info, id, dumpPath };
      await publish(metadata, data ?? {});
      await rm(legacyPath);
      return metadata;
    }
  }
  async function read(id) {
    const metadata = await readMetadata(id);
    // 固定读取项目目录内的 dump，不接受基础信息中的任意文件路径。
    const data = JSON.parse(await readFile(join(pathFor(id), 'dump.json'), 'utf8'));
    return { ...metadata, data };
  }
  const get = (id) => mutate(id, () => read(id));
  return {
    get,
    async list() {
      await mkdir(root, { recursive: true, mode: 0o700 });
      const entries = await readdir(root, { withFileTypes: true });
      const ids = new Set(entries.flatMap((entry) => {
        const id = entry.isDirectory() ? entry.name : entry.isFile() && entry.name.endsWith('.json') ? entry.name.slice(0, -5) : '';
        return projectIdSchema.safeParse(id).success ? [id] : [];
      }));
      const projects = [];
      for (const id of ids) {
        try {
          const metadata = await mutate(id, () => readMetadata(id));
          projects.push(metadata);
        } catch (error) {
          if (error.message !== '项目不存在') throw error;
        }
      }
      return projects.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    },
    async create(title) {
      title = titleSchema.parse(title);
      const id = randomUUID();
      const now = new Date().toISOString();
      return mutate(id, async () => {
        const metadata = { id, title, createdAt: now, updatedAt: now, schemaVersion: 1, dumpPath };
        await publish(metadata, {});
        return { ...metadata, data: {} };
      });
    },
    async update(id, changes) {
      return mutate(id, async () => {
        const { data, ...metadata } = await read(id);
        const next = { ...metadata,
          ...(changes.title === undefined ? {} : { title: titleSchema.parse(changes.title) }),
          updatedAt: new Date().toISOString() };
        if (changes.data !== undefined) await writeJson(join(pathFor(id), 'dump.json'), changes.data);
        await writeJson(join(pathFor(id), 'project.json'), next);
        return { ...next, data: changes.data === undefined ? data : changes.data };
      });
    },
    async delete(id) {
      return mutate(id, async () => {
        await readMetadata(id);
        await rm(pathFor(id), { recursive: true });
        return { projectId: id, deleted: true };
      });
    },
  };
}

export function registerProjectTools(server, store) {
  const internal = { ui: { visibility: ['app'] } };
  for (const [name, description, inputSchema, action, readOnly] of [
    ['lingstyle_projects_list', '列出本机持久化项目。', {}, () => store.list(), true],
    ['lingstyle_projects_create', '创建并持久化项目，由服务端生成项目 ID。', { title: titleSchema }, ({ title }) => store.create(title), false],
    ['lingstyle_projects_get', '读取项目及保存的数据。', { projectId: projectIdSchema }, ({ projectId }) => store.get(projectId), true],
    ['lingstyle_projects_update', '更新项目标题或完整项目数据。', { projectId: projectIdSchema, title: titleSchema.optional(), data: z.json().optional() }, ({ projectId, ...changes }) => store.update(projectId, changes), false],
    ['lingstyle_projects_delete', '永久删除本机项目。', { projectId: projectIdSchema }, ({ projectId }) => store.delete(projectId), false],
  ]) {
    server.registerTool(name, { description, inputSchema, _meta: internal,
      annotations: { readOnlyHint: readOnly, destructiveHint: name === 'lingstyle_projects_delete', openWorldHint: false },
    }, async (input) => {
      try { return reply(await action(input)); }
      catch (error) { return { isError: true, content: [{ type: 'text', text: error.message }] }; }
    });
  }
}
