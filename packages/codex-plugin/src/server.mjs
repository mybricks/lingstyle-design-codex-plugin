import { createProjectStore, registerProjectTools } from './projects.mjs';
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
  instructions: 'Lingstyle 用于在可视化设计器中开发页面和组件。用户在对话中发送或引用本插件（包括仅发送插件、不附带文字）且当前没有打开 Lingstyle 应用时，默认意图是打开应用，主动调用 lingstyle_app_open，无需确认；已有目标应用实例时直接使用，不要重复打开。用户明确说明其他意图时遵循其要求。lingstyle_app_open 打开 Lingstyle 应用；代码开发遵循 designer Skill 及其编码规范。开发操作作用于已打开面板的虚拟文件系统。使用 lingstyle_files_get、lingstyle_files_update、lingstyle_files_delete，无需通过浏览器查找面板或发现 WebMCP 工具。先读取文件，再写入完整内容，最后读取确认，删除后也需读取确认。遵循用户提供的选区范围；超时后先读取确认结果再决定是否重试。工具不可用或设计器文件接口尚未就绪时，报告原因并停止，不要改用终端或本地文件工具修改插件仓库代替。所有文件操作必须显式传入当前面板上下文中的 projectId，不得省略。实际调用工具完成需求后，简要报告结果，不要只输出代码。',
});
const projects = createProjectStore();
registerProjectTools(server, projects);
registerPanelBridge(server, projects);

server.registerResource('panel', uri, {
  mimeType,
  title: 'Lingstyle 应用',
  description: 'Lingstyle 应用的 MCP App 界面资源，由 lingstyle_app_open 加载；项目源码通过文件工具读取。',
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

server.registerTool('lingstyle_app_open', {
  title: '打开 Lingstyle',
  description: '打开 Lingstyle 应用，提供项目首页和可视化设计器，用于页面、组件和样式开发。用户在对话中发送或引用本插件且当前没有打开 Lingstyle 应用时，默认主动调用本工具，包括仅发送插件、不附带文字的情况，无需确认；用户明确说明其他意图时遵循其要求。已有目标应用实例时直接使用，不要重复打开。本工具不执行代码修改，文件接口是否就绪以文件工具结果为准。',
  inputSchema: {},
  annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
  _meta: {
    ui: { resourceUri: uri },
    'openai/ui': { entrypoints: [{ type: 'thread' }] },
  },
}, async (_input, extra) => {
  return {
    content: [{ type: 'text', text: 'Lingstyle 应用已准备就绪。' }],
    structuredContent: {
      sessionId: extra._meta.sessionId
    },
  };
});

await server.connect(new StdioServerTransport());
