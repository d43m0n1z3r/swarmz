import fs from 'node:fs';
import path from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';

function renameToAppHtml(outDir: string) {
  return {
    name: 'swarmz-rename-app-html',
    closeBundle() {
      const src = path.resolve(outDir, 'index.html');
      const dest = path.resolve(outDir, 'app.html');
      if (fs.existsSync(src)) {
        fs.renameSync(src, dest);
      }
      // Remove any stray non-app.html files so ui/dist/mcp/ holds only app.html
      for (const entry of fs.readdirSync(outDir)) {
        if (entry !== 'app.html') {
          fs.rmSync(path.join(outDir, entry), { recursive: true, force: true });
        }
      }
    },
  };
}

export default defineConfig(({ mode }) => {
  const isMcp = mode === 'mcp' || process.env.BUILD_TARGET === 'mcp';
  const devPort = process.env.SWARMZ_DEV_PORT ?? '7777';

  return {
    plugins: isMcp
      ? [
          react(),
          viteSingleFile({ removeViteModuleLoader: true }),
          renameToAppHtml('dist/mcp'),
        ]
      : [react()],
    define: {
      __SWARMZ_MCP_MODE__: JSON.stringify(isMcp),
    },
    build: isMcp
      ? {
          outDir: 'dist/mcp',
          emptyOutDir: true,
          target: 'es2022',
          assetsInlineLimit: 100_000_000,
          cssCodeSplit: false,
          rollupOptions: {
            output: {
              inlineDynamicImports: true,
            },
          },
        }
      : {
          outDir: 'dist/web',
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
