import { randomUUID } from 'node:crypto';
import { z } from 'zod';

export function registerPanelBridge(server) {
  const panels = new Map();
  const pending = new Map();
  const reply = (value) => ({ content: [{ type: 'text', text: JSON.stringify(value) }] });
  const internal = { ui: { visibility: ['app'] } };
  const panelId = z.string({ error: '必须提供当前面板的 panelId' }).trim().min(1, 'panelId 不能为空，请提供当前面板的 panelId');
  const getPanel = (id) => {
    const panel = panels.get(id);
    if (!panel || Date.now() - panel.seen > 30000) throw new Error('面板未连接或已断开，请重新打开面板');
    return panel;
  };
  server.registerTool('lingstyle_bridge_connect', {
    description: 'Connect a live Lingstyle panel.', inputSchema: {}, _meta: internal,
  }, async () => {
    for (const [key, panel] of panels) if (Date.now() - panel.seen > 30000) panels.delete(key);
    const id = randomUUID();
    panels.set(id, { seen: Date.now(), queue: [], wake: null, polling: false });
    return reply({ panelId: id });
  });
  server.registerTool('lingstyle_bridge_poll', {
    description: 'Wait for a file operation for this panel.', inputSchema: { panelId }, _meta: internal,
  }, async ({ panelId: id }) => {
    const panel = getPanel(id);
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
    inputSchema: { panelId, requestId: z.string(), result: z.unknown().optional(), error: z.string().optional() },
    _meta: internal,
  }, async ({ panelId: id, requestId, result, error }) => {
    const request = pending.get(requestId);
    if (!request || request.panelId !== id) return reply({ accepted: false });
    error ? request.reject(new Error(error)) : request.resolve(result);
    return reply({ accepted: true });
  });
  server.registerTool('lingstyle_bridge_disconnect', {
    description: 'Disconnect a Lingstyle panel.', inputSchema: { panelId }, _meta: internal,
  }, async ({ panelId: id }) => {
    const panel = panels.get(id);
    panel?.wake?.();
    panels.delete(id);
    for (const request of pending.values()) if (request.panelId === id) request.reject(new Error('面板已关闭'));
    return reply({ disconnected: true });
  });

  async function execute(id, method, input) {
    if (typeof id !== 'string' || !id.trim()) throw new Error('必须提供当前面板的 panelId');
    const panel = getPanel(id);
    const requestId = randomUUID();
    let timer;
    try {
      return await new Promise((resolve, reject) => {
        timer = setTimeout(() => reject(new Error('面板操作超时；写入可能已执行，请读取文件确认后再重试')), 25000);
        pending.set(requestId, { panelId: id, resolve, reject });
        panel.queue.push({ requestId, method, input });
        panel.wake?.();
      });
    } finally {
      clearTimeout(timer);
      pending.delete(requestId);
      panel.queue = panel.queue.filter((command) => command.requestId !== requestId);
    }
  }
  const file = z.object({ path: z.string().trim().min(1), content: z.string() });
  for (const [name, description, schema] of [
    ['lingstyle_get_files', '读取已打开 Lingstyle 设计器的全部虚拟文件。必须传入当前面板的 panelId。', {}],
    ['lingstyle_update_files', '创建或覆盖设计器虚拟文件。先读取现有文件；content 必须是完整内容，写入后读取确认。', { files: z.array(file) }],
    ['lingstyle_delete_files', '按路径删除设计器虚拟文件。', { paths: z.array(z.string().trim().min(1)) }],
  ]) {
    server.registerTool(name, {
      description: `${description} 必须提供上下文中的 panelId。`, inputSchema: { panelId, ...schema },
      annotations: { readOnlyHint: name === 'lingstyle_get_files', destructiveHint: name !== 'lingstyle_get_files', openWorldHint: false },
    }, async ({ panelId: id, ...input }) => {
      try { return reply(await execute(id, name, input)); }
      catch (error) { return { isError: true, content: [{ type: 'text', text: error.message }] }; }
    });
  }
}
