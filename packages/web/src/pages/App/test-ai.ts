/* eslint-disable @typescript-eslint/no-explicit-any */
export const AI_MODEL_CLAUDE = 'langbridge-claude-4.6-sonnet'
export const AI_MODEL_GEMINI = 'wanqing-gemini-3.1-pro'
export const AI_MODEL_FAST = 'wanqing-gpt-5.6-terra'

// 由应用初始化时从 kconf 注入的角色-模型映射，优先级高于硬编码的 switch 分支
let _roleModelMapping: Record<string, string> | null = null

/**
 * 由应用初始化时注入 kconf 中的 mybricksAgentConfig，之后 transformExtendParams 优先使用该映射。
 */
export function setMybricksAgentConfig(config: {
  roleModelMapping: Record<string, string>
}) {
  _roleModelMapping = config.roleModelMapping
}

export function getRoleModelMapping(): Record<string, string> | null {
  return _roleModelMapping
}

/* eslint-disable @typescript-eslint/explicit-member-accessibility */
/** cdzd UMD 版本号（浏览器加载成功时会打印） */
const CDZD_VERSION = '1.0.0'

// IndexedDB 缓存管理类
class ImageCacheDB {
  private dbName = 'ImageCacheDB'
  private version = 1
  private storeName = 'imageCache'
  private db: IDBDatabase | null = null

  async init(): Promise<void> {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open(this.dbName, this.version)

      request.onerror = () => reject(request.error)
      request.onsuccess = () => {
        this.db = request.result
        resolve()
      }

      request.onupgradeneeded = event => {
        const db = (event.target as IDBOpenDBRequest).result
        if (!db.objectStoreNames.contains(this.storeName)) {
          const store = db.createObjectStore(this.storeName, {
            keyPath: 'hash',
          })
          store.createIndex('timestamp', 'timestamp', { unique: false })
        }
      }
    })
  }

  // 生成图片的哈希值作为缓存key
  private async generateHash(base64Data: string): Promise<string> {
    const encoder = new TextEncoder()
    const data = encoder.encode(base64Data)
    const hashBuffer = await crypto.subtle.digest('SHA-256', data)
    const hashArray = Array.from(new Uint8Array(hashBuffer))
    return hashArray.map(b => b.toString(16).padStart(2, '0')).join('')
  }

  // 获取缓存的图片URL
  async getCachedImageUrl(base64Data: string): Promise<string | null> {
    if (!this.db) await this.init()

    const hash = await this.generateHash(base64Data)

    return new Promise((resolve, reject) => {
      // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
      const transaction = this.db!.transaction([this.storeName], 'readonly')
      const store = transaction.objectStore(this.storeName)
      const request = store.get(hash)

      request.onerror = () => reject(request.error)
      request.onsuccess = () => {
        const result = request.result
        if (result && this.isValidCache(result)) {
          console.log(`从缓存获取图片URL: ${result.cdnUrl}`)
          resolve(result.cdnUrl)
        } else {
          resolve(null)
        }
      }
    })
  }

  // 缓存图片URL
  async setCachedImageUrl(base64Data: string, cdnUrl: string): Promise<void> {
    if (!this.db) await this.init()

    const hash = await this.generateHash(base64Data)
    const cacheItem = {
      hash,
      cdnUrl,
      timestamp: Date.now(),
      base64Size: base64Data.length,
    }

    return new Promise((resolve, reject) => {
      // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
      const transaction = this.db!.transaction([this.storeName], 'readwrite')
      const store = transaction.objectStore(this.storeName)
      const request = store.put(cacheItem)

      request.onerror = () => reject(request.error)
      request.onsuccess = () => {
        console.log(`图片URL已缓存: ${cdnUrl}`)
        resolve()
      }
    })
  }

  // 检查缓存是否有效（可以设置过期时间）
  private isValidCache(cacheItem: any): boolean {
    const maxAge = 7 * 24 * 60 * 60 * 1000 // 7天过期
    return Date.now() - cacheItem.timestamp < maxAge
  }

  // 清理过期缓存
  async cleanExpiredCache(): Promise<void> {
    if (!this.db) await this.init()

    return new Promise((resolve, reject) => {
      // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
      const transaction = this.db!.transaction([this.storeName], 'readwrite')
      const store = transaction.objectStore(this.storeName)
      const index = store.index('timestamp')
      const request = index.openCursor()

      request.onerror = () => reject(request.error)
      request.onsuccess = event => {
        const cursor = (event.target as IDBRequest).result
        if (cursor) {
          if (!this.isValidCache(cursor.value)) {
            cursor.delete()
          }
          cursor.continue()
        } else {
          console.log('过期缓存清理完成')
          resolve()
        }
      }
    })
  }

  // 获取缓存统计信息
  async getCacheStats(): Promise<{ count: number; totalSize: number }> {
    if (!this.db) await this.init()

    return new Promise((resolve, reject) => {
      // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
      const transaction = this.db!.transaction([this.storeName], 'readonly')
      const store = transaction.objectStore(this.storeName)
      const request = store.getAll()

      request.onerror = () => reject(request.error)
      request.onsuccess = () => {
        const results = request.result
        const count = results.length
        const totalSize = results.reduce(
          (sum, item) => sum + (item.base64Size || 0),
          0,
        )
        resolve({ count, totalSize })
      }
    })
  }
}

