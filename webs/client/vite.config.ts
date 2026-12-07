import { defineConfig, type Plugin } from 'vite';
import vue from '@vitejs/plugin-vue';

const previewPaths = new Set(['/prototype.html', '/mobile-preview.html', '/ui.html']);

const rejectPreviewPages: Plugin = {
  name: 'reject-preview-pages',
  // 预览入口返回 404，避免落入正式前端的 History 路由。
  configureServer(server) {
    server.middlewares.use((request, response, next) => {
      const pathname = new URL(request.url ?? '/', 'http://localhost').pathname;
      if (!previewPaths.has(pathname)) return next();
      response.statusCode = 404;
      response.end();
    });
  },
};

export default defineConfig({
  plugins: [vue(), rejectPreviewPages],
  build: {
    target: ['safari15', 'ios15', 'chrome90', 'edge90', 'firefox90'],
  },
  server: {
    port: 3002,
    strictPort: true,
    proxy: { '/api': { target: 'http://127.0.0.1:3003', changeOrigin: false, ws: true } },
  },
});

