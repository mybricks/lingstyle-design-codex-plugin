import assert from 'node:assert/strict';
import { readFile, stat } from 'node:fs/promises';

const root = new URL('../', import.meta.url);
const readJson = async (path) => JSON.parse(await readFile(new URL(path, root), 'utf8'));
const manifest = await readJson('.codex-plugin/plugin.json');
const pkg = await readJson('package.json');

assert.match(manifest.name, /^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Invalid plugin name');
assert.equal(manifest.version, pkg.version, 'Plugin and package versions must match');
assert.ok(manifest.description?.trim(), 'Plugin description is required');
assert.equal(manifest.skills, './skills/');
assert.ok((await stat(new URL(manifest.skills, root))).isDirectory(), 'Skills directory is missing');
assert.equal(manifest.mcpServers, './.mcp.json');
assert.equal(manifest.hooks, './hooks/hooks.json');
const hooks = await readJson(manifest.hooks);
for (const event of ['PreModelRequest', 'Stop', 'Interrupt']) {
  const handler = hooks.hooks[event][0].hooks[0];
  assert.equal(handler.type, 'mcp_tool');
  assert.equal(handler.server, 'lingstyle');
  assert.equal(handler.tool, 'lingstyle_hooks');
  assert.deepEqual(handler.input, {
    hook_event_name: event, session_id: '${session_id}',
  });
}
const mcp = await readJson(manifest.mcpServers);
assert.equal(mcp.mcpServers['lingstyle'].command, 'node');
await stat(new URL('skills/designer/SKILL.md', root));
await stat(new URL('skills/designer/references/coding-standards.md', root));
await stat(new URL('src/server.mjs', root));

console.log(`Plugin scaffold valid: ${manifest.name}@${manifest.version}`);
