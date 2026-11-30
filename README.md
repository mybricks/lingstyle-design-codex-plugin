# Lingstyle Codex Plugin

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

插件名称为 `lingstyle`，workspace 包名为 `@lingstyle/codex-plugin`。提供 `designer` 技能，以及 `lingstyle` MCP 服务的 `lingstyle_app_open` 和三个设计器文件工具，可通过对话打开可视化设计器，读取、创建、修改或删除虚拟项目代码。

## 扩展插件

在 `packages/codex-plugin/skills/<skill-name>/SKILL.md` 中添加技能；需要 MCP 服务时，在插件目录中新增 `.mcp.json`，并在插件清单中添加 `mcpServers` 路径。

插件清单和 `package.json` 的版本号需保持一致。插件运行依赖 `dist/server.mjs` 和 `dist/panel.html`。在仓库根目录运行以下命令，自动构建前端和 MCP 服务，并打包到根目录的 `dist/lingstyle/`：

```sh
pnpm package:codex
```

将编译产物导出到同级的 `lingstyle-design-codex-plugin-package` 目录（本机为 `/Users/lianglihao/Documents/GitHub/lingstyle-design-codex-plugin-package`），运行：

```sh
pnpm package:codex:export
```

该命令会先构建前端和 MCP 服务，再将插件文件直接写入目标目录根层级。重复执行会替换 `.codex-plugin/`、`.mcp.json`、`skills/`、`hooks/` 和 `dist/`，并生成官方可移植格式的 `plugin.json` 和 `mcp.json`（含 stdio 类型及 `${PLUGIN_ROOT}` 路径），保留目标目录的 `.git` 及其他文件。OpenAI 展示信息和钩子配置位于 `extensions.com.openai`，同时保留 Codex 兼容清单，无需额外安装依赖。

产物目录可直接作为本地插件来源加载到客户端，也可整体复制分发：

```text
dist/lingstyle/
  .codex-plugin/plugin.json
  .mcp.json
  hooks/hooks.json
  skills/
  dist/
    server.mjs
    panel.html
```

重复打包会清理并重新生成该插件产物目录。构建后的 MCP 服务已内嵌依赖，无需在插件目录安装依赖，也无需启动 Vite。开发时也可运行 `pnpm build` 后，将 `packages/codex-plugin` 作为本地插件来源加载。

加载或重新加载插件后，在对话中说“打开 Lingstyle 面板”或“在右侧打开设计面板”。客户端会通过 `lingstyle_app_open` 的 MCP App 资源加载 `packages/web` 的界面。独立浏览器预览仍使用 `pnpm dev`。应用以线程内内容标签打开，依赖支持 MCP Apps 和 thread entrypoint 的客户端，普通 MCP 客户端只能获取工具结果。

在对话中发送或引用 Lingstyle 插件（包括不附带文字）时，若当前没有打开 Lingstyle 应用，默认主动调用 `lingstyle_app_open`，无需确认；已有目标应用实例时直接使用。用户明确说明其他意图时遵循其要求。这条默认行为维护在 MCP 服务的 `instructions`、`lingstyle_app_open` 工具描述和 designer skill 中。

修改前端或 MCP 服务后需要重新运行 `pnpm build`，并重新加载插件。当前会话若已加载其他路径下的同名插件，不会自动使用本仓库的新构建。

