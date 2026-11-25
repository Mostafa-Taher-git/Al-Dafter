import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';

const projectRoot = import.meta.dirname || process.cwd();

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  return {
    plugins: [react()],
    root: '.',
    server: {
      port: Number(env.VITE_PORT || 1420),
      strictPort: true,
      host: true,
    },
    build: {
      outDir: 'dist',
      emptyOutDir: true,
    },
    resolve: {
      alias: {
        '@': path.resolve(projectRoot, 'src'),
      },
    },
  };
});
