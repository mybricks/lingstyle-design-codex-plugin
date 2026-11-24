---
name: panel
description: Open the Lingstyle Design UI in the client right-side panel when the user asks to open the Lingstyle panel, design panel, or plugin UI.
---

# Lingstyle 面板

当用户要求打开 Lingstyle 面板、设计面板、插件 UI 或客户端右侧面板时，调用 `lingstyle-panel` MCP 服务的 `open_panel` 工具。

直接调用工具，无需确认。工具关联的 MCP App 会显示 `packages/web` 构建的界面。不要通过浏览器打开 localhost，也不要启动开发服务器来代替客户端面板。

工具失败时如实说明错误；不要声称面板已经打开。


面板打开后，若用户要求修改面板中的计数或颜色，使用桌面端的 WebMCP / site tools 能力发现已打开 Lingstyle App 的工具：`lingstyle_get_demo_state` 和 `lingstyle_update_demo`。不要再次调用 `open_panel` 来传递控制指令。若当前会话没有可用的 WebMCP 工具发现或调用能力，如实说明，不要声称更新成功。
