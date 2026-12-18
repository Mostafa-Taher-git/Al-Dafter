import react from '@vitejs/plugin-react';
import { defineConfig } from 'electron-vite';
import { resolve } from 'node:path';

const root = process.cwd();
const pathFromRoot = (value: string): string => resolve(root, value);

export default defineConfig({
  main: {
    resolve: {
      alias: {
        '@shared': pathFromRoot('src/shared'),
      },
    },
    build: {
      rollupOptions: {
        input: pathFromRoot('src/main/index.ts'),
      },
    },
  },
  preload: {
    resolve: {
      alias: {
        '@shared': pathFromRoot('src/shared'),
      },
    },
    build: {
      rollupOptions: {
        input: pathFromRoot('src/preload/index.ts'),
        output: {
          format: 'cjs',
          entryFileNames: 'index.cjs',
        },
      },
    },
  },
  renderer: {
    root: pathFromRoot('src/renderer'),
    resolve: {
      alias: {
        '@renderer': pathFromRoot('src/renderer'),
        '@shared': pathFromRoot('src/shared'),
        '@blocknote-core-emoji-data-raw': pathFromRoot('node_modules/@blocknote/core/dist/emoji-data.js'),
        '@blocknote/core/emoji-data': pathFromRoot('src/renderer/components/blocknote-emoji-data.ts'),
      },
    },
    plugins: [react()],
    build: {
      target: 'chrome83',
      rollupOptions: {
        input: pathFromRoot('src/renderer/index.html'),
      },
    },
  },
});
