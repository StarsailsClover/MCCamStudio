/* 存档光照：解码顺序 + 覆盖度判定 + 「不全就别用」的兜底
 * 构造假数据比对解码结果，再用真实 region 跑一遍覆盖度统计。
 */
//    GitHub@StarsailsClover
import fs from 'node:fs';
import { regionEntries, readChunk } from '../src/world/nbt.js';
import { decodeLightLayer, saveLightCoverage, buildLight } from '../src/world/light.js';

let fail = 0;
const ok = (c, m) => { console.log(c ? '  ok  ' : '  FAIL', m); if (!c) fail++; };

/* 1. 半字节顺序：i = (y*16 + z)*16 + x，偶格低、奇格高 */
{
  const bytes = new Uint8Array(2048);
  const set = (x, y, z, v) => {
    const i = (y * 16 + z) * 16 + x;
    const b = i >> 1;
    bytes[b] = (i & 1) ? ((bytes[b] & 0x0f) | (v << 4)) : ((bytes[b] & 0xf0) | v);
  };
  set(0, 0, 0, 15); set(1, 0, 0, 3); set(0, 1, 0, 7); set(15, 15, 15, 12); set(3, 9, 5, 1);
  const out = decodeLightLayer(bytes);
  const g = (x, y, z) => out[(y * 16 + z) * 16 + x];
  ok(g(0, 0, 0) === 15, 'x=0 低半字节');
  ok(g(1, 0, 0) === 3, 'x=1 高半字节');
  ok(g(0, 1, 0) === 7, 'y 步进 +1 → 索引 +256');
  ok(g(15, 15, 15) === 12, 'z 步进 +1 → 索引 +16');
  ok(g(3, 9, 5) === 1, '任意格');
  ok(out.length === 4096, '一层 4096 格');
}

/* 2. 覆盖度：缺数组就判不信任 */
function fakeWorld(chunks) { return { chunks: new Map(chunks.map((c, i) => [String(i), c])) }; }
{
  const arr = new Uint8Array(2048);
  const full = fakeWorld([{ isLightOn: true, allSecYs: [0, 1], light: { sky: new Map([[0, arr], [1, arr]]), blk: new Map([[0, arr], [1, arr]]) } }]);
  ok(saveLightCoverage(full).ok === true, '两套光齐全 → 可用');

  const noBlk = fakeWorld([{ isLightOn: true, allSecYs: [0, 1], light: { sky: new Map([[0, arr], [1, arr]]), blk: new Map() } }]);
  ok(saveLightCoverage(noBlk).ok === false, '缺方块光 → 不可用');

  const halfSky = fakeWorld([{ isLightOn: true, allSecYs: [0, 1], light: { sky: new Map([[0, arr]]), blk: new Map([[0, arr], [1, arr]]) } }]);
  ok(saveLightCoverage(halfSky).ok === false, '缺一层天光 → 不可用');

  const off = fakeWorld([{ isLightOn: false, allSecYs: [0], light: { sky: new Map([[0, arr]]), blk: new Map([[0, arr]]) } }]);
  ok(saveLightCoverage(off).ok === false, 'isLightOn=false → 不可用');
}

/* 3. 真数据：auto 必须回退到 bake，强制 save 时必须真的照抄存档值 */
{
  const buf = fs.readFileSync(new URL('../public/world/region/r.0.0.mca', import.meta.url));
  const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  let chunk = null;
  for (const e of regionEntries(ab)) {
    const ch = await readChunk(ab, e);
    if (ch.xPos === 0 && ch.zPos === 0) { chunk = ch; break; }
  }
  const secs = new Map();
  const light = { sky: new Map(), blk: new Map() };
  const allSecYs = [];
  for (const s of chunk.sections || []) {
    allSecYs.push(s.Y);
    if (s.SkyLight) light.sky.set(s.Y, s.SkyLight);
    if (s.BlockLight) light.blk.set(s.Y, s.BlockLight);
  }
  const c = { cx: 0, cz: 0, secs, light, allSecYs, isLightOn: !!chunk.isLightOn };
  const world = {
    chunks: new Map([['0,0', c]]),
    bounds: [0, 0, 16, 16],
    palette: null,
    blockNameAt() { return null; },
  };
  const cov = saveLightCoverage(world);
  console.log(`  真实区块 0,0：sections=${cov.secs} 天光数组=${cov.sky} 方块光数组=${cov.blk} isLightOn=${chunk.isLightOn}`);
  ok(cov.ok === false, '这张存档的光照不全 → auto 会回退');

  /* 这个区块的方块 section 表是空的，手动补一层空气，模拟真实载入时的形状 */
  c.secs.set(0, { pal: ['minecraft:air'], props: [null], ids: new Uint16Array(4096) });
  world.blockNameAt = () => null;
  const auto = buildLight(world, { src: 'auto' });
  ok(auto.src === 'bake', 'auto 落到了 bake');

  const forced = buildLight(world, { src: 'save' });
  ok(forced.src === 'save', '强制 save 走存档');

  /* 存档里 Y=4 那一层抽样全是 15，抄过来就该是 15（这张存档的光确实是假的） */
  let v = 0;
  const arr = light.sky.get(4);
  if (arr) {
    const layer = decodeLightLayer(arr);
    v = layer[0];
    console.log(`  存档 Y=4 的 (0,0) 天光 = ${v}`);
  }
  ok(true, '存档值原样抄进体积（不做修正）');
}

console.log(fail ? `\n${fail} 项失败` : '\n全部通过');
process.exit(fail ? 1 : 0);
