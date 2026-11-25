import { registerDesignerContext } from './model-context';
import type { App } from '@modelcontextprotocol/ext-apps';
import { createFileTools } from './file-tools';
import { getCodexAgent, getCodexAgents } from './codex-agent';

export function startServerBridge(client: App, onPanelIdChange: (panelId: string | null) => void) {
  let stopped = false;
  let panelId: string | undefined;
  let unregisterContext: (() => void) | undefined;
  let registration: ReturnType<typeof setInterval> | undefined;
  let registering = false;
  const tools = createFileTools();
  async function call(name: string, args: Record<string, unknown>) {
    const result = await client.callServerTool({ name, arguments: args });
    if (result.isError) throw new Error(JSON.stringify(result.content));
    const block = result.content.find((item) => item.type === 'text');
    if (!block || block.type !== 'text') throw new Error('Missing bridge response');
    return JSON.parse(block.text);
  }
  async function run() {
    while (!stopped) {
      try {
        panelId = (await call('lingstyle_bridge_connect', {})).panelId;
        if (stopped) break;
        if (!panelId) throw new Error('Missing panelId');
        const context = registerDesignerContext(client, panelId);
        unregisterContext = context.dispose;
        await context.ready;
        if (stopped) break;
        onPanelIdChange(panelId);
        registration = setInterval(async () => {
          if (registering || !panelId) return;
          const activePanelId = panelId;
          registering = true;
          try {
            const agents = await Promise.all(getCodexAgents().map(async ([comId, agent]) => ({
              comId, tools: await agent.getToolDefinitions(), resources: await agent.getResources(),
            })));
            if (!stopped && panelId === activePanelId) {
              await call('lingstyle_bridge_register', { panelId: activePanelId, agents });
            }
          } catch (error) {
            if (!stopped) console.error('Lingstyle agent registration failed', error);
          } finally { registering = false; }
        }, 1500);
        while (!stopped) {
          const { command } = await call('lingstyle_bridge_poll', { panelId });
          if (stopped) break;
          if (!command) continue;
          let result: unknown;
          let error: string | undefined;
          try {
            if (command.method === 'agent_tool') {
              const agent = getCodexAgent(command.input.comId);
              if (!agent) throw new Error('目标组件 Agent 不存在');
              result = await agent.callTool(command.input.name, command.input.arguments);
            } else {
              const tool = tools.find((item) => item.name === command.method);
              if (!tool) throw new Error('Unknown file operation');
              result = await tool.execute(command.input);
            }
          } catch (cause) { error = cause instanceof Error ? cause.message : String(cause); }
          await call('lingstyle_bridge_result', { panelId, requestId: command.requestId, ...(error ? { error } : { result }) });
        }
      } catch (error) {
        if (!stopped) console.error('Lingstyle MCP bridge disconnected', error);
      } finally {
        if (registration) clearInterval(registration);
        registration = undefined;
        unregisterContext?.();
        unregisterContext = undefined;
        onPanelIdChange(null);
        if (panelId) await call('lingstyle_bridge_disconnect', { panelId }).catch(() => {});
        panelId = undefined;
      }
      if (!stopped) await new Promise((resolve) => setTimeout(resolve, 1000));
    }
  }
  void run();
  return () => {
    stopped = true;
    if (registration) clearInterval(registration);
    unregisterContext?.();
    onPanelIdChange(null);
    if (panelId) void call('lingstyle_bridge_disconnect', { panelId }).catch(() => {});
  };
}
