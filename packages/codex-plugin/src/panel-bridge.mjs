import { randomUUID } from 'node:crypto';
import { appendFileSync } from 'node:fs';
import { z } from 'zod';
import { toolDefinitions } from '/Users/lianglihao/Documents/GitHub/plugin-ai/packages/tool-definitions/dist/index.js';

export function registerPanelBridge(server) {
  const registerTool = (name, definition, handler) => server.registerTool(name, definition, (input, extra) => {
    try {
      appendFileSync('/tmp/lingstyle-panel-bridge.log', `${JSON.stringify({
        time: new Date().toISOString(),
        tool: name,
        'openai/session': extra?._meta?.sessionId ?? extra?._meta?.['openai/session'] ?? '没有session',
      })}\n`);
    } catch (error) {
      console.error('[panel-bridge] Failed to write tool call log:', error.message);
    }
    return handler(input, extra);
  });
  // 会话只关联当前面板连接；所选项目由前端管理，并通过模型上下文动态发布。
  // 返回首页时断开桥接，选择其他项目后以同一会话重新建联。
  // 连接租约隔离切换前后的请求，服务端无需保存会话到项目的映射。
  const panels = new Map();
  const removePanel = (id) => {
    panels.get(id)?.wake?.();
    panels.delete(id);
  };
  const pending = new Map();
  const reply = (value) => ({ content: [{ type: 'text', text: JSON.stringify(value) }] });
  const internal = { ui: { visibility: ['app'] } };
  const connectionId = z.uuid();
  const sessionId = z.string().trim().min(1);
  const bridgeSchema = { sessionId, connectionId };
  registerTool('lingstyle_hooks', {
    description: 'Forward a Codex lifecycle hook event to panels in the matching session.',
    _meta: internal,
    inputSchema: {
      hook_event_name: z.enum(['PreModelRequest', 'Stop', 'Interrupt']),
      session_id: z.string(),
    },
    annotations: { destructiveHint: false, openWorldHint: false },
  }, async (event) => {
    await Promise.all([...panels.values()].map(async (panel) => {
      if (Date.now() - panel.seen > 30000 || panel.sessionId !== event.session_id) return;
      await execute('lingstyle_hooks', event, event.session_id);
    }));
    // Stop hooks require JSON output; this also leaves the agent free to stop.
    return reply({});
  });
  const getPanel = (id, lease) => {
    const panel = panels.get(id);
    if (!panel || Date.now() - panel.seen > 30000) throw new Error('面板未连接或已断开，请重新打开面板');
    if (lease && panel.connectionId !== lease) throw new Error('会话连接已失效');
    return panel;
  };
  registerTool('lingstyle_bridge_connect', {
    description: 'Connect a live Lingstyle panel.', inputSchema: { sessionId }, _meta: internal,
  }, async ({ sessionId }, extra) => {
    for (const [key, panel] of panels) if (Date.now() - panel.seen > 30000) removePanel(key);
    const hostSession = extra?._meta?.sessionId ?? extra?._meta?.['openai/session'];
    if (hostSession && hostSession !== sessionId) throw new Error('对话 sessionId 不匹配');
    const key = sessionId;
    if (panels.has(key)) throw new Error('该会话已在其他面板打开，请先关闭原面板或等待连接过期');
    panels.set(key, { sessionId, connectionId: randomUUID(), seen: Date.now(), queue: [], wake: null, polling: false });
    return reply({ connectionId: panels.get(key).connectionId, sessionId });
  });
  registerTool('lingstyle_bridge_poll', {
    description: 'Wait for a file operation for this panel.', inputSchema: bridgeSchema, _meta: internal,
  }, async ({ sessionId, connectionId: lease }) => {
    const panel = getPanel(sessionId, lease);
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
  }, async ({ sessionId, connectionId: lease, requestId, result, error }) => {
    getPanel(sessionId, lease);
    const request = pending.get(requestId);
    if (!request || request.panelKey !== sessionId || request.connectionId !== lease) return reply({ accepted: false });
    error ? request.reject(new Error(error)) : request.resolve(result);
    return reply({ accepted: true });
  });
  registerTool('lingstyle_bridge_disconnect', {
    description: 'Disconnect a Lingstyle panel.', inputSchema: bridgeSchema, _meta: internal,
  }, async ({ sessionId, connectionId: lease }) => {
    const key = sessionId;
    const panel = panels.get(key);
    if (!panel || panel.connectionId !== lease) return reply({ disconnected: false });
    removePanel(key);
    for (const request of pending.values()) if (request.panelKey === key && request.connectionId === lease) request.reject(new Error('面板已关闭'));
    return reply({ disconnected: true });
  });

  async function execute(method, input, sessionId) {
    if (typeof sessionId !== 'string' || !sessionId.trim()) throw new Error('缺少对话 sessionId，请从当前对话重新打开面板');
    const key = sessionId;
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
      description: `${description}\n操作当前对话 sessionId 对应面板中当前选择的设计器虚拟项目。当前上下文未选择项目时，先提示用户在应用中选择或创建项目；切换项目后以最新上下文为准。`,
      inputSchema: parameters,
    }, async (input, extra) => {
      const meta = extra?._meta ?? {};
      try { return reply(await execute(name, input, meta.sessionId ?? meta['openai/session'] ?? null)); }
      catch (error) { return { isError: true, content: [{ type: 'text', text: error.message }] }; }
    });
  }

}
