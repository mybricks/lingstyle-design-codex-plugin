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
  const json = (result) => JSON.parse(result.content.find((block) => block.type === 'text').text);
  const call = (name, args = {}) => client.callTool({ name, arguments: args });
  for (const name of ['lingstyle_get_files', 'lingstyle_update_files', 'lingstyle_delete_files']) {
    assert.ok(tools.some((tool) => tool.name === name));
  }
  assert.ok((await call('lingstyle_get_files')).isError, 'No panel must fail');
  const { panelId } = json(await call('lingstyle_bridge_connect'));
  for (const [name, args] of [
    ['lingstyle_get_files', {}],
    ['lingstyle_update_files', { files: [] }],
    ['lingstyle_delete_files', { paths: [] }],
  ]) {
    assert.ok(tools.find((tool) => tool.name === name).inputSchema.required.includes('panelId'));
    for (const id of [undefined, '', '   ']) {
      const result = await call(name, { ...args, ...(id === undefined ? {} : { panelId: id }) });
      assert.ok(result.isError, `${name} must reject missing/empty panelId even with one live panel`);
      assert.match(result.content.find((block) => block.type === 'text').text, /panelId/);
    }
  }
  assert.ok((await call('lingstyle_get_files', { panelId: 'unknown-panel' })).isError);

  for (const [method, input, expected] of [
    ['lingstyle_get_files', {}, [{ path: 'index.tsx', content: 'hello' }]],
    ['lingstyle_update_files', { files: [{ path: 'index.tsx', content: 'updated' }] }, { paths: ['index.tsx'] }],
    ['lingstyle_delete_files', { paths: ['index.tsx'] }, { paths: ['index.tsx'] }],
  ]) {
    const operation = call(method, { panelId, ...input });
    const { command } = json(await call('lingstyle_bridge_poll', { panelId }));
    assert.equal(command.method, method);
    assert.deepEqual(command.input, input);
    await call('lingstyle_bridge_result', { panelId, requestId: command.requestId, result: expected });
    assert.deepEqual(json(await operation), expected);
  }
  const second = json(await call('lingstyle_bridge_connect'));
  assert.ok((await call('lingstyle_get_files')).isError, 'Multiple panels require a target');
  const operation = call('lingstyle_get_files', { panelId });
  const { command } = json(await call('lingstyle_bridge_poll', { panelId }));
  assert.equal(json(await call('lingstyle_bridge_result', { panelId: second.panelId, requestId: command.requestId, result: [] })).accepted, false);
  await call('lingstyle_bridge_result', { panelId, requestId: command.requestId, error: '设计器尚未就绪' });
  assert.ok((await operation).isError, 'Panel errors must reach the model');
  const interrupted = call('lingstyle_get_files', { panelId });
  await call('lingstyle_bridge_poll', { panelId });
  await call('lingstyle_bridge_disconnect', { panelId });
  assert.ok((await interrupted).isError, 'Disconnect must reject pending operations');
  await call('lingstyle_bridge_disconnect', second);
  console.log('MCP smoke passed: bundled UI, file routing, multiple panels, errors, disconnect');
} finally {
  await client.close();
}
