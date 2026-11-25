---
name: designer
description: Open the Lingstyle Design visual designer and create, read, modify, or delete project code in its virtual filesystem. Use for page, component, layout, styling, and selected-element changes inside Lingstyle.
---

# Lingstyle 设计器

## 打开设计器

用户要求打开 Lingstyle 面板、设计器或插件 UI 时，直接调用 `lingstyle-design` MCP 服务的 `open_panel`，无需确认。该工具加载设计器界面；设计器文件接口是否就绪以文件工具返回结果为准。

已有目标面板时直接操作，不要重复调用 `open_panel` 来传递修改指令。不要用浏览器打开 localhost 或启动开发服务器来代替插件面板。

## 开发设计器内的项目代码

创建或修改代码前，必须阅读 [面板代码开发规范](references/coding-standards.md)，遵循其中已填写的规则。规范适用于设计器虚拟项目中的代码。

1. 从当前面板上下文获取 `panelId`，每次文件工具调用都显式传入该值。缺少目标标识时请求用户打开目标设计器或提供当前面板上下文，不要猜测标识或选择其他面板。
2. 调用 `lingstyle_get_files` 读取当前全部文件及完整内容，再定位需要修改的源码。
3. 使用 `lingstyle_update_files` 创建或覆盖文件。`files` 中每项包含 `path` 和完整 `content`，不接受补丁；仅提交需要变更的文件。需要删除时使用 `lingstyle_delete_files` 的 `paths`。
4. 修改或删除后再次读取文件，确认实际结果，再简要报告变更及验证情况。文件内容确认不等于界面运行验证，不要声称完成未执行的构建或视觉检查。

这些工具操作已打开设计器的虚拟文件系统，无需通过浏览器发现 WebMCP 工具。不要用终端或本地文件工具修改插件仓库来代替设计器内的项目操作。

## 选区与修改范围

用户附带 focus 选区或元素上下文时，根据其中的源码位置、结构和样式信息定位代码，默认仅修改该元素及完成需求所必需的相关代码。无法定位时说明缺少的信息，不要扩大为整个页面重建。没有选区时按用户需求确定范围。

## 错误处理

工具不可用、面板断开或设计器文件接口尚未就绪时，报告实际原因并停止依赖该接口的操作。写入或删除超时可能已经执行，先读取确认，再决定是否重试，不要盲目重复提交。

## WebMCP 示例

仅当用户明确要求操作计数器或预览颜色示例时，使用宿主提供的 WebMCP 工具发现能力查找 `lingstyle_get_demo_state` 和 `lingstyle_update_demo`。这两个工具只操作示例状态，不修改设计器项目代码。宿主不支持发现或调用时如实说明。