// 创建全局缓存实例
const imageCacheDB = new ImageCacheDB()

const cdnConfig = {
  origin: 'https://kcdn.corp.kuaishou.com',
  get token() {
    return (window as any)._hack_pluginai_.join('_')
  },
  pid: 'kwaishop-web-dev',
}

async function uploadToCDN(
  file: Blob | File,
  filename: string,
  path: string = '',
  customCDNConfig?: any,
) {
  let KCDN_ORIGIN = cdnConfig.origin
  let KCDN_TOKEN = cdnConfig.token
  let KCDN_PID = cdnConfig.pid
  if (
    customCDNConfig?.origin &&
    customCDNConfig?.token &&
    customCDNConfig?.pid
  ) {
    KCDN_ORIGIN = customCDNConfig.origin
    KCDN_TOKEN = customCDNConfig.token
    KCDN_PID = customCDNConfig.pid
  }

  const formData = new FormData()
  formData.append('pid', KCDN_PID)
  formData.append('dir', customCDNConfig?.dir || `fangzhou/pub${path}`)
  formData.append('allowRewrite', customCDNConfig?.allowRewrite || 'true')
  formData.append('allowHash', customCDNConfig?.allowHash || 'false')
  formData.append('files[]', file, filename)

  const url = `${KCDN_ORIGIN}/api/kcdn/v1/service/npmUpload/multiple?token=${KCDN_TOKEN}`

  console.log(`上传地址${url}`)

  try {
    const response = await fetch(url, {
      method: 'POST',
      body: formData,
    })

    if (!response.ok) {
      throw new Error(`HTTP error! status: ${response.status}`)
    }

    const result = await response.json()

    if (
      result.result === 1 &&
      result.data &&
      result.data.success &&
      result.data.fileResults &&
      result.data.fileResults[0]
    ) {
      const cdnUrl = result.data.fileResults[0].cdnUrl
      console.log(`上传成功,${cdnUrl}`)
      return cdnUrl
    } else {
      console.error(`上传失败`, result)
      return null
    }
  } catch (error) {
    console.error(`上传失败`, error)
    return null
  }
}

// 将base64转换为Blob
function base64ToBlob(base64Data: string): Blob | null {
  try {
    const matches = base64Data.match(/^data:image\/([a-zA-Z]+);base64,(.+)$/)
    if (!matches) {
      console.error('Invalid base64 image format')
      return null
    }

    const mimeType = `image/${matches[1]}`
    const base64Content = matches[2]

    // 将base64转换为二进制数据
    const binaryString = atob(base64Content)
    const bytes = new Uint8Array(binaryString.length)

    for (let i = 0; i < binaryString.length; i++) {
      bytes[i] = binaryString.charCodeAt(i)
    }

    return new Blob([bytes], { type: mimeType })
  } catch (error) {
    console.error('Base64转换失败:', error)
    return null
  }
}

