// Desktop-first (INFRA-0008): историческая контрольная сборка редактора.
// Не является пользовательским продуктом и не публикуется отдельно.
import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

export default defineConfig({
  base: './',
  plugins: [viteSingleFile({ removeViteModuleLoader: true })],
  build: {
    target: 'es2022',
    // WASM web-ifc и тестовая IFC инлайнятся в бандл (data: URL / base64),
    // поэтому сборка остаётся автономной и работает без сети и CDN.
    assetsInlineLimit: 200_000_000,
    cssCodeSplit: false,
    chunkSizeWarningLimit: 20000,
  },
  server: { host: '127.0.0.1' },
});
