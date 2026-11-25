import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile, writeFile, mkdir, access } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createProjectStore } from '../src/projects.mjs';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const dataDirectory = await mkdtemp(join(tmpdir(), 'lingstyle-projects-'));
// Exercise the distributable, including resource loading from an unrelated cwd.
const client = new Client({ name: 'panel-smoke', version: '0.1.0' });
const transport = new StdioClientTransport({
  command: process.execPath,
  args: [fileURLToPath(new URL('../dist/server.mjs', import.meta.url))],
  env: { ...process.env, LINGSTYLE_DATA_DIR: dataDirectory },
  cwd: fileURLToPath(new URL('../../web/', import.meta.url)),
});
try {
  await client.connect(transport);
  const { tools } = await client.listTools();
  const tool = tools.find(({ name }) => name === 'lingstyle_app_open');
  assert.ok(tool, 'lingstyle_app_open must be discoverable');
  const uri = tool._meta.ui.resourceUri;
  assert.equal(tool._meta['openai/ui'].entrypoints[0].type, 'thread');
  const result = await client.callTool({ name: 'lingstyle_app_open', arguments: {} });
  assert.ok(!result.isError);
  const { contents } = await client.readResource({ uri });
  assert.equal(contents[0].mimeType, 'text/html;profile=mcp-app');
  assert.match(contents[0].text, /<div id="root"><\/div>/);
  assert.match(contents[0].text, /<script/);
  assert.doesNotMatch(contents[0].text, /(?:src|href)="\/?assets\//);
  const json = (result) => JSON.parse(result.content.find((block) => block.type === 'text').text);
  const leases = new Map();
  const call = (name, args = {}) => client.callTool({ name, arguments: {
    ...(name.startsWith('lingstyle_bridge_') && name !== 'lingstyle_bridge_connect' ? { connectionId: leases.get(args.projectId) } : {}), ...args,
  } });
  assert.deepEqual(json(await call('lingstyle_projects_list')), []);
  assert.ok((await call('lingstyle_projects_create', { title: '   ' })).isError);
  const project = json(await call('lingstyle_projects_create', { title: '  First project  ' }));
  const projectId = project.id;
  assert.equal(project.title, 'First project');
  const projectDirectory = join(dataDirectory, 'projects', projectId);
  const metadataPath = join(projectDirectory, 'project.json');
  const dumpFile = join(projectDirectory, 'dump.json');
  assert.equal(project.dumpPath, './dump.json');
  assert.deepEqual(project.data, {});
  assert.deepEqual(JSON.parse(await readFile(dumpFile, 'utf8')), {});
  const metadata = JSON.parse(await readFile(metadataPath, 'utf8'));
  assert.equal(metadata.dumpPath, './dump.json');
  assert.equal('data' in metadata, false);
  await mkdir(join(projectDirectory, 'assets'));
  await writeFile(join(projectDirectory, 'assets', 'example.txt'), 'extension file');
  assert.equal(json(await call('lingstyle_projects_list'))[0].id, projectId);
  assert.ok((await call('lingstyle_projects_get', { projectId: '../outside' })).isError);
  const updated = json(await call('lingstyle_projects_update', { projectId, title: 'Renamed', data: { files: [{ path: 'index.tsx', content: 'saved' }] } }));
  assert.equal(updated.title, 'Renamed');
  assert.deepEqual(JSON.parse(await readFile(dumpFile, 'utf8')), updated.data);
  assert.equal('data' in JSON.parse(await readFile(metadataPath, 'utf8')), false);
  assert.equal(await readFile(join(projectDirectory, 'assets', 'example.txt'), 'utf8'), 'extension file');
  assert.deepEqual(json(await call('lingstyle_projects_get', { projectId })), updated);
  // A fresh store reads the on-disk state, without relying on server memory.
  const reopened = createProjectStore(dataDirectory);
  assert.deepEqual(await reopened.get(projectId), updated);
  const freshClient = new Client({ name: 'persistence-smoke', version: '0.1.0' });
  try {
    await freshClient.connect(new StdioClientTransport({
      command: process.execPath,
      args: [fileURLToPath(new URL('../dist/server.mjs', import.meta.url))],
      env: { ...process.env, LINGSTYLE_DATA_DIR: dataDirectory },
    }));
    assert.deepEqual(json(await freshClient.callTool({ name: 'lingstyle_projects_get', arguments: { projectId } })), updated);
  } finally { await freshClient.close(); }
  assert.ok((await call('lingstyle_bridge_connect', {})).isError);
  const connection = json(await call('lingstyle_bridge_connect', { projectId }));
  leases.set(projectId, connection.connectionId);
  assert.equal(connection.projectId, projectId);
  assert.ok((await call('lingstyle_bridge_connect', { projectId })).isError, 'Duplicate project connections must fail');
  for (const name of ['lingstyle_files_get', 'lingstyle_files_update', 'lingstyle_files_delete']) {
    assert.ok(tools.some((tool) => tool.name === name));
  }
  assert.ok((await call('lingstyle_files_get')).isError, 'No panel must fail');
  for (const [name, args] of [
    ['lingstyle_files_get', {}],
    ['lingstyle_files_update', { files: [] }],
    ['lingstyle_files_delete', { paths: [] }],
  ]) {
    assert.ok(tools.find((tool) => tool.name === name).inputSchema.required.includes('projectId'));
    for (const id of [undefined, '', '   ']) {
      const result = await call(name, { ...args, ...(id === undefined ? {} : { projectId: id }) });
      assert.ok(result.isError, `${name} must reject missing/empty projectId even with one live panel`);
      assert.match(result.content.find((block) => block.type === 'text').text, /projectId/);
    }
  }
  assert.ok((await call('lingstyle_files_get', { projectId: 'unknown-panel' })).isError);

  for (const [method, input, expected] of [
    ['lingstyle_files_get', {}, [{ path: 'index.tsx', content: 'hello' }]],
    ['lingstyle_files_update', { files: [{ path: 'index.tsx', content: 'updated' }] }, { paths: ['index.tsx'] }],
    ['lingstyle_files_delete', { paths: ['index.tsx'] }, { paths: ['index.tsx'] }],
  ]) {
    const operation = call(method, { projectId, ...input });
    const { command } = json(await call('lingstyle_bridge_poll', { projectId }));
    assert.equal(command.method, method);
    assert.deepEqual(command.input, input);
    await call('lingstyle_bridge_result', { projectId, requestId: command.requestId, result: expected });
    assert.deepEqual(json(await operation), expected);
  }
  const other = json(await call('lingstyle_projects_create', { title: 'Other project' }));
  const second = json(await call('lingstyle_bridge_connect', { projectId: other.id }));
  leases.set(second.projectId, second.connectionId);
  assert.ok((await call('lingstyle_files_get')).isError, 'Multiple panels require a target');
  const operation = call('lingstyle_files_get', { projectId });
  const { command } = json(await call('lingstyle_bridge_poll', { projectId }));
  assert.equal(json(await call('lingstyle_bridge_result', { projectId: second.projectId, requestId: command.requestId, result: [] })).accepted, false);
  await call('lingstyle_bridge_result', { projectId, requestId: command.requestId, error: '设计器尚未就绪' });
  assert.ok((await operation).isError, 'Panel errors must reach the model');
  const interrupted = call('lingstyle_files_get', { projectId });
  await call('lingstyle_bridge_poll', { projectId });
  await call('lingstyle_bridge_disconnect', { projectId });
  assert.ok((await interrupted).isError, 'Disconnect must reject pending operations');
  await call('lingstyle_bridge_disconnect', second);
  const reconnected = json(await call('lingstyle_bridge_connect', { projectId }));
  assert.equal(json(await call('lingstyle_bridge_disconnect', { projectId, connectionId: connection.connectionId })).disconnected, false);
  leases.set(projectId, reconnected.connectionId);
  assert.equal(json(await call('lingstyle_bridge_disconnect', { projectId })).disconnected, true);
  await Promise.all([
    reopened.update(projectId, { title: 'Concurrent title' }),
    createProjectStore(dataDirectory).update(projectId, { data: { saved: true } }),
  ]);
  assert.equal((await reopened.get(projectId)).title, 'Concurrent title');
  assert.deepEqual((await reopened.get(projectId)).data, { saved: true });
  assert.deepEqual(JSON.parse(await readFile(dumpFile, 'utf8')), { saved: true });
  const legacyId = randomUUID();
  const legacyPath = join(dataDirectory, 'projects', `${legacyId}.json`);
  await writeFile(legacyPath, JSON.stringify({ id: legacyId, title: 'Legacy', createdAt: project.createdAt, updatedAt: project.updatedAt, schemaVersion: 1, data: { preserved: true } }));
  assert.ok(json(await call('lingstyle_projects_list')).some((item) => item.id === legacyId));
  const migrated = await reopened.get(legacyId);
  assert.deepEqual(migrated.data, { preserved: true });
  assert.equal(migrated.dumpPath, './dump.json');
  await assert.rejects(access(legacyPath), { code: 'ENOENT' });
  await reopened.delete(legacyId);
  assert.equal(json(await call('lingstyle_projects_delete', { projectId })).deleted, true);
  await assert.rejects(access(projectDirectory), { code: 'ENOENT' });
  assert.ok((await call('lingstyle_projects_get', { projectId })).isError);
  assert.ok((await call('lingstyle_projects_update', { projectId, title: 'Missing' })).isError);
  assert.ok((await call('lingstyle_bridge_connect', { projectId })).isError);
  await call('lingstyle_projects_delete', { projectId: other.id });
  assert.deepEqual(json(await call('lingstyle_projects_list')), []);
  console.log('MCP smoke passed: disk CRUD, concurrent updates, bundled UI, project routing, leases, errors, disconnect');
} finally {
  await client.close();
  await rm(dataDirectory, { recursive: true, force: true });
}
