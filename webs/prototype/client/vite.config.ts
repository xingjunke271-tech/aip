import { fileURLToPath } from 'node:url';
import vue from '@vitejs/plugin-vue';
import { defineConfig } from 'vite';

const projectDir = fileURLToPath(new URL('./', import.meta.url));
const clientDir = fileURLToPath(new URL('../../client/', import.meta.url));
const assetsDir = fileURLToPath(new URL('../assets/', import.meta.url));
const contractsDir = fileURLToPath(new URL('../../../packages/contracts/', import.meta.url));

export default defineConfig({
  plugins: [vue()],
  appType: 'mpa',
  publicDir: assetsDir,
  resolve: {
    alias: { '@client': fileURLToPath(new URL('../../client/src', import.meta.url)) },
    dedupe: ['vue', 'vue-router'],
  },
  build: {
    target: ['safari15', 'ios15', 'chrome90', 'edge90', 'firefox90'],
    rollupOptions: { input: ['prototype.html', 'ui.html', 'mobile-preview.html'] },
  },
  server: {
    port: 5174,
    strictPort: true,
    fs: { allow: [projectDir, clientDir, assetsDir, contractsDir] },
  },
});
