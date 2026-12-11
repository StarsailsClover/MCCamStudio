#!/usr/bin/env node
/* 云的回归：常量、滚动、格子剔除、网格顶点。
 * 每一条的期望值都来自 26.4 反编译（CloudRenderer / clouds.vsh），不是猜的：
 *   CELL_SIZE_IN_BLOCKS = 12、SLAB = 4、TICKS_PER_CELL = 400、每 tick 0.03 格、z 偏 3.96
 *   faceColors = [0.7, 1.0, 0.8, 0.8, 0.9, 0.9]（DOWN, UP, N, S, W, E）
 *
 *   跑法：node scripts/cloud-test.mjs
 */
import {
  CELL, SLAB, TICKS_PER_CELL, BLOCKS_PER_TICK, Z_OFFSET, FACE_SHADE,
  decodeCloudCells, cloudScroll, cloudOrigin, cameraCloudPos, buildCloudMesh,
} from '../src/world/clouds.js';

let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => {
  if (cond) { pass++; console.log(`  ok   ${name}`); } else { fail++; console.log(`  FAIL ${name} ${extra}`); }
};
const eq = (name, a, b) => ok(name, JSON.stringify(a) === JSON.stringify(b), `got ${JSON.stringify(a)} want ${JSON.stringify(b)}`);
const near = (name, a, b, eps = 1e-9) => ok(name, Math.abs(a - b) <= eps, `got ${a} want ${b}`);

console.log('\n常量（CloudRenderer）');
eq('CELL_SIZE_IN_BLOCKS = 12', CELL, 12);
eq('云块厚度 = 4', SLAB, 4);
eq('TICKS_PER_CELL = 400', TICKS_PER_CELL, 400);
near('每 tick 0.03 格', BLOCKS_PER_TICK, 0.03);
near('z 方向固定 +3.96', Z_OFFSET, 3.96);
eq('面朝向明暗 DOWN/UP/N/S/W/E', FACE_SHADE, [0.7, 1.0, 0.8, 0.8, 0.9, 0.9]);

console.log('\n位图解码');
{
  /* 1bit/格：位序 (i & 7) 从低位起；造 258 格，只需前 33 字节 */
  const w = 6, h = 5;
  const src = new Uint8Array(w * h);
  for (const i of [0, 1, 7, 8, 17, 28]) src[i] = 1;
  const raw = new Uint8Array(Math.ceil((w * h) / 8));
  src.forEach((v, i) => { if (v) raw[i >> 3] |= 1 << (i & 7); });
  const bits = Buffer.from(raw).toString('base64');
  const d = decodeCloudCells({ w, h, bits });
  eq('cells 位序与 bake 一致', [...d.cells], [...src]);
  eq('filled 计数', d.filled, 6);
}

console.log('\n滚动（CloudRenderer.prepare）');
{
  const s = cloudScroll({ gameTime: 0, partial: 0, width: 256, height: 256, camX: 0, camZ: 0 });
  eq('原点处 cell = (0,0)', [s.cellX, s.cellZ], [0, 0]);
  near('z 在格内偏 3.96', s.zInCell, 3.96, 1e-6);
  near('x 在格内为 0', s.xInCell, 0, 1e-9);
  /* 一格 = 400 tick，走完一格正好 12 格方块 */
  const s1 = cloudScroll({ gameTime: 400, partial: 0, width: 256, height: 256, camX: 0, camZ: 0 });
  near('400 tick 后 x 落到下一格起点', s1.cellX, 1);
  near('400 tick 后 xInCell = 0', s1.xInCell, 0, 1e-6);
  /* 整张贴图 = 宽 × 400 tick，绕回原点 */
  const s2 = cloudScroll({ gameTime: 256 * 400, partial: 0, width: 256, height: 256, camX: 0, camZ: 0 });
  eq('整周期绕回 (0,0)', [s2.cellX, s2.cellZ], [0, 0]);
  /* 相机移动：云相对相机固定，格子随相机取模 —— 相机走 3072 格（整张贴图）应回到同一格 */
  const s3 = cloudScroll({ gameTime: 0, partial: 0, width: 256, height: 256, camX: 3072, camZ: 3072 });
  eq('相机走一整个贴图周期后仍是 (0,0)', [s3.cellX, s3.cellZ], [0, 0]);
  /* partialTicks 也在 offset 里（不是只算整 tick） */
  const s4 = cloudScroll({ gameTime: 0, partial: 200, width: 256, height: 256, camX: 0, camZ: 0 });
  near('partialTicks 进入偏移', s4.xInCell, 200 * 0.03, 1e-6);
}

