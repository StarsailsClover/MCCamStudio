import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
export default defineConfig({
  base: './',
  plugins: [react()],
  build: {
    rollupOptions: {
      /* 两个入口：世界（index.html）与道具（item.html） */
      input: { main: 'index.html', item: 'item.html' },
    },
  },
});