// 处理base64图片上传的函数（带缓存）
async function uploadBase64ImageToCDN(
  base64Data: string,
  customCDNConfig?: any,
): Promise<string | null> {
  try {
    // 首先检查缓存
    console.log('检查图片缓存...')
    const cachedUrl = await imageCacheDB.getCachedImageUrl(base64Data)
    if (cachedUrl) {
      console.log(`使用缓存的图片URL: ${cachedUrl}`)
      return cachedUrl
    }

    console.log('缓存中未找到，开始上传新图片...')

    // 解析base64数据
    const matches = base64Data.match(/^data:image\/([a-zA-Z]+);base64,(.+)$/)
    if (!matches) {
      console.error('Invalid base64 image format')
      return null
    }

    const imageType = matches[1] // png, jpg, jpeg等

    // 将base64转换为Blob
    const blob = base64ToBlob(base64Data)
    if (!blob) {
      return null
    }

    // 生成文件名
    const timestamp = Date.now()
    const filename = `image_${timestamp}.${imageType}`

    // 上传到CDN
    const cdnUrl = await uploadToCDN(
      blob,
      filename,
      '/model-images',
      customCDNConfig,
    )

    if (cdnUrl) {
      // 上传成功后缓存URL
      await imageCacheDB.setCachedImageUrl(base64Data, cdnUrl)
      console.log(`图片上传成功并已缓存: ${cdnUrl}`)
    }

    return cdnUrl
  } catch (error) {
    console.error(`Base64图片上传失败: ${error}`)
    return null
  }
}

// 配置接口
interface ProcessConfig {
  enableImageUpload?: boolean // 是否启用图片上传
  enableFormatConversion?: boolean // 是否启用格式转换
  customCDNConfig?: any // CDN配置
}

type ToolResultAttachment = {
  type?: unknown
  content?: unknown
  url?: unknown
  title?: unknown
  filename?: unknown
  mime?: unknown
}

function getToolResultImageUrl(
  attachment: ToolResultAttachment,
): string | undefined {
  const resource =
    typeof attachment.url === 'string'
      ? attachment.url
      : typeof attachment.content === 'string'
        ? attachment.content
        : undefined
  if (!resource) return undefined

  const isImage =
    attachment.type === 'image' ||
    (typeof attachment.mime === 'string' &&
      attachment.mime.startsWith('image/')) ||
    resource.startsWith('data:image/')
  return isImage ? resource : undefined
}

/**
 * 工具结果的附件不是 OpenAI 消息内容的一部分，直接透传会被模型网关忽略。
 * 将图片附件从 tool message 移出，在所属 assistant tool_calls 的整批 results 结束后追加
 * 一条多模态 user message，避免打断并行 tool_calls 要求的结果序列。
 * 附件仍继续走现有的 CDN 上传和模型图片输入处理流程。
 */
export function formatToolResultAttachments(messages: any[]): any[] {
  const formattedMessages: any[] = []
  let pendingImages: Array<{ url: string; title?: string }> = []
  let activeToolCallCount = 0

  const flushPendingImages = () => {
    if (!pendingImages.length) {
      return
    }

    const resultSource = activeToolCallCount > 1
      ? 'preceding tool results'
      : 'last tool result'
    formattedMessages.push({
      role: 'user',
      content: [
        {
          type: 'text',
          text: `<system-reminder>The following image${pendingImages.length > 1 ? 's' : ''} ${pendingImages.length > 1 ? 'were' : 'was'} produced by the ${resultSource}:${pendingImages
            .map(
              (image, index) =>
                `\n${index + 1}. ${image.title ?? `image-${index + 1}`}`,
            )
            .join('')}</system-reminder>`,
        },
        ...pendingImages.map(image => ({
          type: 'image_url',
          image_url: { url: image.url },
        })),
      ],
    })
    pendingImages = []
  }

  for (const message of messages) {
    if (message?.role !== 'tool') {
      flushPendingImages()
      formattedMessages.push(message)
      activeToolCallCount = message?.role === 'assistant' && Array.isArray(message.tool_calls)
        ? message.tool_calls.length
        : 0
      continue
    }

    if (!Array.isArray(message.attachments)) {
      formattedMessages.push(message)
      continue
    }

    const images: Array<{ url: string; title?: string }> =
      message.attachments.flatMap((attachment: ToolResultAttachment) => {
        if (!attachment || typeof attachment !== 'object') return []
        const url = getToolResultImageUrl(attachment)
        if (!url) return []
        const title =
          typeof attachment.title === 'string'
            ? attachment.title
            : typeof attachment.filename === 'string'
              ? attachment.filename
              : undefined
        return [{ url, title }]
      })

    // attachments 是 agent 内部字段，后端不认识；无有效图片时也不能裸发。
    const { attachments: _attachments, ...toolMessage } = message
    formattedMessages.push(toolMessage)

    pendingImages.push(...images)
  }

  flushPendingImages()
  return formattedMessages
}

