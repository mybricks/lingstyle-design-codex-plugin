import type { App } from '@modelcontextprotocol/ext-apps';

export type DesignerContextTag = { title: string; text: string }
export type DesignerInlineReference = DesignerContextTag & { uri?: string }

type DesignerContext = {
  projectId: string
  setContent: (source: string, content: string) => Promise<void>
}

const contexts = new WeakMap<App, DesignerContext>()

/** 按来源替换外部上下文；空字符串移除该来源，始终保留内置项目信息。 */
export function updateDesignerContext(client: App, projectId: string, source: string, content: string) {
  const context = contexts.get(client)
  if (!context || context.projectId !== projectId) return Promise.resolve()
  return context.setContent(source, content)
}

// 所有来源共用提交队列，避免更新互相覆盖或乱序。
export function registerDesignerContext(client: App, projectId: string) {
  const sources = new Map<string, string>()
  let active = true
  let pending = Promise.resolve()

  function sync() {
    const content = [
      {
        type: 'text' as const,
        text: [
          `项目 projectId: ${projectId}。调用文件工具时使用此 projectId。设计器文件接口是否就绪以工具返回结果为准。`,
          ...sources.values(),
        ].join('\n\n'),
        annotations: { audience: ['assistant' as const] },
      },
    ]
    console.log(111, content)
    const request = pending.then(async () => {
      console.log(222, content)
      if (!active) return
      console.log(333, content)
      await client.updateModelContext({ content })
    })
    pending = request.catch(() => {})
    return request
  }

  const context: DesignerContext = {
    projectId,
    setContent(source, content) {
      if (content.length) sources.set(source, content)
      else sources.delete(source)
      return sync()
    },
  }
  contexts.set(client, context)
  const ready = sync()
  const dispose = () => {
    active = false
    sources.clear()
    if (contexts.get(client) === context) contexts.delete(client)
  }
  return { ready, dispose }
}


export function formatAppConfig(appConfig: any) {
  if (!appConfig)
    return [
      '<app-config>',
      '当前项目没有 app.config.ts 文件，必须先调用 ask_user_question 工具询问用户是否需要多端适配；如果用户只需要单端开发，仅配置一个对应的 viewports，并将 breakpoints 设置为空数组。',
      '</app-config>',
    ].join('\n')

  const sections: string[] = []

  sections.push(
    [
      '<视口配置>',
      'viewports 表示设计态可切换的画布宽度，仅用于预览和运行容器宽度控制，不代表需要生成媒体查询；viewports 是必填项，至少包含一个视口。',
      appConfig.viewports?.length
        ? JSON.stringify(appConfig.viewports, null, 2)
        : '当前 viewports 为空，这是无效配置；必须至少声明一个视口。',
      '</视口配置>',
    ].join('\n'),
  )

  sections.push(
    [
      '<断点配置>',
      'breakpoints 表示需要生成媒体查询的断点规则，是必填项但可以为空数组。只有 breakpoints 非空时，才允许在 less 中生成 @media 代码；breakpoints 为空数组时，禁止生成 @media 代码。',
      'breakpoints[].id 是断点规则唯一标识，宽度适配场景建议与 viewports[].id 保持一致；breakpoints[].media 表示媒体查询条件，如 { maxWidth: 480 } 对应 @media (max-width: 480px)。',
      appConfig.breakpoints?.length
        ? JSON.stringify(appConfig.breakpoints, null, 2)
        : '当前 breakpoints 为空数组，请直接按当前视口编写默认样式，不要编写媒体查询。',
      '</断点配置>',
    ].join('\n'),
  )

  return ['<app-config>', sections.join('\n\n'), '</app-config>'].join('\n')
}
