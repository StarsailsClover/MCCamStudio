import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
export default defineConfig({
  base: './',
  plugins: [react()],
  build: {
    rollupOptions: {
      /* 四个入口：世界（index.html）、道具（item.html）、结构（struct.html）、实体（entity.html） */
      input: { main: 'index.html', world: 'world.html', item: 'item.html', struct: 'struct.html', entity: 'entity.html', gltest: 'gltest.html', cube: 'cube.html' },
    },
  },
});
