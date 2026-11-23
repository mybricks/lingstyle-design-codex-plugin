import { copyFile, mkdir } from 'node:fs/promises';
import { build } from 'esbuild';

const root = new URL('../', import.meta.url);
await mkdir(new URL('dist/', root), { recursive: true });
await copyFile(new URL('../../web/dist/index.html', import.meta.url), new URL('dist/panel.html', root));
await build({
  entryPoints: [new URL('src/server.mjs', root).pathname],
  outfile: new URL('dist/server.mjs', root).pathname,
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" },
});
