import type { App } from '@modelcontextprotocol/ext-apps'

type Tool = {
  name: string
  description: string
  parameters?: Record<string, unknown>
  validate?: (input: unknown, context?: unknown) => void
  execute: (input: unknown, context?: unknown) => Promise<{ output: string }>
}

type Connection = { client: App | null; sessionId: string | null }

const LIFECYCLE_TOOLS = {
  beforeRequest: '__lingstyle_before_request',
  afterTurn: '__lingstyle_after_turn',
} as const

let agent: CodexAgent | undefined
export function getCodexAgent() { return agent }

const api = (window as any).MyBricksPluginAI

/** Adapts plugin-ai's Agent interface to the conversation hosting this MCP App. */
export class CodexAgent extends api.Agent {
  readonly kind = 'codex'
  private readonly optionsForHost: any
  private readonly connection: () => Connection
  private readonly refreshVirtualFiles: () => Promise<void>
  private plugins: any[] = []
  private initialization?: Promise<void>
  private toolsForHost: Tool[] = []
  private lifecycleQueue: Promise<void> = Promise.resolve()
  private readonly lifecycleStates = new Map<string, boolean>()
  private readonly skills: any[]
  private readonly designerHistory: unknown

  constructor(options: any, connection: () => Connection, refreshVirtualFiles: () => Promise<void>, designerRef: any) {
    super({ ...options, history: undefined, disabledModes: ['plan', 'ask'] })
    this.optionsForHost = options
    this.connection = connection
    this.refreshVirtualFiles = refreshVirtualFiles
    this.skills = options.skills ?? []
    this.designerHistory = options.history && options.key ? api.bindHistory(options.history, options.key) : null
    this.designerRef = designerRef
    agent = this
    // void this.initializePlugins().catch((error) => console.error('Codex 工具初始化失败', error))
  }

  initializePlugins(): Promise<void> {
    return this.initialization ??= (async () => {
      const options = this.optionsForHost
      for (const input of options.plugins ?? []) {
        const plugin = typeof input === 'function'
          ? await input({ sandbox: options.sandbox, configDirName: options.configDirName })
          : input
        this.plugins.push(plugin.forLocale?.(options.locale) ?? plugin)
      }
      const files = options.sandbox.files
      const sandbox = api.createAgentSandboxRuntime({
        ...options.sandbox,
        commands: {
          allowedCommands: api.DEFAULT_BASH_ALLOWED_COMMANDS,
          proxies: [api.createMvCommandProxy(files), api.createCpCommandProxy(files), api.createRmCommandProxy(files),
            api.createRenameCommandProxy(files), api.createTouchCommandProxy(files), api.createSedCommandProxy(files),
            api.createHeadCommandProxy(files), api.createLsCommandProxy(files)],
          execute: async () => ({ stdout: '该命令不受虚拟文件系统支持', exitCode: 1 }),
        },
      })
      console.log('api', api)
      this.toolsForHost = [
        api.createReadTool(sandbox), api.createWriteTool(sandbox),
        api.createEditTool(sandbox), api.createMultiEditTool(sandbox),
        // api.createMultiWriteTool(sandbox), 
        api.createGrepTool(sandbox),
        // api.createGlobTool(sandbox),
        api.createDeleteTool(sandbox), api.createBashTool(sandbox.commands),
        // api.createCheckStatusTool(this.designerRef),
        api.createCheckStatusTool({ current: (window as any)._sandbox_.helpers.getDesigner() }),
        ...(options.tools ?? []), ...this.plugins.flatMap((plugin) => plugin.tools ?? []),
        {
          name: LIFECYCLE_TOOLS.beforeRequest,
          description: '内部生命周期回调：用户提交请求前调用',
          parameters: { type: 'object', properties: {} },
          execute: async (input: unknown) => {
            console.log("options.hooks?.beforeRequest", options.hooks?.beforeRequest)
            await options.hooks?.beforeTurn?.()
            await options.hooks?.beforeRequest?.(input)
            return { output: '' }
          },
        },
        {
          name: LIFECYCLE_TOOLS.afterTurn,
          description: '内部生命周期回调：对话轮次结束时调用',
          parameters: { type: 'object', properties: {} },
          execute: async () => {
            console.log("options.hooks?.afterTurn", options.hooks?.afterTurn)
            await options.hooks?.afterTurn?.()
            return { output: '' }
          },
        },
      ].filter((tool) => tool.name !== 'init-project')
    })()
  }

