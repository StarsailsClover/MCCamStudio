import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
export default defineConfig({
  base: './',
  plugins: [react()],
  build: {
    rollupOptions: {
      /* 三个入口：世界（index.html）、道具（item.html）、结构（struct.html） */
      input: { main: 'index.html', item: 'item.html', struct: 'struct.html' },
    },
  },
});
