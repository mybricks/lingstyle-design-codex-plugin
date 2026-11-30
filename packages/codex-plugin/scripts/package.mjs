import { cp, mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const root = new URL('../', import.meta.url);
const exporting = process.argv.includes('--export');
const output = exporting
  ? new URL('../../../lingstyle-design-codex-plugin-package/', root)
  : new URL('../../dist/lingstyle/', root);
const paths = ['.codex-plugin', '.mcp.json', 'skills', 'hooks', 'dist/server.mjs', 'dist/panel.html'];

// Verify the build exists before replacing the previous package.
for (const path of paths) await stat(new URL(path, root));

// The export destination may be a separate Git repository. Preserve its metadata
// and unrelated files, replacing only the directories and files owned by us.
if (exporting) {
  for (const path of ['.codex-plugin', '.mcp.json', 'skills', 'hooks', 'dist']) {
    await rm(new URL(path, output), { recursive: true, force: true });
  }
} else {
  await rm(output, { recursive: true, force: true });
}
await mkdir(new URL('dist/', output), { recursive: true });
for (const path of paths) {
  await cp(new URL(path, root), new URL(path, output), { recursive: true });
}

if (exporting) {
  const manifest = JSON.parse(await readFile(new URL('.codex-plugin/plugin.json', root), 'utf8'));
  const mcp = JSON.parse(await readFile(new URL('.mcp.json', root), 'utf8'));
  const { skills, mcpServers, ...metadata } = manifest;
  const { hooks, interface: display, ...identity } = metadata;
  const portableManifest = {
    $schema: 'https://agent-plugins.org/schemas/1.0.0/plugin.schema.json',
    ...identity,
    extensions: { 'com.openai': { hooks, interface: display } },
  };
  const portableMcp = {
    $schema: 'https://agent-plugins.org/schemas/1.0.0/mcp.schema.json',
    mcpServers: Object.fromEntries(Object.entries(mcp.mcpServers).map(([name, server]) => [name, {
      ...server,
      type: 'stdio',
      args: server.args.map((arg) => arg.startsWith('./') ? `${'${PLUGIN_ROOT}'}/${arg.slice(2)}` : arg),
      cwd: '${PLUGIN_ROOT}',
    }])),
  };
  await writeFile(new URL('plugin.json', output), `${JSON.stringify(portableManifest, null, 2)}\n`);
  await writeFile(new URL('mcp.json', output), `${JSON.stringify(portableMcp, null, 2)}\n`);
}

console.log(`Codex plugin packaged: ${fileURLToPath(output)}`);
