import { registerDesignerContext } from './model-context';
import type { App } from '@modelcontextprotocol/ext-apps';
import { getCodexAgent } from './codex-agent';

export function startServerBridge(client: App, targetProjectId: string, sessionId: string, onProjectIdChange: (projectId: string | null) => void, onError: (message: string) => void) {
  let stopped = false;
  const projectId = targetProjectId;
  let connectionId: string | undefined;
  let unregisterContext: (() => void) | undefined;

  async function call(name: string, args: Record<string, unknown>) {
    const result = await client.callServerTool({ name, arguments: { ...args, sessionId } });
    if (result.isError) throw new Error(JSON.stringify(result.content));
    const block = result.content.find((item) => item.type === 'text');
    if (!block || block.type !== 'text') throw new Error('Missing bridge response');
    return JSON.parse(block.text);
  }
  async function run() {
    while (!stopped) {
      try {
        const connection = await call('lingstyle_bridge_connect', { projectId });
        connectionId = connection.connectionId;
        console.log('connection', connection)
        if (stopped) break;
        // console.log('[Lingstyle tool extra]', 'lingstyle_bridge_connect', connection.extra);
        if (!connectionId) throw new Error('Missing connectionId');
        const context = registerDesignerContext(client, projectId);
        unregisterContext = context.dispose;
        await context.ready;
        if (stopped) break;
        onProjectIdChange(projectId);
        while (!stopped) {
          const { command } = await call('lingstyle_bridge_poll', { projectId, connectionId });
          if (stopped) break;
          if (!command) continue;
          console.log('[Lingstyle tool 🚀]', command);
          let result: unknown;
          let error: string | undefined;
          try {
            if (command.method === 'lingstyle_hooks') {
              console.log('[Lingstyle lifecycle]', command.input.hook_event_name, command.input);
              result = {};
            } else {
              const agent = getCodexAgent();
              const hostTools = await agent?.getToolDefinitions();
              console.log('hostTools', hostTools)
              console.log('command.method', command.method)
              if (!agent || !hostTools?.some((item) => item.name === command.method)) {
                console.log('找不到工具')
                throw new Error('Unknown file operation');
              }
              result = await agent.callTool(command.method, command.input);
              console.log('工具执行结果', result)
            }
          } catch (cause) { error = cause instanceof Error ? cause.message : String(cause); }
          await call('lingstyle_bridge_result', { projectId, connectionId, requestId: command.requestId, ...(error ? { error } : { result }) });
        }
      } catch (error) {
        if (!stopped) {
          console.error('Lingstyle MCP bridge disconnected', error);
          onError(error instanceof Error ? error.message : '项目连接失败');
        }
      } finally {
        unregisterContext?.();
        unregisterContext = undefined;
        onProjectIdChange(null);
        if (connectionId) await call('lingstyle_bridge_disconnect', { projectId, connectionId }).catch(() => {});
        connectionId = undefined;
      }
      if (!stopped) await new Promise((resolve) => setTimeout(resolve, 1000));
    }
  }
  void run();
  return () => {
    stopped = true;
    unregisterContext?.();
    onProjectIdChange(null);
    if (connectionId) void call('lingstyle_bridge_disconnect', { projectId, connectionId }).catch(() => {});
  };
}
