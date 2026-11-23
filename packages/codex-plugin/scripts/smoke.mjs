import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

// Exercise the distributable, including resource loading from an unrelated cwd.
const client = new Client({ name: 'panel-smoke', version: '0.1.0' });
const transport = new StdioClientTransport({
  command: process.execPath,
  args: [fileURLToPath(new URL('../dist/server.mjs', import.meta.url))],
  cwd: fileURLToPath(new URL('../../web/', import.meta.url)),
});
try {
  await client.connect(transport);
  const { tools } = await client.listTools();
  const tool = tools.find(({ name }) => name === 'open_panel');
  assert.ok(tool, 'open_panel must be discoverable');
  const uri = tool._meta.ui.resourceUri;
  assert.equal(tool._meta['openai/ui'].entrypoints[0].type, 'thread');
  const result = await client.callTool({ name: 'open_panel', arguments: {} });
  assert.ok(!result.isError);
  const { contents } = await client.readResource({ uri });
  assert.equal(contents[0].mimeType, 'text/html;profile=mcp-app');
  assert.match(contents[0].text, /<div id="root"><\/div>/);
  assert.match(contents[0].text, /<script/);
  assert.doesNotMatch(contents[0].text, /(?:src|href)="\/?assets\//);
  console.log('MCP panel smoke passed: initialize, discover, open, read bundled UI');
} finally {
  await client.close();
}
