import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { toolDefinitions } from '/Users/lianglihao/Documents/GitHub/plugin-ai/packages/tool-definitions/dist/index.js';
import { projectIdSchema } from './projects.mjs';

export function registerPanelBridge(server, projects) {
  const panels = new Map();
  const pending = new Map();
  const reply = (value) => ({ content: [{ type: 'text', text: JSON.stringify(value) }] });
  const internal = { ui: { visibility: ['app'] } };
  const projectId = projectIdSchema;
  const connectionId = z.uuid();
  const getPanel = (id, lease) => {
    const panel = panels.get(id);
    if (!panel || Date.now() - panel.seen > 30000) throw new Error('面板未连接或已断开，请重新打开面板');
    if (lease && panel.connectionId !== lease) throw new Error('项目连接已失效');
    return panel;
  };
  server.registerTool('lingstyle_bridge_connect', {
    description: 'Connect a live Lingstyle panel.', inputSchema: { projectId }, _meta: internal,
  }, async ({ projectId: id }) => {
    for (const [key, panel] of panels) if (Date.now() - panel.seen > 30000) panels.delete(key);
    await projects.get(id);
    if (panels.has(id)) throw new Error('该项目已在其他面板打开，请先关闭原面板或等待连接过期');
    panels.set(id, { connectionId: randomUUID(), seen: Date.now(), queue: [], wake: null, polling: false });
    return reply({ projectId: id, connectionId: panels.get(id).connectionId });
  });
  server.registerTool('lingstyle_bridge_poll', {
    description: 'Wait for a file operation for this panel.', inputSchema: { projectId, connectionId }, _meta: internal,
  }, async ({ projectId: id, connectionId: lease }) => {
    const panel = getPanel(id, lease);
    if (panel.polling) throw new Error('Panel already polling');
    panel.polling = true;
    panel.seen = Date.now();
    try {
      if (!panel.queue.length) await new Promise((resolve) => {
        const timer = setTimeout(resolve, 20000);
        panel.wake = () => { clearTimeout(timer); resolve(); };
      });
      panel.seen = Date.now();
      return reply({ command: panel.queue.shift() ?? null });
    } finally { panel.wake = null; panel.polling = false; }
  });
  server.registerTool('lingstyle_bridge_result', {
    description: 'Return a panel file operation result.',
    inputSchema: { projectId, connectionId, requestId: z.string(), result: z.unknown().optional(), error: z.string().optional() },
    _meta: internal,
  }, async ({ projectId: id, connectionId: lease, requestId, result, error }) => {
    getPanel(id, lease);
    const request = pending.get(requestId);
    if (!request || request.projectId !== id) return reply({ accepted: false });
    error ? request.reject(new Error(error)) : request.resolve(result);
    return reply({ accepted: true });
  });
  server.registerTool('lingstyle_bridge_disconnect', {
    description: 'Disconnect a Lingstyle panel.', inputSchema: { projectId, connectionId }, _meta: internal,
  }, async ({ projectId: id, connectionId: lease }) => {
    const panel = panels.get(id);
    if (!panel || panel.connectionId !== lease) return reply({ disconnected: false });
    panel?.wake?.();
    panels.delete(id);
    for (const request of pending.values()) if (request.projectId === id) request.reject(new Error('面板已关闭'));
    return reply({ disconnected: true });
  });

  async function execute(id, method, input) {
    if (typeof id !== 'string' || !id.trim()) throw new Error('必须提供当前面板的 projectId');
    const panel = getPanel(id);
    const requestId = randomUUID();
    let timer;
    try {
      return await new Promise((resolve, reject) => {
        timer = setTimeout(() => reject(new Error('面板操作超时；写入可能已执行，请读取文件确认后再重试')), 25000);
        pending.set(requestId, { projectId: id, resolve, reject });
        panel.queue.push({ requestId, method, input });
        panel.wake?.();
      });
    } finally {
      clearTimeout(timer);
      pending.delete(requestId);
      panel.queue = panel.queue.filter((command) => command.requestId !== requestId);
    }
  }
  for (const { name, description, parameters } of Object.values(toolDefinitions)) {
    server.registerTool(name, {
      description: `${description}\n操作当前 Lingstyle 设计器的虚拟项目，必须提供上下文中的 projectId。`,
      inputSchema: parameters.extend({ projectId }),
    }, async ({ projectId: id, ...input }) => {
      try { return reply(await execute(id, name, input)); }
      catch (error) { return { isError: true, content: [{ type: 'text', text: error.message }] }; }
    });
  }

  const file = z.object({
    path: z.string().trim().min(1).describe('设计器虚拟项目中的文件路径，与读取结果保持一致'),
    content: z.string().describe('完整文件内容，不是 diff 或局部片段'),
  });
  // for (const [name, description, schema] of [
  //   ['lingstyle_files_get', '读取目标 Lingstyle 设计器虚拟项目的全部文件，返回包含 path 和 content 的数组。用于了解源码及确认写入或删除结果，不读取本地仓库。', {}],
  //   ['lingstyle_files_update', '按路径批量创建或覆盖目标设计器的虚拟文件，不修改本地仓库。先读取现有文件并遵循编码规范；content 必须是完整内容，仅提交需变更的文件，写入后读取确认。', { files: z.array(file) }],
  //   ['lingstyle_files_delete', '按 paths 批量删除目标设计器虚拟项目中的文件，不删除本地仓库文件。先读取确认目标路径，删除后再次读取确认。', { paths: z.array(z.string().trim().min(1)) }],
  // ]) {
  //   server.registerTool(name, {
  //     description: `${description} 必须提供上下文中的 projectId。`, inputSchema: { projectId, ...schema },
  //     annotations: { readOnlyHint: name === 'lingstyle_files_get', destructiveHint: name !== 'lingstyle_files_get', openWorldHint: false },
  //   }, async ({ projectId: id, ...input }) => {
  //     try { return reply(await execute(id, name, input)); }
  //     catch (error) { return { isError: true, content: [{ type: 'text', text: error.message }] }; }
  //   });
  // }
}