// 处理base64图片上传（独立函数）
async function processBase64Images(
  messages: any[],
  customCDNConfig?: any,
): Promise<any[]> {
  const processedMessages = []

  for (const message of messages) {
    if (message.role === 'user' && Array.isArray(message.content)) {
      const processedContent = []

      for (const contentItem of message.content) {
        if (
          contentItem.type === 'image_url' &&
          contentItem.image_url?.url?.startsWith('data:image/')
        ) {
          console.log('发现base64图片，上传到CDN...')
          const cdnUrl = await uploadBase64ImageToCDN(
            contentItem.image_url.url,
            customCDNConfig,
          )

          if (cdnUrl) {
            processedContent.push({
              ...contentItem,
              image_url: {
                ...contentItem.image_url,
                url: cdnUrl,
              },
            })
          } else {
            console.error('Base64图片上传失败，保持原始格式')
            processedContent.push(contentItem)
          }
        } else {
          processedContent.push(contentItem)
        }
      }

      processedMessages.push({
        ...message,
        content: processedContent,
      })
    } else {
      processedMessages.push(message)
    }
  }

  return processedMessages
}

// 格式转换（独立函数）
function convertMessageFormat(messages: any[]): any[] {
  const convertedMessages = []

  for (const message of messages) {
    if (message.role === 'user' && Array.isArray(message.content)) {
      // 提取文本内容和图片URLs
      let textContent = ''
      const imageUrls: string[] = []

      for (const contentItem of message.content) {
        if (contentItem.type === 'text') {
          textContent = contentItem.text || ''
        } else if (
          contentItem.type === 'image_url' &&
          contentItem.image_url?.url
        ) {
          imageUrls.push(contentItem.image_url.url)
        }
      }

      // 转换为新格式
      const newMessage: any = {
        role: message.role,
        content: textContent,
      }

      // 如果有图片，添加图片字段
      if (imageUrls.length > 0) {
        if (imageUrls.length === 1) {
          newMessage.imageUrl = imageUrls[0] // 单个图片URL
          newMessage.image_url = imageUrls[0]
        } else {
          newMessage.image_urls = imageUrls // 图片URL列表
        }
      }

      convertedMessages.push(newMessage)
    } else {
      // 不是用户消息或不是数组格式，保持原样
      convertedMessages.push(message)
    }
  }

  return convertedMessages
}

// 主处理函数
async function processMessages(
  messages: any[],
  config: ProcessConfig = {},
): Promise<any[]> {
  const {
    enableImageUpload = true,
    enableFormatConversion = true,
    customCDNConfig,
  } = config

  // 工具附件先规范为模型可识别的多模态消息，再由后续步骤上传 data URL。
  let processedMessages = formatToolResultAttachments(messages)

  // 步骤1: 处理base64图片上传（如果启用）
  if (enableImageUpload) {
    console.log('开始处理base64图片上传...')
    processedMessages = await processBase64Images(
      processedMessages,
      customCDNConfig,
    )
    console.log('图片上传处理完成')
  }

  // 步骤2: 格式转换（如果启用）
  if (enableFormatConversion) {
    console.log('开始格式转换...')
    processedMessages = convertMessageFormat(processedMessages)
    console.log('格式转换完成')
  }

  return processedMessages
}

/**
 * 按 aiRole 选 Langbridge 实际存在的模型 id，
 * 并决定走 V1 网关还是 V2 OpenAI 流式接口。
 * - V1：lego gateway，bizKey + data.data.choices...
 * - V2：lang-bridge chat/completions，delta.content
 */

type LangbridgeRoute = {
  model: string
  role: string
}

