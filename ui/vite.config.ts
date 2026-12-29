import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => {
  const isMcp = mode === 'mcp';
  const devPort = process.env.SWARMZ_DEV_PORT ?? '7777';

  return {
    plugins: [react()],
    build: {
      outDir: isMcp ? 'dist/mcp' : 'dist/web',
      emptyOutDir: true,
      target: 'es2022',
    },
    server: {
      proxy: {
        '/api': `http://127.0.0.1:${devPort}`,
      },
    },
  };
});
