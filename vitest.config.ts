import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';

export default defineConfig({
  resolve: {
    alias: {
      '@shared': fileURLToPath(new URL('./src/shared', import.meta.url)),
      '@renderer': fileURLToPath(new URL('./src/renderer', import.meta.url)),
      '@blocknote-core-emoji-data-raw': fileURLToPath(new URL('./node_modules/@blocknote/core/dist/emoji-data.js', import.meta.url)),
      '@blocknote/core/emoji-data': fileURLToPath(new URL('./src/renderer/components/blocknote-emoji-data.ts', import.meta.url)),
    },
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts', 'tests/**/*.test.tsx'],
    testTimeout: 30000,
    restoreMocks: true,
  },
});
