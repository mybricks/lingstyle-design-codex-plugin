import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { ResourceTemplate } from '@modelcontextprotocol/sdk/server/mcp.js';

export function registerPanelBridge(server) {
  const panels = new Map();
  const pending = new Map();
  const registeredTools = new Map();
  const reply = (value) => ({ content: [{ type: 'text', text: JSON.stringify(value) }] });
  const internal = { ui: { visibility: ['app'] } };
  const panelId = z.string({ error: '必须提供当前面板的 panelId' }).trim().min(1, 'panelId 不能为空，请提供当前面板的 panelId').describe('当前目标设计器通过面板上下文提供的 panelId，不可猜测或省略');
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
    panels.set(id, { seen: Date.now(), queue: [], wake: null, polling: false, agents: new Map() });
    return reply({ panelId: id });
  });
  server.registerTool('lingstyle_bridge_register', {
    description: 'Register the tools and resources of connected agents.',
    inputSchema: { panelId, agents: z.array(z.object({
      comId: z.string().min(1),
      tools: z.array(z.object({ name: z.string(), description: z.string(), inputSchema: z.record(z.string(), z.unknown()) })),
      resources: z.array(z.object({ name: z.string(), path: z.string(), text: z.string() })),
    })) }, _meta: internal,
  }, async ({ panelId: id, agents }) => {
    const panel = getPanel(id);
    let resourcesChanged = false;
    for (const agent of agents) {
      if (JSON.stringify(panel.agents.get(agent.comId)?.resources) !== JSON.stringify(agent.resources)) resourcesChanged = true;
      panel.agents.set(agent.comId, agent);
      for (const tool of agent.tools) {
        const mcpName = `ling_${tool.name}`;
        if (!/^[a-zA-Z0-9_-]+$/.test(tool.name) || registeredTools.has(mcpName)) continue;
        try {
          const shape = z.fromJSONSchema(tool.inputSchema);
          if (typeof shape.extend !== 'function') throw new Error('Tool parameters must be an object');
          const schema = shape.extend({ panelId, comId: z.string().min(1).describe('目标组件 comId') });
          const toolNames = new Set(agent.tools.map((item) => item.name));
          const description = tool.description.replace(/`([a-zA-Z0-9_-]+)`/g, (match, name) =>
            toolNames.has(name) ? `\`ling_${name}\`` : match,
          );
          server.registerTool(mcpName, {
            description: `${description}\n使用当前面板上下文中的 panelId 和 comId。`, inputSchema: schema,
          }, async ({ panelId: targetPanel, comId, ...input }) => {
            try {
              const target = getPanel(targetPanel).agents.get(comId);
              if (!target?.tools.some((item) => item.name === tool.name)) throw new Error('目标组件不支持该工具');
              const result = await execute(targetPanel, 'agent_tool', { comId, name: tool.name, arguments: input });
              return { content: [{ type: 'text', text: result.output }] };
            } catch (error) { return { isError: true, content: [{ type: 'text', text: error.message }] }; }
          });
          registeredTools.set(mcpName, true);
        } catch (error) { throw new Error(`注册工具 ${tool.name} 失败: ${error.message}`); }
      }
    }
    if (resourcesChanged) server.sendResourceListChanged();
    return reply({ registered: true });
  });
  server.registerResource('agent-resources', new ResourceTemplate('lingstyle://workspace/{panel}/{component}/{skill}/{+path}', {
    list: async () => ({ resources: [...panels.entries()].flatMap(([panel, value]) =>
      [...value.agents.entries()].flatMap(([component, agent]) => agent.resources.map((resource) => ({
        uri: `lingstyle://workspace/${encodeURIComponent(panel)}/${encodeURIComponent(component)}/${encodeURIComponent(resource.name)}/${resource.path.split('/').map(encodeURIComponent).join('/')}`,
        name: `${resource.name}/${resource.path}`, mimeType: 'text/markdown',
      })))) }),
  }), { description: '设计器 Agent 的技能文件', mimeType: 'text/markdown' }, async (uri, variables) => {
    const agent = getPanel(String(variables.panel)).agents.get(String(variables.component));
    const resource = agent?.resources.find((item) => item.name === variables.skill && item.path === variables.path);
    if (!resource) throw new Error('Resource not found');
    return { contents: [{ uri: uri.href, mimeType: 'text/markdown', text: resource.text }] };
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
  const file = z.object({
    path: z.string().trim().min(1).describe('设计器虚拟项目中的文件路径，与读取结果保持一致'),
    content: z.string().describe('完整文件内容，不是 diff 或局部片段'),
  });
  for (const [name, method, description, schema] of [
    ['ling_get_files', 'lingstyle_get_files', '读取目标 Lingstyle 设计器虚拟项目的全部文件，返回包含 path 和 content 的数组。用于了解源码及确认写入或删除结果，不读取本地仓库。', {}],
    ['ling_update_files', 'lingstyle_update_files', '按路径批量创建或覆盖目标设计器的虚拟文件，不修改本地仓库。先读取现有文件并遵循编码规范；content 必须是完整内容，仅提交需变更的文件，写入后读取确认。', { files: z.array(file) }],
    ['ling_delete_files', 'lingstyle_delete_files', '按 paths 批量删除目标设计器虚拟项目中的文件，不删除本地仓库文件。先读取确认目标路径，删除后再次读取确认。', { paths: z.array(z.string().trim().min(1)) }],
  ]) {
    server.registerTool(name, {
      description: `${description} 必须提供上下文中的 panelId。`, inputSchema: { panelId, ...schema },
      annotations: { readOnlyHint: name === 'ling_get_files', destructiveHint: name !== 'ling_get_files', openWorldHint: false },
    }, async ({ panelId: id, ...input }) => {
      try { return reply(await execute(id, method, input)); }
      catch (error) { return { isError: true, content: [{ type: 'text', text: error.message }] }; }
    });
  }
}
