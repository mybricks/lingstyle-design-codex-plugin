import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import external from 'vite-plugin-external';
import { viteSingleFile } from 'vite-plugin-singlefile';

import { readFileSync } from 'node:fs';

const plugins = [
  {
    name: 'plugin-ai-bundle',
    transformIndexHtml() {
      const code = readFileSync('/Users/lianglihao/Documents/GitHub/plugin-ai/packages/plugin/dist/index.umd.js', 'utf8').replaceAll('</script', '<\\/script');
      return [{ tag: 'script', children: code, injectTo: 'head' }];
    },
  }
]

export default defineConfig({
  plugins: [
    ...plugins,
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