  getPlugins() { return this.plugins }
  getHistory() { return this.designerHistory }
  getMbsTemplates() {
    return api.createMbsTemplates(api.collectPluginPromptTemplates(this.plugins), this.optionsForHost.locale)
      .map((template: any) => template.descriptor)
  }
  getPlanFile() { return Promise.resolve(null) }
  setPromptOptions() {}
  async requestAI(params: any) {
    await this.refreshVirtualFiles()
    const { client, sessionId } = this.connection()
    if (!client || !sessionId) throw new Error('Codex 面板尚未连接')
    await client.sendMessage({
      role: 'user',
      content: [{ type: 'text', text: params.modelMessage }],
    })
  }

  async getToolDefinitions() {
    await this.initializePlugins()
    return this.toolsForHost.map(({ name, description, parameters }) => ({ name, description, inputSchema: parameters ?? { type: 'object', properties: {} } }))
  }

  async callTool(name: string, input: unknown) {
    await this.initializePlugins()
    const tool = this.toolsForHost.find((item) => item.name === name)
    if (!tool) throw new Error(`工具不可用: ${name}`)
    const execution = {
      turnId: '', callId: crypto.randomUUID(), iterations: [], getUserMessage: () => ({ message: '' }),
      getAgent: () => this, mode: 'build', getMode: () => 'build', setMode: () => {},
      signal: new AbortController().signal, emitProgress: () => {},
    }
    tool.validate?.(input, execution)
    return tool.execute(input, execution)
  }

  callLifecycleHook(hookEventName: string, input: unknown): Promise<void> {
    const running = hookEventName === 'PreModelRequest'
      ? true
      : ['Stop', 'Interrupt'].includes(hookEventName) ? false : undefined
    if (running === undefined) return Promise.resolve()
    const sessionId = (input as { session_id?: string } | null)?.session_id ?? this.connection().sessionId ?? ''
    // Serialize transitions so repeated model requests do not duplicate callbacks.
    const operation = this.lifecycleQueue.then(async () => {
      if (this.lifecycleStates.get(sessionId) === running) return
      await this.callTool(running ? LIFECYCLE_TOOLS.beforeRequest : LIFECYCLE_TOOLS.afterTurn, input)
      this.lifecycleStates.set(sessionId, running)
    })
    this.lifecycleQueue = operation.catch(() => {})
    return operation
  }

  async getResources() {
    await this.initializePlugins()
    const result: Array<{ name: string; path: string; text: string }> = []
    for (const skill of [...this.skills, ...this.plugins.flatMap((plugin) => plugin.skills ?? [])]) {
      await skill.updateContent?.()
      const main = skill.files?.find((file: any) => file.path === 'SKILL.md')
      if (!main || /^activation:\s*disabled\s*$/m.test(main.content)) continue
      for (const file of skill.files ?? []) {
        if (file.path.split('/').some((part: string) => !part || part === '.' || part === '..')) continue
        result.push({ name: skill.name, path: file.path, text: file.content })
      }
    }
    const guide = await this.optionsForHost.sandbox.getContext?.()
    const skills = result.filter((file) => file.path === 'SKILL.md').map((file) => file.name)
    const sessionId = this.connection().sessionId ?? ''
    const root = `lingstyle://workspace/${encodeURIComponent(sessionId)}`
    result.push({ name: 'plugin-ai', path: 'development-guide.md', text: guide ?? '当前没有开发规范。' })
    result.push({ name: 'plugin-ai', path: 'overview.md', text: `请先阅读 ${root}/plugin-ai/development-guide.md。按任务需要读取以下技能：\n${skills.map((name) => `- ${root}/${encodeURIComponent(name)}/SKILL.md`).join('\n')}\n设计器工具通过当前对话自动路由，无需传入项目标识。` })
    return result
  }
}
