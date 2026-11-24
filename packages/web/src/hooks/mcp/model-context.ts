import type { App } from '@modelcontextprotocol/ext-apps';

const fileOperationRules = `当前开发目标是已打开的 Lingstyle 设计器，文件路径属于设计器虚拟文件系统。
开发时先发现当前面板的 WebMCP 工具，所有文件读写仅通过以下工具完成：
- lingstyle_get_files：开发前读取当前文件，写入完成后再次读取确认。
- lingstyle_update_files：创建或更新文件，content 必须是完整文件内容。
- lingstyle_delete_files：按需删除文件。
不要使用终端或本地文件工具修改插件仓库来完成设计器中的开发需求。
工具不可用或设计器尚未就绪时，报告原因并停止，不要改用其他文件操作方式。
实际调用工具完成需求后，简要报告结果，不要只输出代码。`;

// 每次提交需求前同步完整上下文，避免上下文被移除后继续发送缺少规则的需求。
export async function updateDesignerContext(client: App) {
  await client.updateModelContext({
    content: [{
      type: 'text',
      text: fileOperationRules,
      annotations: { audience: ['assistant'] },
    }],
  });
}
