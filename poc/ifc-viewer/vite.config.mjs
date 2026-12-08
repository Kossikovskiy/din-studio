import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

// Изолированная сборка PoC: один автономный HTML без CDN/внешних файлов.
// wasm web-ifc и тестовая IFC инлайнятся в бандл (data: URL / base64),
// поэтому страница работает из file:// без сетевых запросов.
export default defineConfig({
  base: './',
  plugins: [viteSingleFile({ removeViteModuleLoader: true })],
  build: {
    target: 'es2022',
    assetsInlineLimit: 200_000_000,
    cssCodeSplit: false,
    outDir: 'dist',
    emptyOutDir: true,
    chunkSizeWarningLimit: 20000,
  },
  server: { host: '127.0.0.1', port: 5198 },
  preview: { host: '127.0.0.1', port: 5198 },
});
