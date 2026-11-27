import { cp, mkdir, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const root = new URL('../', import.meta.url);
const output = new URL('../../dist/lingstyle/', root);

// Replace only this plugin's output so removed skills do not survive repackaging.
await rm(output, { recursive: true, force: true });
await mkdir(new URL('dist/', output), { recursive: true });
for (const path of ['.codex-plugin', '.mcp.json', 'skills', 'hooks', 'dist/server.mjs', 'dist/panel.html']) {
  await cp(new URL(path, root), new URL(path, output), { recursive: true });
}

console.log(`Codex plugin packaged: ${fileURLToPath(output)}`);
