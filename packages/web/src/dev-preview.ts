// 独立浏览器中的 dev 模式直接预览设计器；Codex 内嵌面板仍走 MCP 项目流程。
export const isDevPreview = import.meta.env.DEV && window.parent === window
