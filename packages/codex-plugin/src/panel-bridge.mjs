import { randomUUID } from 'node:crypto';
import { appendFileSync } from 'node:fs';
import { z } from 'zod';
import { toolDefinitions } from '/Users/lianglihao/Documents/GitHub/plugin-ai/packages/tool-definitions/dist/index.js';
import { projectIdSchema } from './projects.mjs';

export function registerPanelBridge(server, projects) {
  const registerTool = (name, definition, handler) => server.registerTool(name, definition, (input, extra) => {
    try {
      appendFileSync('/tmp/lingstyle-panel-bridge.log', `${JSON.stringify({
        time: new Date().toISOString(),
        tool: name,
        'openai/session': extra?._meta?.['openai/session'] ?? '没有session',
      })}\n`);
    } catch (error) {
      console.error('[panel-bridge] Failed to write tool call log:', error.message);
    }
    return handler(input, extra);
  });
  const panelKey = (sessionId, projectId) => JSON.stringify([sessionId, projectId]);
  const panels = new Map();
  const removePanel = (id) => {
    panels.get(id)?.wake?.();
    panels.delete(id);
  };
  const pending = new Map();
  const reply = (value) => ({ content: [{ type: 'text', text: JSON.stringify(value) }] });
  const internal = { ui: { visibility: ['app'] } };
  const projectId = projectIdSchema;
  const connectionId = z.uuid();
  const sessionId = z.string().trim().min(1);
  const bridgeSchema = { projectId, sessionId, connectionId };
  registerTool('lingstyle_hooks', {
    description: 'Forward a Codex lifecycle hook event to panels in the matching session.',
    _meta: internal,
    inputSchema: {
      hook_event_name: z.enum(['UserPromptSubmit', 'Stop']),
      session_id: z.string(),
    },
    annotations: { destructiveHint: false, openWorldHint: false },
  }, async (event) => {
    await Promise.all([...panels.values()].map(async (panel) => {
      if (Date.now() - panel.seen > 30000 || panel.sessionId !== event.session_id) return;
      await execute(panel.projectId, 'lingstyle_hooks', event, event.session_id);
    }));
    // Stop hooks require JSON output; this also leaves the agent free to stop.
    return reply({});
  });
  const getPanel = (id, lease) => {
    const panel = panels.get(id);
    if (!panel || Date.now() - panel.seen > 30000) throw new Error('面板未连接或已断开，请重新打开面板');
    if (lease && panel.connectionId !== lease) throw new Error('项目连接已失效');
    return panel;
  };
  registerTool('lingstyle_bridge_connect', {
    description: 'Connect a live Lingstyle panel.', inputSchema: { projectId, sessionId }, _meta: internal,
  }, async ({ projectId: id, sessionId }, extra) => {
    for (const [key, panel] of panels) if (Date.now() - panel.seen > 30000) removePanel(key);
    await projects.get(id);
    const hostSession = extra?._meta?.['openai/session'];
    if (hostSession && hostSession !== sessionId) throw new Error('对话 sessionId 不匹配');
    const key = panelKey(sessionId, id);
    if (panels.has(key)) throw new Error('该项目已在其他面板打开，请先关闭原面板或等待连接过期');
    panels.set(key, { sessionId, projectId: id, connectionId: randomUUID(), seen: Date.now(), queue: [], wake: null, polling: false });
    return reply({ projectId: id, connectionId: panels.get(key).connectionId, sessionId });
  });
  registerTool('lingstyle_bridge_poll', {
    description: 'Wait for a file operation for this panel.', inputSchema: bridgeSchema, _meta: internal,
  }, async ({ projectId: id, sessionId, connectionId: lease }) => {
    const panel = getPanel(panelKey(sessionId, id), lease);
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
  registerTool('lingstyle_bridge_result', {
    description: 'Return a panel file operation result.',
    inputSchema: { ...bridgeSchema, requestId: z.string(), result: z.unknown().optional(), error: z.string().optional() },
    _meta: internal,
  }, async ({ projectId: id, sessionId, connectionId: lease, requestId, result, error }) => {
    getPanel(panelKey(sessionId, id), lease);
    const request = pending.get(requestId);
    if (!request || request.panelKey !== panelKey(sessionId, id) || request.connectionId !== lease) return reply({ accepted: false });
    error ? request.reject(new Error(error)) : request.resolve(result);
    return reply({ accepted: true });
  });
  registerTool('lingstyle_bridge_disconnect', {
    description: 'Disconnect a Lingstyle panel.', inputSchema: bridgeSchema, _meta: internal,
  }, async ({ projectId: id, sessionId, connectionId: lease }) => {
    const key = panelKey(sessionId, id);
    const panel = panels.get(key);
    if (!panel || panel.connectionId !== lease) return reply({ disconnected: false });
    removePanel(key);
    for (const request of pending.values()) if (request.panelKey === key && request.connectionId === lease) request.reject(new Error('面板已关闭'));
    return reply({ disconnected: true });
  });

  async function execute(id, method, input, sessionId) {
    if (typeof id !== 'string' || !id.trim()) throw new Error('必须提供当前面板的 projectId');
    if (typeof sessionId !== 'string' || !sessionId.trim()) throw new Error('缺少对话 sessionId，请从当前对话重新打开面板');
    const key = panelKey(sessionId, id);
    const panel = getPanel(key);
    const requestId = randomUUID();
    let timer;
    try {
      return await new Promise((resolve, reject) => {
        timer = setTimeout(() => reject(new Error('面板操作超时；写入可能已执行，请读取文件确认后再重试')), 25000);
        pending.set(requestId, { panelKey: key, connectionId: panel.connectionId, resolve, reject });
        panel.queue.push({ requestId, method, input, sessionId });
        panel.wake?.();
      });
    } finally {
      clearTimeout(timer);
      pending.delete(requestId);
      panel.queue = panel.queue.filter((command) => command.requestId !== requestId);
    }
  }
  for (const { name, description, parameters } of Object.values(toolDefinitions)) {
    registerTool(name, {
      description: `${description}\n操作当前 Lingstyle 设计器的虚拟项目，必须提供上下文中的 projectId。`,
      inputSchema: parameters.extend({ projectId }),
    }, async ({ projectId: id, ...input }, extra) => {
      const meta = extra?._meta ?? {};
      try { return reply(await execute(id, name, input, meta.sessionId ?? null,)); }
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
  //   }, async ({ projectId: id, ...input }, extra) => {
  //     try { return reply(await execute(id, name, input, extra?._meta?.['openai/session'])); }
  //     catch (error) { return { isError: true, content: [{ type: 'text', text: error.message }] }; }
  //   });
  // }
}
