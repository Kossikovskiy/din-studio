// Desktop-first (INFRA-0008): основной frontend-артефакт для Windows Portable.
// Alpha 8 · пакет C: отдельная сборка оболочки. Автономный редактор
// (index.html / vite.config.ts) остаётся исторической контрольной сборкой.
import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

export default defineConfig({
  base: './',
  root: '.',
  plugins: [viteSingleFile({ removeViteModuleLoader: true })],
  build: {
    outDir: 'dist-shell',
    target: 'es2022',
    assetsInlineLimit: 200_000_000,
    cssCodeSplit: false,
    chunkSizeWarningLimit: 20000,
    rollupOptions: { input: 'shell.html' },
  },
  server: { host: '127.0.0.1', port: 5174, strictPort: true },
  preview: { host: '127.0.0.1', port: 4174, strictPort: true },
});
