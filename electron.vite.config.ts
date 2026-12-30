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
      dedupe: ['@radix-ui/react-dismissable-layer', '@radix-ui/react-focus-scope'],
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
      chunkSizeWarningLimit: 1200,
      modulePreload: {
        // Keep lazy-loaded sync & P2P chunks out of index.html modulepreload when unpaired.
        resolveDependencies: (_filename, deps) => deps.filter((dep) => (
          !dep.includes('vendor-sync') && !dep.includes('vendor-p2p') && !dep.includes('p2p-sync')
        )),
      },
      rollupOptions: {
        input: pathFromRoot('src/renderer/index.html'),
        output: {
          manualChunks(id) {
            if (!id.includes('node_modules')) return undefined;
            const normalized = id.replaceAll('\\', '/');
            if (normalized.includes('/node_modules/react/') || normalized.includes('/node_modules/react-dom/') || normalized.includes('/node_modules/scheduler/')) {
              return 'vendor-react';
            }
            if (
              normalized.includes('/node_modules/@blocknote/') &&
              !/\/node_modules\/@blocknote\/core\/dist\/[a-z]{2}(?:-[a-z]+)?-[A-Za-z0-9_-]+\.js$/.test(normalized)
            ) {
              return 'vendor-editor';
            }
            if (
              normalized.includes('/node_modules/@tiptap/') ||
              normalized.includes('/node_modules/prosemirror-') ||
              normalized.includes('/node_modules/y-prosemirror/') ||
              normalized.includes('/node_modules/shiki/') ||
              normalized.includes('/node_modules/@shikijs/') ||
              normalized.includes('/node_modules/lowlight/') ||
              normalized.includes('/node_modules/highlight.js/')
            ) {
              return 'vendor-editor';
            }
            if (normalized.includes('/node_modules/@radix-ui/') || normalized.includes('/node_modules/@ariakit/') || normalized.includes('/node_modules/@floating-ui/')) {
              return 'vendor-ui';
            }
            if (normalized.includes('/node_modules/@tanstack/') || normalized.includes('/node_modules/@dnd-kit/')) {
              return 'vendor-database';
            }
            if (
              normalized.includes('/node_modules/peerjs/') ||
              normalized.includes('/node_modules/simple-peer/')
            ) {
              return 'vendor-p2p';
            }
            if (
              normalized.includes('/node_modules/yjs/') ||
              normalized.includes('/node_modules/lib0/')
            ) {
              return 'vendor-sync';
            }
            if (normalized.includes('/node_modules/katex/')) {
              return 'vendor-math';
            }
            if (normalized.includes('/node_modules/lucide-react/')) {
              return 'vendor-icons';
            }
            if (normalized.includes('/node_modules/jsqr/') || normalized.includes('/node_modules/qrcode/')) {
              return 'vendor-qr';
            }
            if (normalized.includes('/node_modules/marked/') || normalized.includes('/node_modules/sanitize-html/') || normalized.includes('/node_modules/html-to-text/')) {
              return 'vendor-markdown';
            }
            return undefined;
          },
        },
      },
    },
  },
});