参考：[OpenAI 插件打包文档](https://developers.openai.com/plugins/build/plugins)。


## 设计器开发技能与编码规范

`packages/codex-plugin/skills/designer/SKILL.md` 定义打开设计器、读取文件、按选区修改、写入及确认结果的流程。编码规则维护在同目录的 `references/coding-standards.md`，开发设计器内的项目代码前读取。该规范作用于设计器虚拟项目。

应用指整个 MCP App，设计器指应用内的编辑页面；“打开面板”仍作为打开应用的用户表达。资源 URI 和内部 `panel` 文件名保留，独立于对外工具分类。

MCP 服务标识 `lingstyle`、工具标识 `lingstyle_app_open` 和界面资源 URI `ui://lingstyle/panel` 保持稳定；Skill 名称为 `designer`。

工具统一命名为 `lingstyle_{分类}_{功能}`，分类使用能力或资源名，功能使用动词，必要时追加操作对象（如 `get_state`）：

| 分类 | 工具 | 用途 |
| --- | --- | --- |
| `app` | `lingstyle_app_open` | 打开 Lingstyle 应用（项目首页和设计器） |
| `files` | `read_file`、`write_file`、`delete_file` | 虚拟项目文件操作 |
| `projects` | `lingstyle_projects_list`、`lingstyle_projects_create`、`lingstyle_projects_get`、`lingstyle_projects_update`、`lingstyle_projects_delete` | 本机持久化项目管理（app-only） |
| `bridge` | `lingstyle_bridge_connect`、`lingstyle_bridge_poll`、`lingstyle_bridge_result`、`lingstyle_bridge_disconnect` | 面板通信（app-only） |

## 设计器文件操作（MCP Server 桥接）

模型可直接调用 `read_file`、`write_file`、`delete_file`，无需通过浏览器发现 WebMCP 文件工具。文件仍保存在当前设计器虚拟文件系统中，服务端不读写本地项目文件。

面板通过 MCP App 的 `callServerTool` 连接服务端，以 app-only 内部工具长轮询领取操作，调用 `_sandbox_.helpers` 后回传结果。桥接不需要额外的 HTTP 端口。宿主必须支持 MCP App 调用 app-only 工具和并发 MCP 请求。

应用连接后通过 `updateModelContext` 提供 `sessionId` 与当前项目状态：已选择项目时说明 `projectId` 用于项目存储操作；首页或缺少 `projectId` 时提示用户先选择或创建项目，返回首页时替换旧项目上下文。设计器工具从宿主调用元数据读取 `sessionId`（兼容 `openai/session`），不需要传入 `projectId`；缺少会话标识时返回错误。心跳超过 30 秒视为离线，操作超过 25 秒返回错误；超时不代表写入未执行，应读取确认后再决定是否重试。桥接连接成功不代表设计器文件接口已初始化，未就绪时会返回实际错误。

运行 `pnpm check`、`pnpm build`、`pnpm --filter @lingstyle/codex-plugin test` 验证。重新加载插件并打开设计器后，在同一会话要求读取文件，再修改一个文件并读取确认。自动测试验证了服务端与模拟面板之间的路由、读写删除、多面板保护、错误回传和断连；实际桌面宿主仍需完成上述联调。

## 本机项目存储

项目通过 `src/projects.mjs` 提供的 app-only MCP 工具增删改查：首页使用 `lingstyle_projects_list` 和 `lingstyle_projects_create`，另外提供 `lingstyle_projects_get`、`lingstyle_projects_update`、`lingstyle_projects_delete`。更新可传入 `title` 或 JSON `data`，删除为永久删除。

默认写入 `~/.lingstyle/projects/<projectId>/`，可通过 MCP 服务的 `LINGSTYLE_DATA_DIR` 环境变量指定数据根目录。数据独立于插件安装位置；目录内的 `project.json` 保存标题、时间、格式版本以及 `dumpPath: "./dump.json"`；`dump.json` 独立保存项目数据，创建时为 `{}`。项目目录可继续扩展其他文件。读取或列出旧版 `<projectId>.json` 项目时会自动迁移到新目录结构，保留原有数据。服务端生成 UUID、校验 ID，并通过临时文件原子替换保存；同一项目的修改使用跨进程目录锁，服务异常退出遗留的 `.lock` 目录需在确认无写入进程后手动移除。

首页不使用浏览器本地存储；独立 Vite 预览不连接 MCP，需在插件面板验证真实项目操作。此前 localStorage 中的演示项目不会自动迁移。此阶段持久化项目记录及接口传入的 data，尚未接入设计器画布的快照保存/恢复。

桥接仅在设计器路由下连接，建联、轮询、结果回传和断联按 `sessionId` 路由，与项目存储无关。同一 MCP 服务内，同一会话同时只允许一个活跃编辑连接；内部 `connectionId` 防止旧连接的延迟清理影响新连接。项目加载和保存继续通过 `projectId` 调用 projects CRUD。不同 MCP 服务进程的桥接连接彼此独立。
