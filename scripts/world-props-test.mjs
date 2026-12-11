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

/* ── 楼梯 shape / half，门上下半，熔炉 lit：同一套 ofState 也要真的换面表 ── */
function stateWorld(name, props) {
  const sec = {
    Y: 0,
    pal: ['minecraft:air', name],
    props: [null, props],
    ids: new Uint16Array(4096).fill(0),
  };
  sec.ids[0] = 1;
  const chunk = { cx: 0, cz: 0, secs: new Map([[0, sec]]) };
  const world = {
    palette: makePalette(defs),
    blockNameAt(p, lx, wy, lz) { const i = p.ids[((wy & 15) * 16 + lz) * 16 + lx]; const n = p.pal[i]; return n === 'minecraft:air' ? null : n; },
    blockNameAtWorld() { return null; },
    propsAtWorld(wx, wy, wz) { return (wx === 0 && wy === 0 && wz === 0) ? props : null; },
    occludes() { return false; }, occludesAt() { return false; },
    solid() { return 0; }, lightPacked() { return 0; }, lightAt() { return 15; },
  };
  return meshChunk(chunk, world);
}
const stairMesh = (shape, half) => stateWorld('minecraft:oak_stairs', { facing: 'north', half, shape });
const straight = stairMesh('straight', 'bottom');
const inner = stairMesh('inner_left', 'bottom');
const top = stairMesh('straight', 'top');
ok(inner.quads > straight.quads, `inner_left 比 straight 多转角面（${inner.quads} > ${straight.quads}）`);
ok(JSON.stringify(top.data) !== JSON.stringify(straight.data), 'half=top 的楼梯几何与 bottom 不同');
const pal = makePalette(defs);
const lowerDoor = pal.ofState('minecraft:oak_door', { half: 'lower', hinge: 'left', open: 'false', facing: 'north' });
const upperDoor = pal.ofState('minecraft:oak_door', { half: 'upper', hinge: 'left', open: 'false', facing: 'north' });
ok(pal.mats[lowerDoor].faces[0].tex.includes('door_bottom'), '门下半使用 door_bottom 贴图');
ok(pal.mats[upperDoor].faces[0].tex.includes('door_top'), '门上半使用 door_top 贴图');
ok(lowerDoor !== upperDoor, '门上下半命中不同状态');
const furnaceOff = pal.ofState('minecraft:furnace', { facing: 'north', lit: 'false' });
const furnaceOn = pal.ofState('minecraft:furnace', { facing: 'north', lit: 'true' });
ok(furnaceOff !== furnaceOn, '熔炉 lit=true 命中独立状态');
ok(JSON.stringify(pal.mats[furnaceOff].faces) !== JSON.stringify(pal.mats[furnaceOn].faces), '熔炉 lit 状态面表/贴图不同');

/* ── 结构旋转：2×1×3 的单块，转 90° 后应落在 (sz-1-z, x) ── */
{
  const { WorldModel } = await import('../src/world/world.js');
  const st = { size: [2, 1, 3], palette: [{ name: 'minecraft:stone', props: null }], blocks: new Uint16Array(6) };
  st.blocks[(0 * 3 + 2) * 2 + 1] = 1;        // (x=1, z=2)
  const w0 = new WorldModel(new Map());
  const r0 = w0.stamp(st, 0, 0, 0, 0);
  ok(!!w0.blockNameAtWorld(1, 0, 2), 'yaw 0 keeps the block at (1,2)');
  const w1 = new WorldModel(new Map());
  const r1 = w1.stamp(st, 0, 0, 0, 1);
  ok(!!w1.blockNameAtWorld(0, 0, 1), 'yaw 90 moves it to (sz-1-z, x) = (0,1)');
  const w2 = new WorldModel(new Map());
  w2.stamp(st, 0, 0, 0, 2);
  ok(!!w2.blockNameAtWorld(0, 0, 0), 'yaw 180 maps (1,2) to (sx-1-x, sz-1-z) = (0,0)');
  const w3 = new WorldModel(new Map());
  w3.stamp(st, 0, 0, 0, 3);
  ok(!!w3.blockNameAtWorld(2, 0, 0), 'yaw 270 maps (1,2) to (2,0)');
  ok(r1.size[0] === 3 && r1.size[2] === 2, 'rotated bounding box swaps width and depth');
  ok(r0.size[0] === 2 && r0.size[2] === 3, 'unrotated bounding box is unchanged');
  /* 状态也要跟着转：朝北的楼梯转 90° 之后朝东 */
  const st2 = { size: [1, 1, 1], palette: [{ name: 'minecraft:oak_stairs', props: { facing: 'north', half: 'bottom', shape: 'straight' } }], blocks: new Uint16Array([1]) };
  const w4 = new WorldModel(new Map());
  w4.stamp(st2, 0, 0, 0, 1);
  ok(w4.propsAtWorld(0, 0, 0)?.facing === 'east', 'facing rotates north -> east');
}

/* ── 水位：level 1..7 的水面应当比源头低 ── */
function waterWorld(level) {
  const sec = {
    Y: 0,
    pal: ['minecraft:air', 'minecraft:water'],
    props: [null, level == null ? null : { level: String(level) }],
    ids: new Uint16Array(4096).fill(0),
  };
  sec.ids[(0 * 16 + 0) * 16 + 0] = 1;
  const chunk = { cx: 0, cz: 0, secs: new Map([[0, sec]]) };
  const world = {
    palette: makePalette(defs),
    blockNameAt(p, lx, wy, lz) { const i = p.ids[((wy & 15) * 16 + lz) * 16 + lx]; const n = p.pal[i]; return n === 'minecraft:air' ? null : n; },
    blockNameAtWorld(wx, wy, wz) { return (wx === 0 && wy === 0 && wz === 0) ? 'minecraft:water' : null; },
    propsAtWorld() { return sec.props[1]; },
    occludes() { return false; },
    occludesAt() { return false; },
    solid() { return 0; },
    lightPacked() { return 240; },
    lightAt() { return 15; },
  };
  return meshChunk(chunk, world);
}
const wSrc = waterWorld(null), wFlow = waterWorld(5);
const topOf = (m) => Math.max(...Array.from({ length: m.water.length / 11 }, (_, i) => m.water[i * 11 + 1]));
ok(topOf(wSrc) > 0.7 && topOf(wSrc) < 0.9, `source water top follows the decompiled corner average (${topOf(wSrc).toFixed(3)})`);
ok(topOf(wFlow) < topOf(wSrc), `level 5 water is lower (${topOf(wFlow).toFixed(3)} < ${topOf(wSrc).toFixed(3)})`);

console.log(fail ? `\n${fail} 项失败` : '\n全部通过');
process.exit(fail ? 1 : 0);