function transformExtendParams(extendParams: {
  aiRole?: string
}): LangbridgeRoute {
  const aiRole = (extendParams.aiRole ?? '').toString().toLowerCase()
  let model = AI_MODEL_CLAUDE
  let role = 'default'

  if (!aiRole) {
    if (_roleModelMapping && _roleModelMapping['default']) {
      return { model: _roleModelMapping['default'], role: 'default' }
    }
    return { model, role }
  }

  console.log(`转换角色 ${aiRole} 到模型...`, _roleModelMapping)
  // 优先使用 kconf 动态映射
  if (_roleModelMapping && _roleModelMapping[aiRole]) {
    return { model: _roleModelMapping[aiRole], role: aiRole }
  }

  switch (true) {
    case aiRole === 'image': {
      model = AI_MODEL_GEMINI
      role = 'image'
      break
    }
    case aiRole === 'fast': {
      model = AI_MODEL_FAST
      role = 'fast'
      break
    }
    default: {
      role = 'default'
      break
    }
  }

  return { model, role }
}

/**
 * 统一流式请求函数。
 * 服务端负责消息格式化、工具规范化等参数处理；前端只需传 model + messages + tools。
 */
const requestAsStream = async (params: {
  messages: any[]
  emits: any
  model: string
  enableImageUpload?: boolean
  tools?: any[]
  userId?: string
  bizContext?: Record<string, any>
}) => {
  const {
    messages,
    emits,
    model,
    enableImageUpload = true,
    tools,
    userId,
    bizContext,
  } = params
  const {
    cancel,
    write,
    complete,
    error,
    onThinking,
    onToolCalls,
    onToolCallStream,
    onFinishReason,
    onUsage,
  } = emits

  try {
    if (enableImageUpload) {
      await imageCacheDB.init()
      imageCacheDB.cleanExpiredCache().catch(console.error)
    }

    const processedMessages = await processMessages(messages, {
      enableImageUpload,
      enableFormatConversion: false,
      customCDNConfig: cdnConfig,
    })

    if (enableImageUpload) {
      const stats = await imageCacheDB.getCacheStats()
      console.log(
        `缓存统计: ${stats.count} 张图片, 总大小: ${(stats.totalSize / 1024 / 1024).toFixed(2)} MB`,
      )
    }

    const controller = new AbortController()
    const streamUrl = '/api/ai-chat/stream'

    const requestBody: Record<string, any> = {
      modelKey: model,
      messages: processedMessages,
      ...(tools ? { tools } : {}),
      ...(userId ? { userId } : {}),
      ...(bizContext ? { bizContext } : {}),
    }

    const response: any = await fetch(streamUrl, {
      signal: controller.signal,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: '*/*',
      },
      credentials: 'include',
      body: JSON.stringify(requestBody),
    })

    cancel(() => {
      controller.abort()
    })

    if (!response.ok) {
      const errorText = await response.text().catch(() => '')
      let friendlyMsg = ''
      try {
        const parsed = JSON.parse(errorText)
        const errObj = parsed?.error ?? parsed
        const errType = errObj?.type ?? ''
        const errMsg = errObj?.message ?? ''
        if (
          errType === 'TooManyRequests' ||
          response.status === 429 ||
          errMsg.includes('请求频率过高')
        ) {
          friendlyMsg = '当前使用人数较多，AI 模型繁忙，请稍后再试。'
        } else if (errMsg.includes('image exceeds 5 MB')) {
          friendlyMsg = '图片大小超出上下文限制。请重置会话上下文后再尝试发送。'
        } else if (
          errMsg.includes('image dimensions exceed max allowed size')
        ) {
          friendlyMsg = '图片尺寸超出最大允许范围。请调整图片尺寸后再尝试发送。'
        } else if (errMsg) {
          friendlyMsg = errMsg
        }
      } catch {
        if (response.status === 429) {
          friendlyMsg = '当前使用人数较多，AI 模型繁忙，请稍后再试。'
        }
      }
      throw new Error(friendlyMsg || `HTTP error! status: ${response.status}`)
    }

    const reader = response.body.getReader()
    const decoder = new TextDecoder()
    let buffer = ''
    let totalContent = ''

    // tool_calls 流式累积（兼容 OpenAI 标准格式 index 和万擎格式 id）
    const toolCallsAccum: Array<{ id: string; name: string; argsRaw: string }> =
      []
    let finishReason: string | null = null
    let streamError: string | null = null
    let hasUsage = false
    let streamFinished = false

    const processSseData = (jsonStr: string) => {
      if (!jsonStr) return
      if (jsonStr === '[DONE]') {
        streamFinished = true
        return
      }

      try {
        const data = JSON.parse(jsonStr)

        if (data?.error) {
          const errMsg = JSON.stringify(data.error)
          if (errMsg.includes('prompt is too long')) {
            streamError =
              '请求内容过大，已超过模型上下文长度限制。请精简消息内容后重试。'
          } else if (errMsg.includes('image exceeds 5 MB')) {
            streamError =
              '图片大小超出上下文限制。请重置会话上下文后再尝试发送。'
          } else if (
            errMsg.includes('image dimensions exceed max allowed size')
          ) {
            streamError =
              '图片尺寸超出最大允许范围。请调整图片尺寸后再尝试发送。'
          }
        }

        const choice = data?.choices?.[0]

        if (data.usage) {
          hasUsage = true
        }
        if (data.usage && onUsage) {
          onUsage({
            promptTokens: data.usage.prompt_tokens,
            completionTokens: data.usage.completion_tokens,
            totalTokens: data.usage.total_tokens,
            promptTokensDetails: {
              cachedTokens:
                data.usage.prompt_tokens_details?.cache_read_input_tokens,
            },
            model,
          })
        }

        if (!choice) return

        // 不覆盖优先级更高的 tool_calls（Gemini 会先发 tool_calls 再发 stop）
        if (choice.finish_reason) {
          if (finishReason !== 'tool_calls') {
            finishReason = choice.finish_reason
          }
        }

        const delta = choice.delta
        if (!delta) return

        if (delta.content) {
          totalContent += delta.content
          write(delta.content)
        }

        // 思考内容：Claude 用 reasoning_content，Gemini 用 reasoning_details，两种均支持
        if (delta.reasoning_content && onThinking) {
          onThinking(delta.reasoning_content)
        }
        if (Array.isArray(delta.reasoning_details) && onThinking) {
          for (const rd of delta.reasoning_details) {
            if (rd.type === 'thinking' && rd.thinking) {
              onThinking(rd.thinking)
            }
          }
        }

        if (Array.isArray(delta.tool_calls)) {
          for (const tc of delta.tool_calls) {
            let acc: { id: string; name: string; argsRaw: string }
            if (typeof tc.index === 'number') {
              // 标准 OpenAI 格式：按 index 分槽
              while (toolCallsAccum.length <= tc.index) {
                toolCallsAccum.push({ id: '', name: '', argsRaw: '' })
              }
              acc = toolCallsAccum[tc.index]
            } else if (tc.id) {
              // 万擎格式：有 id 表示新工具调用开始
              acc = { id: tc.id, name: '', argsRaw: '' }
              toolCallsAccum.push(acc)
            } else {
              if (toolCallsAccum.length === 0) {
                toolCallsAccum.push({ id: '', name: '', argsRaw: '' })
              }
              acc = toolCallsAccum[toolCallsAccum.length - 1]
            }
            if (tc.id && !acc.id) acc.id = tc.id
            if (tc.function?.name) acc.name = tc.function.name
            if (tc.function?.arguments) acc.argsRaw += tc.function.arguments
            if (onToolCallStream) {
              const idx =
                typeof tc.index === 'number'
                  ? tc.index
                  : toolCallsAccum.length - 1
              onToolCallStream({
                index: idx,
                id: tc.id,
                name: tc.function?.name,
                argsChunk: tc.function?.arguments,
              })
            }
          }
        }
      } catch (e: any) {
        console.error(`Failed to parse SSE data: ${e.message}`)
      }
    }

    const processSseLine = (line: string) => {
      const trimmedLine = line.trim()
      if (!trimmedLine) return
      if (trimmedLine.startsWith('event:error')) {
        throw new Error(`Stream processing error: ${trimmedLine}`)
      }
      if (!trimmedLine.startsWith('data:')) return

      processSseData(trimmedLine.slice(5).trim())
    }

    const drainSseBuffer = (flush = false) => {
      const lines = buffer.split(/\r?\n/)
      buffer = flush ? '' : (lines.pop() ?? '')
      lines.forEach(processSseLine)
    }

    while (!streamFinished) {
      const { done, value } = await reader.read()
      if (done) {
        buffer += decoder.decode()
        drainSseBuffer(true)
        break
      }

      buffer += decoder.decode(value, { stream: true })
      drainSseBuffer()
    }

    if (streamFinished) {
      // [DONE] is the protocol-level completion signal. Do not wait for EOF.
      void reader.cancel().catch(() => undefined)
    }

    const hasToolCalls = toolCallsAccum.length > 0
    const resolvedFinishReason =
      finishReason ?? (hasToolCalls ? 'tool_calls' : 'stop')
    if (onFinishReason) onFinishReason(resolvedFinishReason)

    if (
      onToolCalls &&
      hasToolCalls &&
      (finishReason === 'tool_calls' ||
        finishReason === null ||
        finishReason === undefined)
    ) {
      const toolCalls = toolCallsAccum.flatMap(tc => {
        if (!tc.id || !tc.name) return []
        let args: Record<string, any> = {}
        try {
          args = JSON.parse(tc.argsRaw)
        } catch {
          args = {}
        }
        return [{ id: tc.id, name: tc.name, args }]
      })
      if (toolCalls.length > 0) onToolCalls(toolCalls)
    }

    if (!totalContent && !hasToolCalls) {
      if (streamError) {
        error(new Error(streamError))
      } else if (hasUsage) {
        // 有 usage 视为大模型正常返回，允许内容为空，不报错
        complete('')
      } else {
        error(new Error('大模型返回内容为空'))
      }
    } else {
      complete('')
    }
  } catch (ex) {
    error(ex as Error)
  }
}

