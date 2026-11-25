import { registerDesignerContext } from './model-context';
import type { App } from '@modelcontextprotocol/ext-apps';
import { createFileTools } from './file-tools';

export function startServerBridge(client: App, onPanelIdChange: (panelId: string | null) => void) {
  let stopped = false;
  let panelId: string | undefined;
  let unregisterContext: (() => void) | undefined;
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
        while (!stopped) {
          const { command } = await call('lingstyle_bridge_poll', { panelId });
          if (stopped) break;
          if (!command) continue;
          let result: unknown;
          let error: string | undefined;
          try {
            const tool = tools.find((item) => item.name === command.method);
            if (!tool) throw new Error('Unknown file operation');
            result = await tool.execute(command.input);
          } catch (cause) { error = cause instanceof Error ? cause.message : String(cause); }
          await call('lingstyle_bridge_result', { panelId, requestId: command.requestId, ...(error ? { error } : { result }) });
        }
      } catch (error) {
        if (!stopped) console.error('Lingstyle MCP bridge disconnected', error);
      } finally {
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
    unregisterContext?.();
    onPanelIdChange(null);
    if (panelId) void call('lingstyle_bridge_disconnect', { panelId }).catch(() => {});
  };
}
