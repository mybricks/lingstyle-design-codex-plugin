import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import external from 'vite-plugin-external';
import { viteSingleFile } from 'vite-plugin-singlefile';

export default defineConfig({
  plugins: [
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