/**
 * 统一入口：按 aiRole 选择模型，调用统一流式请求函数
 */
export async function requestAsStreamInfra(params: {
  messages: any[]
  emits: any
  aiRole?: any
  model?: string
  enableImageUpload?: boolean
  tools?: any[]
  userId: string
  bizContext?: Record<string, any>
}) {
  if (typeof params.model === 'string' && params.model) {
    return requestAsStream({ ...params, model: params.model })
  }
  const route = transformExtendParams({ aiRole: params.aiRole })
  return requestAsStream({ ...params, model: route.model })
}
if (typeof window !== 'undefined') {
  ;(
    window as Window & {
      requestAsStreamInfra?: typeof requestAsStreamInfra
      requestOnUploadInfra?: typeof cdzdOnUpload
    }
  ).requestAsStreamInfra = requestAsStreamInfra
  ;(
    window as Window & { requestOnUploadInfra?: typeof cdzdOnUpload }
  ).requestOnUploadInfra = cdzdOnUpload
  console.log(`[Infra 接口] 加载成功, version: ${CDZD_VERSION}`)
}

/**
 * 可直接传给 pluginAI({ onUpload }) 的上传函数，使用内置 CDN 配置。
 *
 * @example
 * import pluginAI, { cdzdOnUpload } from '@mybricks/plugin-ai';
 * pluginAI({ onUpload: cdzdOnUpload });
 */
