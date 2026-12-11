/* 结构线的验收：不碰浏览器，纯 node
 * 1) 5 个样本：尺寸 / 非空气方块数 / 面数 / 缺失方块名单
 * 1b) 树生成器：橡木/白桦/云杉 的确定性、干叶数量、网格化
 * 2) 全部 1,511 个原版结构：调色板里有多少能映射到 public/world/blocks.json
 *
 * 用法：node scripts/struct-test.mjs [client.jar]
 */
//    GitHub@StarsailsClover
import fs from 'node:fs';
import { decodeBlocks } from '../src/assets/decode.js';
import zlib from 'node:zlib';
import { execSync } from 'node:child_process';
import { parseNBT } from '../src/world/nbt.js';
import { makePalette } from '../src/assets/blocks.js';
import { buildStructMesh } from '../src/struct/mesh.js';

const JAR = process.argv[2] || '/home/user/Doubao/chats/38459484614393602/mcworld/dl/client.jar';
const defs = decodeBlocks(JSON.parse(fs.readFileSync(new URL('../public/world/blocks.min.json', import.meta.url), 'utf8')));
const palette = makePalette(defs);

const SAMPLES = ['plains_house', 'campsite', 'desert_well', 'end_tower', 'watchtower', 'accessory'];
let fail = 0;
const ok = (cond, msg) => {
  console.log((cond ? '  ok  ' : ' FAIL ') + msg);
  if (!cond) fail++;
};

/* ── 样本 ── */
const man = JSON.parse(fs.readFileSync(new URL('../public/struct/structures.json', import.meta.url), 'utf8'));
for (const id of SAMPLES) {
  const raw = zlib.gunzipSync(fs.readFileSync(new URL(`../public/struct/${id}.nbt`, import.meta.url)));
  const d = parseNBT(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
  const [sx, sy, sz] = d.size.map(Number);
  const blocks = new Uint16Array(sx * sy * sz);
  for (const b of d.blocks || []) {
    const [x, y, z] = b.pos;
    blocks[(y * sz + z) * sx + x] = (b.state ?? 0) + 1;
  }
  const st = { size: [sx, sy, sz], palette: d.palette.map((p) => ({ name: p.id, props: p.properties || null })), blocks };
  /* 和 parseStructure 一样把空气折成 0，否则 air 会被当成「没烘出来的方块」 */
  st.palette.forEach((p, i) => {
    if (!/(^|:)(air|cave_air|void_air)$/.test(p.name)) return;
    for (let k = 0; k < blocks.length; k++) if (blocks[k] === i + 1) blocks[k] = 0;
  });
  const m = buildStructMesh(st, palette);
  const expect = man.samples.find((s) => s.id === id);
  ok(expect && sx === expect.size[0] && sy === expect.size[1] && sz === expect.size[2], `${id} 尺寸 ${sx}×${sy}×${sz}`);
  ok(m.cells > 0 && m.quads > m.cells, `${id} ${m.cells} 方块 → ${m.quads} 面`);
  ok((d.blocks || []).length === sx * sy * sz || (d.blocks || []).length > 0, `${id} NBT 条目 ${(d.blocks || []).length}`);
}

/* ── 树生成器：同种子确定性 / 干叶数量 / 能出网格 ── */
{
  const { growTree, SPECIES } = await import('../src/struct/tree.js');
  for (const name of Object.keys(SPECIES)) {
    const a = growTree({ species: name, seed: 20261211 });
    const b = growTree({ species: name, seed: 20261211 });
    const same = Buffer.compare(Buffer.from(a.blocks.buffer), Buffer.from(b.blocks.buffer)) === 0;
    const m = buildStructMesh(a, palette, { ao: true });
    ok(same, `${name}: 同种子字节级一致`);
    ok(a.meta.trunk >= 2 && a.meta.leaves >= 10, `${name}: 干 ${a.meta.trunk} / 叶 ${a.meta.leaves}`);
    ok(m.quads > 0 && m.missing.length === 0, `${name}: ${a.size.join('×')} → ${m.quads} 面`);
  }
}

/* ── 全量覆盖率 ── */
if (fs.existsSync(JAR)) {
  const dir = fs.mkdtempSync('/tmp/mccs-struct-');
  execSync(`unzip -q -o ${JAR} 'data/minecraft/structure/*' -d ${dir}`);
  const walk = (p) => fs.readdirSync(p, { withFileTypes: true })
    .flatMap((e) => (e.isDirectory() ? walk(`${p}/${e.name}`) : [`${p}/${e.name}`]));
  const filesN = walk(`${dir}/data/minecraft/structure`).filter((p) => p.endsWith('.nbt'));
  const miss = new Map();
  let used = 0, hit = 0;
  for (const p of filesN) {
    const raw = zlib.gunzipSync(fs.readFileSync(p));
    const d = parseNBT(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
    for (const e of d.palette || []) {
      const nm = String(e.id || '');
      if (!nm || /(^|:)(air|cave_air|void_air)$/.test(nm)) continue;
      used++;
      if (defs.blocks[nm]) hit++;
      else miss.set(nm, (miss.get(nm) || 0) + 1);
    }
  }
  fs.rmSync(dir, { recursive: true, force: true });
  const rate = hit / used;
  ok(filesN.length === 1511, `原版结构 ${filesN.length} 个 .nbt`);
  ok(rate >= 0.93, `调色板覆盖率 ${(rate * 100).toFixed(1)}%（${hit}/${used}）`);
  console.log('  未覆盖 top:', [...miss.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([k, v]) => `${k}×${v}`).join(' '));
} else {
  console.log('  跳过全量覆盖率（找不到 client.jar）');
}

console.log(fail ? `\n${fail} 项失败` : '\n全部通过');
process.exit(fail ? 1 : 0);