console.log('\n网格原点');
{
  const s = cloudScroll({ gameTime: 0, partial: 0, width: 256, height: 256, camX: 0, camZ: 0 });
  const o = cloudOrigin(s, 192.33);
  near('x = cellX*12 - xInCell', o[0], 0);
  near('y = cloud_height', o[1], 192.33);
  near('z = cellZ*12 - zInCell = -3.96', o[2], -3.96, 1e-6);
  /* 半格：cellX=0、xInCell=6 → 原点 -6，格子 0 的中心正好在相机脚下 */
  const s2 = cloudScroll({ gameTime: 200, partial: 0, width: 256, height: 256, camX: 0, camZ: 0 });
  near('半格时原点 x = -6', cloudOrigin(s2, 0)[0], -6, 1e-6);
}

console.log('\n相对相机位置');
{
  /* prepare 的分支：relativeTopY < 0 → 相机在云上；relativeBottomY > 0 → 相机在云下 */
  eq('相机在云层下方', cameraCloudPos(192.33, 64), 'below');
  eq('相机在云层上方', cameraCloudPos(192.33, 200), 'above');
  eq('相机在云层里', cameraCloudPos(192.33, 194), 'inside');
  eq('贴底面算 inside', cameraCloudPos(192.33, 192.33), 'inside');
  eq('贴顶面算 inside', cameraCloudPos(192.33, 196.33), 'inside');
}

console.log('\n格子剔除（buildExtrudedCell）');
{
  const w = 8, h = 8;
  const blank = () => ({ w, h, cells: new Uint8Array(w * h) });
  const set = (cl, cx, cz) => { cl.cells[((cz % h) + h) % h * w + ((cx % w) + w) % w] = 1; };

  /* 相机那一圈（|x|<=1 && |z|<=1）无条件补六面内壁；孤格在 (0,0) 时
   * 剔除剩下的底面/顶面 + 内壁 6 面 = 7 面（buildExtrudedCell） */
  const one = blank(); set(one, 4, 4);
  const m1 = buildCloudMesh({ clouds: one, cellX: 4, cellZ: 4, radiusChunks: 1, bottomY: 192.33, camY: 64 });
  ok('相机圈内孤格 = 剔除面 1 + 内壁 6', m1.quads === 7, `quads=${m1.quads}`);
  ok('顶点数 = quad × 24 float', m1.verts.length === 7 * 24);
  const mAbove = buildCloudMesh({ clouds: one, cellX: 4, cellZ: 4, radiusChunks: 1, bottomY: 192.33, camY: 200 });
  eq('相机在云上/下只差 UP 与 DOWN', mAbove.quads, m1.quads);

  /* 挪到圈外（relX=2）：没有内壁，只剩「朝相机那一面 + 空邻居侧面」 */
  /* 视距给到 4 区块（半径 6 格），才够把 (2,2) 那个格子圈进来 */
  const mOut = buildCloudMesh({ clouds: one, cellX: 2, cellZ: 2, radiusChunks: 4, bottomY: 192.33, camY: 64 });
  /* 相机在云下：DOWN + WEST(emptyW && relX>0) + NORTH(emptyN && relZ>0) = 3；
   * SOUTH 被 relZ<0 挡住 —— 这正是 buildExtrudedCell 里那四条朝向判断 */
  eq('圈外孤格剩 3 面（DOWN/WEST/NORTH）', mOut.quads, 3);
  const mOutUp = buildCloudMesh({ clouds: one, cellX: 2, cellZ: 2, radiusChunks: 4, bottomY: 192.33, camY: 200 });
  eq('圈外在云上仍是 3 面（UP 换 DOWN）', mOutUp.quads, 3);

  /* 3×3 全填：中心格没有空邻居 → 只剩 UP/DOWN（+ 内壁），侧面全部剔除 */
  const full = blank();
  for (let x = 3; x <= 5; x++) for (let z = 3; z <= 5; z++) set(full, x, z);
  const mf = buildCloudMesh({ clouds: full, cellX: 4, cellZ: 4, radiusChunks: 1, bottomY: 192.33, camY: 64 });
  /* 9 格 × (1 剔除面 + 内壁 6) = 63，相邻两格的内壁不重叠：每格恒 7 面 */
  ok('3×3 全填时每格 7 面（剔除 1 + 内壁 6）', mf.quads === 9 * 7, `quads=${mf.quads}`);

  /* FAST（buildFlatCell）：只有 DOWN，且用 UP 的明暗 */
  const mFast = buildCloudMesh({ clouds: full, cellX: 4, cellZ: 4, radiusChunks: 1, bottomY: 192.33, camY: 64, fancy: false });
  ok('flat 每格 1 面', mFast.quads === 9, `quads=${mFast.quads}`);
  eq('flat 用顶面明暗', [...new Set(Array.from({ length: 24 }, (_, i) => mFast.verts[i * 4 + 3]))], [1]);
}

