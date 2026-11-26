import { registerDesignerContext } from './model-context';
import type { App } from '@modelcontextprotocol/ext-apps';
import { createFileTools } from './file-tools';
import { callProjectTool } from './projects';
import { getCodexAgent } from './codex-agent';

export function startServerBridge(client: App, targetProjectId: string, onProjectIdChange: (projectId: string | null) => void, onError: (message: string) => void) {
  let stopped = false;
  const projectId = targetProjectId;
  let connectionId: string | undefined;
  let unregisterContext: (() => void) | undefined;
  const tools = createFileTools(async () => {
    if (stopped) throw new Error('项目连接已关闭，无法保存设计器数据');
    const designer = (window as Window & {
      __IS_AICODE__?: { designerRef?: { current: { dump: () => unknown | Promise<unknown> } | null } };
    }).__IS_AICODE__?.designerRef?.current;
    if (typeof designer?.dump !== 'function') {
      throw new Error('设计器尚未就绪，无法保存项目');
    }
    const data = await designer.dump();
    if (stopped) throw new Error('项目连接已关闭，无法保存设计器数据');
    if (data === undefined || data === null) throw new Error('设计器未返回有效的项目数据');
    await callProjectTool(client, 'lingstyle_projects_update', { projectId, data });
  });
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
        connectionId = (await call('lingstyle_bridge_connect', { projectId })).connectionId;
        if (stopped) break;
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
          let result: unknown;
          let error: string | undefined;
          try {
            const tool = tools.find((item) => item.name === command.method);
            if (tool) {
              result = await tool.execute(command.input);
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