export async function cdzdOnUpload(file: File): Promise<string> {
  const timestamp = Date.now()
  const ext = file.name.split('.').pop() || 'png'
  const filename = `image_${timestamp}.${ext}`
  const url = await uploadToCDN(file, filename, '/model-images')
  if (!url) {
    throw new Error('图片上传 CDN 失败')
  }
  return url
}

const TEST_AI_MODELS = [
  { id: 'wanqing-gemini-3.1-pro', name: 'Gemini 3.1 Pro' },
  { id: 'wanqing-claude-4.6-sonnet', name: 'Claude Sonnet 4.6' },
  { id: 'wanqing-kimi-k2.6', name: 'Kimi K2.6' },
  { id: 'wanqing-gpt-5.6-sol', name: 'GPT-5.6-Sol' },
  { id: 'wanqing-gpt-5.6-terra', name: 'GPT-5.6-Terra' },
  { id: 'wanqing-gpt-5.6-luna', name: 'GPT-5.6-Luna' },
]

function requestByRole(params: any) {
  const { model: _model, ...rest } = params
  return requestAsStreamInfra({ ...rest, userId: '' })
}

function requestByModel(params: any) {
  const model = typeof params.model === 'string' ? params.model : params.model?.modelId
  return requestAsStreamInfra({ ...params, model, userId: '' })
}

export function createTestAIPluginParams(): any {
  return {
    key: 'test-ai',
    name: '智能助手',
    llm: {
      providers: [
        {
          providerId: 'auto',
          models: [{ id: 'auto', name: 'Auto' }],
          request: requestByRole,
        },
        {
          providerId: 'aicode',
          models: TEST_AI_MODELS,
          request: requestByModel,
        },
      ],
    },
    onUpload: cdzdOnUpload,
  }
}

