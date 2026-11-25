import type { App } from '@modelcontextprotocol/ext-apps'

type Tool = {
  name: string
  description: string
  parameters?: Record<string, unknown>
  validate?: (input: unknown, context?: unknown) => void
  execute: (input: unknown, context?: unknown) => Promise<{ output: string }>
}

type Connection = { client: App | null; panelId: string | null }

const agents = new Map<string, CodexAgent>()
export function getCodexAgent(comId: string) { return agents.get(comId) }
export function getCodexAgents() { return [...agents.entries()] }

const api = (window as any).MyBricksPluginAI

/** Adapts plugin-ai's Agent interface to the conversation hosting this MCP App. */
export class CodexAgent extends api.Agent {
  readonly kind = 'codex'
  private readonly optionsForHost: any
  private readonly comId: string
  private readonly connection: () => Connection
  private readonly refreshVirtualFiles: () => Promise<void>
  private plugins: any[] = []
  private initialization?: Promise<void>
  private toolsForHost: Tool[] = []
  private readonly skills: any[]
  private readonly designerHistory: unknown

  constructor(options: any, comId: string, connection: () => Connection, refreshVirtualFiles: () => Promise<void>) {
    super({ ...options, history: undefined, disabledModes: ['plan', 'ask'] })
    this.optionsForHost = options
    this.comId = comId
    this.connection = connection
    this.refreshVirtualFiles = refreshVirtualFiles
    this.skills = options.skills ?? []
    this.designerHistory = options.history && options.key ? api.bindHistory(options.history, options.key) : null
    agents.set(comId, this)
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
      this.toolsForHost = [
        api.createReadTool(sandbox), api.createWriteTool(sandbox),
        api.createEditTool(sandbox), api.createMultiEditTool(sandbox),
        api.createDeleteTool(sandbox), api.createBashTool(sandbox.commands),
        ...(options.tools ?? []), ...this.plugins.flatMap((plugin) => plugin.tools ?? []),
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
    await this.initializePlugins()
    await this.refreshVirtualFiles()
    if (params.attachments?.length) throw new Error('Codex 面板暂不支持发送附件，请在 Codex 对话中添加。')
    const { client, panelId } = this.connection()
    if (!client || !panelId) throw new Error('Codex 面板尚未连接')
    const registration = await client.callServerTool({ name: 'lingstyle_bridge_register', arguments: {
      panelId, agents: [{ comId: this.comId, tools: await this.getToolDefinitions(), resources: await this.getResources() }],
    } })
    if (registration.isError) throw new Error(JSON.stringify(registration.content))
    const originalMessage = params.modelMessage ?? params.message ?? ''
    const templates = api.createMbsTemplates(api.collectPluginPromptTemplates(this.plugins), this.optionsForHost.locale)
    const message = api.expandMbsTemplateMessage(originalMessage, templates) ?? originalMessage
    const formatted = await this.optionsForHost.formatUserMessage?.({ ...params, message })
    const context = await this.optionsForHost.getAttachmentContextMessages?.({
      mode: 'build', previousMode: null, turnStartTime: Date.now(), previousAttachmentContext: null,
    }) ?? []
    for (const plugin of this.plugins) {
      if (!plugin.getAttachmentContextMessages) continue
      try {
        context.push(...await plugin.getAttachmentContextMessages({
          sandbox: this.optionsForHost.sandbox, configDirName: this.optionsForHost.configDirName,
          mode: 'build', previousMode: null, turnStartTime: Date.now(),
        }) ?? [])
      } catch (error) { console.warn('Plugin context failed', error) }
    }
    const parts = context.map((item: any) => typeof item === 'string' ? item : item.content).filter(Boolean)
    const overview = `lingstyle://workspace/${encodeURIComponent(panelId)}/${encodeURIComponent(this.comId)}/plugin-ai/overview.md`
    const text = [`面板 panelId: ${panelId}。组件 comId: ${this.comId}。请先读取 ${overview}，再使用该组件的工具。`, ...parts, formatted?.message ?? message].join('\n\n')
    const response = await client.sendMessage({ role: 'user', content: [{ type: 'text', text }] })
    if (response.isError) throw new Error(JSON.stringify(response.content ?? response))
    ;(window as any).antd?.message?.success('已发送到 Codex')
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
    const panelId = this.connection().panelId ?? ''
    const root = `lingstyle://workspace/${encodeURIComponent(panelId)}/${encodeURIComponent(this.comId)}`
    result.push({ name: 'plugin-ai', path: 'development-guide.md', text: guide ?? '当前没有开发规范。' })
    result.push({ name: 'plugin-ai', path: 'overview.md', text: `请先阅读 ${root}/plugin-ai/development-guide.md。按任务需要读取以下技能：\n${skills.map((name) => `- ${root}/${encodeURIComponent(name)}/SKILL.md`).join('\n')}\n调用工具时传入当前 panelId 和 comId。` })
    return result
  }
}
