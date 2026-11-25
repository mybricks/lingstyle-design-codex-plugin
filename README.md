# Lingstyle Design Codex Plugin

使用 pnpm workspace 管理的 Codex 插件项目。

## 开始

需要 Node.js 22.12+ 和 pnpm 10。面板使用包含 `createAgent` 接口的 plugin-ai UMD 构建，默认从相邻的 `../plugin-ai/packages/plugin/dist/index.umd.js` 读取。先在 `plugin-ai` 仓库运行 `npm run build:plugin`。也可以通过环境变量 `PLUGIN_AI_BUNDLE` 指定构建产物的绝对路径。

```sh
pnpm install
pnpm check
```

## 目录

```text
packages/
  web/                        # Vite + React + TypeScript 前端
  codex-plugin/
    .codex-plugin/plugin.json  # Codex 插件清单
    skills/designer/          # 打开设计器及开发虚拟项目代码
    src/server.mjs            # MCP App 服务
    scripts/                  # 构建与校验
    package.json
pnpm-workspace.yaml
```

## 前端开发

```sh
pnpm dev      # 启动前端开发服务
pnpm check    # 检查所有 workspace 包
pnpm build    # 类型检查并构建前端
pnpm preview  # 预览构建产物
```

前端位于 `packages/web`，包名为 `@lingstyle/web`。组件样式使用 `*.module.less`，通过 `import styles from './App.module.less'` 引入；全局样式放在 `src/global.less`。Vite 自动处理 Less 和 CSS Modules，构建产物位于 `packages/web/dist`。

插件名称为 `lingstyle-design`，workspace 包名为 `@lingstyle/codex-plugin`。提供 `designer` 技能和 `lingstyle-design` MCP 服务。打开面板后，CodexAgent 将组件的文件工具、状态工具和技能资源注册到 MCP；从设计器输入框发送的消息进入当前 Codex 对话。

## 扩展插件

在 `packages/codex-plugin/skills/<skill-name>/SKILL.md` 中添加技能；需要 MCP 服务时，在插件目录中新增 `.mcp.json`，并在插件清单中添加 `mcpServers` 路径。

插件清单和 `package.json` 的版本号需保持一致。插件运行依赖 `dist/server.mjs` 和 `dist/panel.html`。发布或加载前先在仓库根目录运行 `pnpm build`，再将 `packages/codex-plugin` 作为本地插件来源加载到客户端；打包分发时必须包含 `dist/`。构建后的 MCP 服务已内嵌依赖，无需在插件目录安装依赖，也无需启动 Vite。

加载或重新加载插件后，在对话中说“打开 Lingstyle 面板”或“在右侧打开设计面板”。客户端会通过 `ling_open_panel` 的 MCP App 资源加载 `packages/web` 的界面。独立浏览器预览仍使用 `pnpm dev`。右侧展示依赖支持 MCP Apps 和 thread entrypoint 的客户端，普通 MCP 客户端只能获取工具结果。

修改前端或 MCP 服务后需要重新运行 `pnpm build`，并重新加载插件。当前会话若已加载其他路径下的同名插件，不会自动使用本仓库的新构建。

参考：[OpenAI 插件打包文档](https://developers.openai.com/plugins/build/plugins)。


## 设计器开发技能与编码规范

`packages/codex-plugin/skills/designer/SKILL.md` 定义打开设计器、读取文件、按选区修改、写入及确认结果的流程。编码规则维护在同目录的 `references/coding-standards.md`，开发设计器内的项目代码前读取。该规范作用于设计器虚拟项目。

MCP 服务标识为 `lingstyle-design`，打开面板的工具为 `ling_open_panel`，界面资源 URI 为 `ui://lingstyle/panel`，Skill 名称为 `designer`。

## WebMCP 示例能力

前端仍注册 `lingstyle_get_demo_state` 与 `lingstyle_update_demo`，用于计数器和预览颜色示例状态，不读写设计器项目源码。当前设计器页面未展示原计数器示例界面；这些工具仅用于宿主 WebMCP 联调，不是页面开发入口。调用要求宿主同时支持 WebMCP 工具注册、发现和执行。

## 设计器文件操作（MCP Server 桥接）

模型可调用 `ling_read_file`、`ling_write_file`、`ling_edit_file`、`ling_multi_edit`、`ling_delete_file`、`ling_bash` 和 `ling_check-status`。这些工具在对应组件的 AgentSandbox 中执行，`ling_bash` 使用虚拟文件系统命令代理。

面板通过 MCP App 的 `callServerTool` 连接服务端，以 app-only 内部工具长轮询领取操作，调用 `_sandbox_.helpers` 后回传结果。桥接不需要额外的 HTTP 端口。宿主必须支持 MCP App 调用 app-only 工具和并发 MCP 请求。计数器和颜色示例状态工具仍使用 WebMCP。

面板连接后提供 `panelId`，从设计器发送的消息包含对应的 `comId`。Agent 工具调用需要传入这两个标识。心跳超过 30 秒视为离线，操作超过 25 秒返回错误；超时后应读取确认，再决定是否重试。桥接连接成功后，设计器文件接口仍需完成初始化。

运行 `pnpm check`、`pnpm build`、`pnpm --filter @lingstyle/codex-plugin test` 验证。重新加载插件并打开设计器后，在同一会话要求读取文件，再修改一个文件并读取确认。自动测试验证了服务端与模拟面板之间的路由、读写删除、多面板保护、错误回传和断连；实际桌面宿主仍需完成上述联调。
