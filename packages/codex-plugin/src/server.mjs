import { registerPanelBridge } from './panel-bridge.mjs';
import { readFile } from 'node:fs/promises';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';

const uri = 'ui://lingstyle/panel';
const mimeType = 'text/html;profile=mcp-app';
// Shared by script/style/image loads and fetch-based component loaders.
const allowedDomains = [
  'https://cdn.jsdelivr.net',
  'https://cdnjs.cloudflare.com',
  'https://*.eckwai.com',
  'https://*.beckwai.com',
  'https://*.ecukwai.com',
  'https://*.kuaishou.com',
];
const server = new McpServer({ name: 'lingstyle-panel', version: '0.1.0' }, {
  instructions: 'Lingstyle 开发操作作用于已打开面板的虚拟文件系统。使用 lingstyle_get_files、lingstyle_update_files、lingstyle_delete_files，无需通过浏览器查找面板或发现 WebMCP 工具。先读取文件，再写入完整内容，最后读取确认。工具不可用或设计器文件接口尚未就绪时，报告原因并停止，不要改用终端或本地文件工具修改插件仓库代替。所有文件操作必须显式传入当前面板上下文中的 panelId，不得省略。实际调用工具完成需求后，简要报告结果，不要只输出代码。',
});
registerPanelBridge(server);

server.registerResource('panel', uri, { mimeType }, async () => ({
  contents: [{
    uri,
    mimeType,
    text: await readFile(new URL('./panel.html', import.meta.url), 'utf8'),
    _meta: {
      ui: {
        csp: {
          connectDomains: allowedDomains,
          resourceDomains: allowedDomains,
        },
      },
      'openai/ui': {
        availableDisplayModes: ['fullscreen'],
        preferredDisplayMode: 'fullscreen',
      },
    },
  }],
}));

server.registerTool('open_panel', {
  title: '打开 Lingstyle 面板',
  description: 'Open the Lingstyle Design UI in the client side panel. Use when the user asks to open the Lingstyle UI or right-side panel.',
  inputSchema: {},
  annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
  _meta: {
    ui: { resourceUri: uri },
    'openai/ui': { entrypoints: [{ type: 'thread' }] },
  },
}, async () => ({
  content: [{ type: 'text', text: 'Lingstyle Design 面板已准备就绪。' }],
  structuredContent: { title: 'Lingstyle Design' },
}));

await server.connect(new StdioServerTransport());