console.log('\n顶点几何');
{
  const w = 4, h = 4;
  const cells = new Uint8Array(w * h); cells[0] = 1; // (0,0)
  const m = buildCloudMesh({ clouds: { w, h, cells }, cellX: 0, cellZ: 0, radiusChunks: 1, bottomY: 100, camY: 0 });
  const shadeOk = new Set([0.7, 0.8, 0.9, 1]);
  let shapes = true, range = true;
  for (let i = 0; i < m.verts.length; i += 4) {
    if (!shadeOk.has(Math.round(m.verts[i + 3] * 10) / 10)) shapes = false;
    const x = m.verts[i], z = m.verts[i + 2];
    if (x < 0 || x > CELL || z < 0 || z > CELL) range = false;
    const y = m.verts[i + 1];
    if (y !== 0 && y !== SLAB) range = false;
  }
  ok('明暗只取四个原版值', shapes);
  ok('顶点落在 12×4×12 的格子里', range);
  ok('y 只有底面 0 与顶面 4', range);
  /* 相机在云下方：只看得到顶面，顶点 y 全是 4（内壁在 |x|<=1 时也会带底面顶点，故只检查非内壁情形） */
  const m2 = buildCloudMesh({ clouds: { w, h, cells }, cellX: 2, cellZ: 2, radiusChunks: 1, bottomY: 100, camY: 0 });
  let top = true;
  for (let i = 0; i < m2.verts.length; i += 4) if (Math.abs(m2.verts[i + 1] - SLAB) > 1e-6) top = false;
  ok('远处孤格从下方看只有顶面顶点', top);
}

console.log('\n真实贴图规模');
{
  /* public/world/clouds.min.json 的实际形状：256×256、18103 格非空 */
  const fs = await import('node:fs');
  const p = 'public/world/clouds.min.json';
  if (fs.existsSync(p)) {
    const json = JSON.parse(fs.readFileSync(p, 'utf8'));
    eq('贴图 256×256', [json.w, json.h], [256, 256]);
    const d = decodeCloudCells(json);
    eq('非空格数与 bake 一致', d.filled, json.filled);
    ok('填充率约 27.6%', Math.abs(d.filled / (256 * 256) - 0.276) < 0.01, `${(d.filled / 65536 * 100).toFixed(2)}%`);
    /* 半径 32 区块 = 43 格：环展开的实际面数应远小于「满格六面」 */
    const t0 = performance.now();
    const m = buildCloudMesh({ clouds: d, cellX: 0, cellZ: 0, radiusChunks: 32, bottomY: 192.33, camY: 70 });
    const ms = performance.now() - t0;
    ok('半径 32 区块能建出网格', m.quads > 1000, `quads=${m.quads}`);
    ok('建一次网格 < 40ms', ms < 40, `${ms.toFixed(1)}ms`);
    console.log(`       quads=${m.quads}  verts=${m.verts.length / 4}  radii=${m.radiusCells}  ${ms.toFixed(1)}ms`);
  } else {
    console.log('  skip 没有 public/world/clouds.min.json（先跑 scripts/bake-clouds.mjs）');
  }
}

console.log(`\n${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
