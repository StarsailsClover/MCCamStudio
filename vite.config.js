import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
/* 旧 item.html / world.html / hud.html 已停止支持：默认生产构建不再产出这三个入口。
 * 旧引擎回归脚本仍需要它们时用 `npm run build:legacy`（MCCS_LEGACY=1）单独构建，
 * 产物只作冻结夹具，不进入产品包。Vite dev 仍可直接打开旧页做一次性调试。 */
const legacy = process.env.MCCS_LEGACY === '1';
const input = { main: 'index.html', struct: 'struct.html', entity: 'entity.html', gltest: 'gltest.html', cube: 'cube.html' };
if (legacy) Object.assign(input, { world: 'world.html', item: 'item.html', hud: 'hud.html' });
export default defineConfig({
  base: './',
  plugins: [react()],
  build: {
    rollupOptions: { input },
  },
});
