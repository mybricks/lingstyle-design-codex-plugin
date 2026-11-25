import type { App } from '@modelcontextprotocol/ext-apps';

export type DesignerContextTag = { title: string; text: string }
export type DesignerInlineReference = DesignerContextTag & { uri?: string }

// 注册时同步基础面板上下文；后续仅在显式调用时同步，避免相互覆盖。
export function registerDesignerContext(client: App, projectId: string) {
  let prompt: string | undefined
  let tag: DesignerContextTag | undefined
  let active = true
  let pending = Promise.resolve()

  function sync() {
    const content = [
      {
        type: 'text' as const,
        text: `项目 projectId: ${projectId}。调用文件工具时使用此 projectId。设计器文件接口是否就绪以工具返回结果为准。`,
        annotations: { audience: ['assistant' as const] },
      },
      ...(prompt ? [{
        type: 'text' as const,
        text: prompt,
        annotations: { audience: ['assistant' as const] },
      }] : []),
      ...(tag ? [{
        type: 'text' as const,
        text: tag.text,
        _meta: {
          'openai/title': tag.title,
          'openai/group': { title: 'Lingstyle 选区' },
        },
      }] : []),
    ]
    const request = pending.then(async () => {
      if (!active) throw new Error('Lingstyle 面板已断开连接')
      console.log('content', content)
      await client.updateModelContext({ content })
    })
    pending = request.catch(() => {})
    return request
  }

  const ready = sync()
  const dispose = () => {
    active = false
  }
  return { ready, dispose }
}
