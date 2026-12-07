import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';
export default defineConfig({ appType:'spa', plugins: [vue()], server: { port: 3001, strictPort: true, proxy: { '/api': { target: 'http://127.0.0.1:3003', changeOrigin: true } } } });
