/* 世界侧状态取面：同一格橡木楼梯，facing 不同应当画出不同的面
 * 构造一个只含楼梯的假 section，跑 meshChunk，比较两种朝向的顶点。
 */
//    GitHub@StarsailsClover
import fs from 'node:fs';
import { decodeBlocks } from '../src/assets/decode.js';
import { makePalette } from '../src/assets/blocks.js';

/* mesher 在模块顶层读 location（URL 参数开关），node 里先补一个 */
globalThis.location = { search: '', href: 'http://local/' };
const { meshChunk } = await import('../src/world/mesher.js');

const defs = decodeBlocks(JSON.parse(fs.readFileSync(new URL('../public/world/blocks.min.json', import.meta.url), 'utf8')));

let fail = 0;
const ok = (c, m) => { console.log(c ? '  ok  ' : '  FAIL', m); if (!c) fail++; };

function worldWith(facing) {
  const sec = {
    Y: 0,
    pal: ['minecraft:air', 'minecraft:oak_stairs'],
    props: [null, { facing, half: 'bottom', shape: 'straight' }],
    ids: new Uint16Array(4096).fill(0),
  };
  sec.ids[0] = 1;                       // (0,0,0)
  const chunk = { cx: 0, cz: 0, secs: new Map([[0, sec]]) };
  const world = {
    palette: makePalette(defs),
    blockNameAt(p, lx, wy, lz) { const i = p.ids[((wy & 15) * 16 + lz) * 16 + lx]; const n = p.pal[i]; return n === 'minecraft:air' ? null : n; },
    blockNameAtWorld() { return null; },
    propsAtWorld(wx, wy, wz) { return (wx === 0 && wy === 0 && wz === 0) ? sec.props[1] : null; },
    occludes() { return false; },
    solid() { return 0; },
    lightPacked() { return 0; },
    lightAt() { return 15; },
  };
  return { chunk, world };
}

const east = worldWith('east');
meshChunk(east.chunk, east.world);
const north = worldWith('north');
meshChunk(north.chunk, north.world);
const e = east.world.palette, n = north.world.palette;
const ei = e.ofState('minecraft:oak_stairs', { facing: 'east', half: 'bottom', shape: 'straight' });
const ni = n.ofState('minecraft:oak_stairs', { facing: 'north', half: 'bottom', shape: 'straight' });
ok(ei >= 0 && ni >= 0, '两种朝向都能取到材质');
ok(JSON.stringify(e.mats[ei].faces) !== JSON.stringify(n.mats[ni].faces), 'east 与 north 的面表不同');
/* 烘焙基准就是 facing=east，所以 east 状态应当等于默认面表；north 才该不同 */
ok(JSON.stringify(n.mats[ni].faces) !== JSON.stringify(n.mats[n.of('minecraft:oak_stairs')].faces), 'north 状态与默认面表不同');
ok(e.mats[ei].occ === false, '楼梯不当作整块（不会被邻面剔除当成遮挡）');
ok(e.ofState('minecraft:oak_stairs', { facing: 'east', half: 'bottom', shape: 'straight' }) === ei, '同一状态命中缓存');

/* ── 双半砖应当挡住邻面，单半砖不该 ── */
function slabWorld(type) {
  const sec = {
    Y: 0,
    pal: ['minecraft:air', 'minecraft:stone', 'minecraft:oak_slab'],
    props: [null, null, { type }],
    ids: new Uint16Array(4096).fill(0),
  };
  sec.ids[(0 * 16 + 0) * 16 + 0] = 1;   // 石头 (0,0,0)
  sec.ids[(0 * 16 + 0) * 16 + 1] = 2;   // 半砖 (1,0,0)
  const chunk = { cx: 0, cz: 0, secs: new Map([[0, sec]]) };
  const world = {
    palette: makePalette(defs),
    blockNameAt(p, lx, wy, lz) { const i = p.ids[((wy & 15) * 16 + lz) * 16 + lx]; const n = p.pal[i]; return n === 'minecraft:air' ? null : n; },
    blockNameAtWorld(wx, wy, wz) { return (wy === 0 && wz === 0 && (wx === 0 || wx === 1)) ? (wx === 0 ? 'minecraft:stone' : 'minecraft:oak_slab') : null; },
    propsAtWorld(wx, wy, wz) { return (wx === 1 && wy === 0 && wz === 0) ? sec.props[2] : null; },
    occludes(nm) { return nm === 'minecraft:stone'; },
    occludesAt(wx, wy, wz) {
      const nm = this.blockNameAtWorld(wx, wy, wz);
      if (!nm) return false;
      if (/slab$/.test(nm)) return !!this.propsAtWorld(wx, wy, wz)?.type && this.propsAtWorld(wx, wy, wz).type === 'double';
      return this.occludes(nm);
    },
    solid() { return 0; },
    lightPacked() { return 0; },
    lightAt() { return 15; },
  };
  return { chunk, world, m: meshChunk(chunk, world) };
}
const dbl = slabWorld('double'), sgl = slabWorld('bottom');
ok(dbl.m.quads < sgl.m.quads, `double slab culls the neighbour face (${dbl.m.quads} < ${sgl.m.quads})`);

console.log(fail ? `\n${fail} 项失败` : '\n全部通过');
process.exit(fail ? 1 : 0);
