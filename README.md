# Lingstyle Design Codex Plugin

使用 pnpm workspace 管理的 Codex 插件项目。

## 开始

需要 Node.js 22.12+ 和 pnpm 10。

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
    skills/panel/             # 对话打开右侧面板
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

插件名称为 `lingstyle-design`，workspace 包名为 `@lingstyle/codex-plugin`。提供 `lingstyle-panel.open_panel` MCP 工具和 `panel` 技能，可通过对话打开客户端右侧的 UI 面板。

## 扩展插件

在 `packages/codex-plugin/skills/<skill-name>/SKILL.md` 中添加技能；需要 MCP 服务时，在插件目录中新增 `.mcp.json`，并在插件清单中添加 `mcpServers` 路径。

插件清单和 `package.json` 的版本号需保持一致。插件运行依赖 `dist/server.mjs` 和 `dist/panel.html`。发布或加载前先在仓库根目录运行 `pnpm build`，再将 `packages/codex-plugin` 作为本地插件来源加载到客户端；打包分发时必须包含 `dist/`。构建后的 MCP 服务已内嵌依赖，无需在插件目录安装依赖，也无需启动 Vite。

加载或重新加载插件后，在对话中说“打开 Lingstyle 面板”或“在右侧打开设计面板”。客户端会通过 `open_panel` 的 MCP App 资源加载 `packages/web` 的界面。独立浏览器预览仍使用 `pnpm dev`。右侧展示依赖支持 MCP Apps 和 thread entrypoint 的客户端，普通 MCP 客户端只能获取工具结果。

修改前端或 MCP 服务后需要重新运行 `pnpm build`，并重新加载插件。当前会话若已加载其他路径下的同名插件，不会自动使用本仓库的新构建。

参考：[OpenAI 插件打包文档](https://developers.openai.com/plugins/build/plugins)。


## 对话控制面板示例（桌面端 WebMCP）

运行 `pnpm build` 后重新加载本地插件，打开 Lingstyle 面板。面板显示“WebMCP 已就绪 · 已注册 2 个工具”时，在同一对话输入：

> 把 Lingstyle 面板计数设为 42，颜色改为 #16a34a。

Agent 通过桌面端 WebMCP 工具发现能力调用 `lingstyle_update_demo`，当前面板直接更新；`lingstyle_get_demo_state` 可读取更新后的状态。控制工具由前端 `document.modelContext.registerTool()` 注册，不注册到 MCP 服务，也不绑定 `ui.resourceUri`。手动按钮和对话工具共享同一份状态，关闭或重新加载面板会重置示例。

如果显示“当前环境未提供 WebMCP”，说明当前宿主未向该页面暴露 API；普通浏览器预览只能手动操作。显示注册成功只证明页面注册完成，仍需 Agent 具备 WebMCP 发现和调用能力才能完成对话控制。

协议参考：https://github.com/openai/mcp-extensions/blob/main/docs/spec.md#webmcp
