import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// KuraDocs 的前端是纯本地 SPA。使用相对 base，确保打包后通过 file:// 加载。
export default defineConfig({
  base: './',
  plugins: [react()],
  server: {
    port: 5273,
    strictPort: true,
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    sourcemap: false,
    chunkSizeWarningLimit: 1600,
  },
});
