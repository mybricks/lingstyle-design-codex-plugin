import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import external from 'vite-plugin-external';
import { viteSingleFile } from 'vite-plugin-singlefile';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const pluginAiBundle = process.env.PLUGIN_AI_BUNDLE ?? resolve(import.meta.dirname, '../../../plugin-ai/packages/plugin/dist/index.umd.js');

export default defineConfig({
  plugins: [
    {
      name: 'plugin-ai-bundle',
      transformIndexHtml() {
        const code = readFileSync(pluginAiBundle, 'utf8').replaceAll('</script', '<\\/script');
        return [{ tag: 'script', children: code, injectTo: 'head' }];
      },
    },
    external({
      externals: {
        react: 'React',
        'react-dom': 'ReactDOM',
        'react-dom/client': 'ReactDOM',
      },
    }),
    react({ jsxRuntime: 'classic' }),
    viteSingleFile(),
  ],
  build: {
    rolldownOptions: {
      output: { format: 'iife' },
    },
  },
});
