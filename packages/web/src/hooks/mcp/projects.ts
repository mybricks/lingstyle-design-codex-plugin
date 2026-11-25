import type { App } from '@modelcontextprotocol/ext-apps';

export type Project = { id: string; title: string; createdAt: string; updatedAt: string; schemaVersion: number; dumpPath: string; data?: unknown };
export async function callProjectTool<T>(client: App, name: string, args: Record<string, unknown> = {}): Promise<T> {
  const result = await client.callServerTool({ name, arguments: args });
  const message = result.content.find((block) => block.type === 'text');
  if (result.isError) throw new Error(message?.text ?? '项目操作失败');
  if (!message) throw new Error('项目服务未返回数据');
  return JSON.parse(message.text) as T;
}
