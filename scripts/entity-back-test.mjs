/* 披风 / 鞘翅资产测试：几何、挂点、父骨骼跟随、贴图路径。
 *   node scripts/entity-back-test.mjs
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { backRig, backTexture, BACK_ITEMS, CAPE_STYLES, isPlayer } from '../src/entity/back.js';

let pass = 0;
const ok = (cond, msg) => { assert.ok(cond, msg); pass++; };

ok(isPlayer('player') && isPlayer('player_slim') && !isPlayer('zombie'), '只给玩家挂背部装备');
ok(BACK_ITEMS.length === 2, '背部装备两类：披风/鞘翅');
ok(CAPE_STYLES.length >= 3, '至少 3 个官方披风样式');

const SHA = {
  'elytra.png': '6adbbc0f7d39cd233083f672a6624141d3de47885efdd1f387d50e92c75eeb2d',
  'cape_migrator.png': '79de21a3b21673eafa75039fe0ed74e85382edc1f808843cbfe276744c7588b9',
  'cape_vanilla.png': '8c9ddae3982bd2fd0e3ecc21e354bb058da396d5bac6a6827683ad811badee7c',
  'cape_mojang.png': '193c6044c7a977a43abc50731fd24e6046dfca0567ba47b1eb486df91061b434',
  'cape_birthday.png': '645e7528296f8064297116b4d77157c79a95a566e785d87d0c61d2c3e2fc81c2',
};
for (const s of CAPE_STYLES) {
  ok(existsSync(`public${s.src}`), `披风贴图存在 ${s.src}`);
  const b = readFileSync(`public${s.src}`);
  ok(b.length > 100 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47, `${s.src} 是 PNG`);
  ok(createHash('sha256').update(b).digest('hex') === SHA[s.src.split('/').pop()], `${s.src} 官方资源 SHA`);
}
ok(createHash('sha256').update(readFileSync('public/entity/elytra.png')).digest('hex') === SHA['elytra.png'], '鞘翅是 26.4 jar 原始字节');

const cape = backRig('cape', { time: 0 });
ok(cape && cape.faces.length === 6, '披风 1 盒 6 面');
ok(cape.tw === 64 && cape.th === 32, '披风 64×32 贴图');
const cz = cape.faces.flatMap((f) => f.corners.map((c) => c[2]));
ok(Math.min(...cz) > 1.9, '披风整体在身体背面（z >= 2）');

const elytra = backRig('elytra', {});
ok(elytra && elytra.faces.length === 12, '鞘翅 2 盒 12 面');
ok(new Set(elytra.faces.map((f) => f.part)).size === 2, '左右两翼是独立部件');
ok(elytra.faces.every((f) => f.uv.every((n) => n >= 0 && n <= 64)), '鞘翅 UV 在 64×32 内');
const tx = elytra.faces.flatMap((f) => f.corners.map((c) => c[0]));
ok(Math.min(...tx) < -5 && Math.max(...tx) > 5, '两翼向左右展开');
ok(backTexture('elytra') === '/entity/elytra.png', '鞘翅贴图路径');
ok(backTexture('cape', 'migrator').endsWith('cape_migrator.png'), '披风样式映射');

/* body 绕原点摆时，披风挂在 z=2 的 body 子节点，x 必须被带走；不是固定世界坐标 */
const still = backRig('cape', { time: 0, bodyPose: [0, 0, 0] });
const lean = backRig('cape', { time: 0, bodyPose: [0, 0, 12] });
const sx = still.faces.flatMap((f) => f.corners.map((c) => c[0]));
const lx = lean.faces.flatMap((f) => f.corners.map((c) => c[0]));
ok(Math.max(...lx) > Math.max(...sx) + 0.1 || Math.min(...lx) < Math.min(...sx) - 0.1, '披风跟随 body 父骨骼');
ok(backRig('elytra', { open: true }).faces.length === 12, '鞘翅展开姿态仍是 12 面');

console.log(`entity back: ${pass} pass · cape 6 / elytra 12 · parent body ok`);
