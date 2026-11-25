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
const server = new McpServer({ name: 'lingstyle-design', version: '0.1.0' }, {
  instructions: 'Lingstyle 用于在可视化设计器中开发页面和组件。ling_open_panel 打开设计器；代码开发遵循 designer Skill 及其编码规范。设计器 Agent 注册 ling_read_file、ling_write_file、ling_edit_file、ling_multi_edit、ling_delete_file、ling_bash 和 ling_check-status 工具。使用当前上下文中的 panelId 和 comId，先读取文件，再修改并确认。操作作用于设计器虚拟文件系统。遵循选区范围；超时后读取确认结果。工具不可用或设计器未就绪时报告原因。',
});
registerPanelBridge(server);

server.registerResource('panel', uri, {
  mimeType,
  title: 'Lingstyle 可视化设计器',
  description: 'Lingstyle 设计器的 MCP App 界面资源，由 ling_open_panel 加载；项目源码通过文件工具读取。',
}, async () => ({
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

server.registerTool('ling_open_panel', {
  title: '打开 Lingstyle 设计器',
  description: '打开 Lingstyle 可视化设计器，用于页面、组件和样式开发。已有目标面板时直接使用文件工具；本工具不执行代码修改，文件接口是否就绪以文件工具结果为准。',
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
