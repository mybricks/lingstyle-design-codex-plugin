import type { App } from '@modelcontextprotocol/ext-apps';
import buildDomChipInfo from '../../helper/dom/buildDomChipInfo'

function buildDesignerContext(panelId: string): string {
  const focusEle = (window as any)._ai_focus_params_?.focusArea?.ele
  const target = focusEle
    ? `当前操作目标是用户 focus 选中的元素，本次需求默认仅作用于该元素及其对应源码。
当前操作元素：
${buildDomChipInfo(focusEle)}
请根据上述代码位置、结构和样式信息读取并定位对应源码，仅修改完成需求所必需的元素及相关样式。
除非用户明确要求扩大范围，否则不得将需求应用到整个画布、重建页面或修改其他无关元素。
若无法定位选中元素对应的源码，请说明原因并请求补充定位信息，不要退回修改整个画布。`
    : '当前没有 focus 选中元素，操作目标是已打开的 Lingstyle 设计器面板；根据用户需求确定修改范围。'
  return `${target}
面板 panelId: ${panelId}
上述操作目标位于该面板，调用文件工具时使用此 panelId。
桥接已连接，设计器文件接口是否就绪以工具返回结果为准。`
}

export type DesignerContextTag = { title: string; text: string }
export type DesignerInlineReference = DesignerContextTag & { uri?: string }
type InlineTagResult = {
  hostCapabilities: ReturnType<App['getHostCapabilities']>
  response: Awaited<ReturnType<App['sendMessage']>>
}

declare global {
  interface Window {
    /** 不传参数时注入当前聚焦元素的提示词；传 null 清除。 */
    lingstyleInjectPrompt?: (text?: string | null) => Promise<void>
    /** 不传参数时注入当前聚焦元素标签；传 null 清除。 */
    lingstyleInjectTag?: (tag?: DesignerContextTag | null) => Promise<void>
    /** 追加行内标签到当前草稿，不发送；不传参数时读取当前聚焦元素。 */
    lingstyleInjectInlineTag?: (tag?: DesignerInlineReference) => Promise<InlineTagResult>
  }
}

// 注册时同步基础面板上下文；后续仅在显式调用时同步，避免相互覆盖。
export function registerDesignerContext(client: App, panelId: string) {
  let prompt: string | undefined
  let tag: DesignerContextTag | undefined
  let active = true
  let pending = Promise.resolve()

  function sync() {
    const content = [
      {
        type: 'text' as const,
        text: `面板 panelId: ${panelId}。调用文件工具时使用此 panelId。设计器文件接口是否就绪以工具返回结果为准。`,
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

  const injectPrompt = async (text?: string | null) => {
    prompt = text === null ? undefined : text ?? buildDesignerContext(panelId)
    await sync()
  }
  function resolveTag(value?: DesignerContextTag): DesignerContextTag {
    if (value === undefined) {
      const focusEle = (window as any)._ai_focus_params_?.focusArea?.ele
      if (!focusEle) throw new Error('当前没有 focus 选中元素，请先聚焦元素或传入标签内容')
      value = {
        title: buildDomChipInfo(focusEle).split('\n')[0].slice(0, 80),
        text: buildDesignerContext(panelId),
      }
    }
    if (!value.title.trim() || !value.text.trim()) {
      throw new Error('标签 title 和 text 不能为空')
    }
    return { ...value }
  }
  const injectTag = async (value?: DesignerContextTag | null) => {
    tag = value === null ? undefined : resolveTag(value)
    await sync()
  }
  const injectInlineTag = async (value?: DesignerInlineReference) => {
    if (!active) throw new Error('Lingstyle 面板已断开连接')
    const hostCapabilities = client.getHostCapabilities()
    const experimental = hostCapabilities?.experimental as Record<string, unknown> | undefined
    if (!experimental || !('openai/message' in experimental)) {
      console.error('Lingstyle: 宿主未声明 openai/message 扩展', hostCapabilities)
      throw new Error('当前宿主未声明 openai/message 扩展，无法确认支持向当前草稿写入行内标签。详见控制台中的宿主能力。')
    }
    const inlineTag = resolveTag(value)
    // 未提供资源地址时使用自包含 data URI，不生成无法读取的虚构资源地址。
    const uri = value?.uri ?? `data:text/plain;charset=utf-8,${encodeURIComponent(inlineTag.text)}`
    if (!URL.canParse(uri)) throw new Error('引用 uri 必须是有效的绝对 URI')
    // OpenAI 扩展尚未包含在基础 SDK 的参数类型中。
    const params: Parameters<App['sendMessage']>[0] & {
      _meta: { 'openai/message': { target: 'active'; send: false } }
    } = {
      role: 'user',
      content: [{
        type: 'resource_link',
        uri,
        name: inlineTag.title,
        title: inlineTag.title,
        description: inlineTag.text,
        mimeType: 'text/plain',
      }],
      _meta: { 'openai/message': { target: 'active', send: false } },
    }
    try {
      console.debug('Lingstyle ui/message request', { hostCapabilities, params })
      const response = await client.sendMessage(params)
      console.info('Lingstyle ui/message response', response)
      if (response.isError) {
        throw new Error(`客户端拒绝行内标签：${JSON.stringify(response)}`)
      }
      // 成功响应只表示宿主接受请求，SDK 没有草稿内容回读接口。
      return { hostCapabilities, response }
    } catch (error) {
      console.error('Lingstyle ui/message failed', { hostCapabilities, error })
      throw error
    }
  }

  window.lingstyleInjectPrompt = injectPrompt
  window.lingstyleInjectTag = injectTag
  window.lingstyleInjectInlineTag = injectInlineTag
  const ready = sync()
  const dispose = () => {
    active = false
    if (window.lingstyleInjectPrompt === injectPrompt) delete window.lingstyleInjectPrompt
    if (window.lingstyleInjectTag === injectTag) delete window.lingstyleInjectTag
    if (window.lingstyleInjectInlineTag === injectInlineTag) delete window.lingstyleInjectInlineTag
  }
  return { ready, dispose }
}
