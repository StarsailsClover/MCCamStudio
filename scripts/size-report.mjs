/* blocks.json 体积解剖：现状 vs 紧凑编码能省多少（只算，不改文件） */
//    GitHub@StarsailsClover
import fs from 'node:fs';
import { decodeBlocks } from '../src/assets/decode.js';
const raw = fs.readFileSync(new URL('../public/world/blocks.min.json', import.meta.url), 'utf8');
const j = decodeBlocks(JSON.parse(raw));
const blocks = j.blocks;

const texPool = [];
const texIdx = new Map();
const pool = (t) => { if (!texIdx.has(t)) { texIdx.set(t, texPool.length); texPool.push(t); } return texIdx.get(t); };

/* 紧凑版：面 = [dir数, 12个坐标, 4个uv, tex序号]，dir 用 0..5 */
const DIRS = ['up', 'down', 'west', 'north', 'east', 'south'];
const compact = {};
for (const [name, b] of Object.entries(blocks)) {
  const faces = (b.faces || []).map((f) => [DIRS.indexOf(f.dir), ...f.corners.flat(), ...f.uv, pool(f.tex)]);
  const c = { f: faces };
  if (b.shapes) c.s = b.shapes;
  if (b.parts) c.p = b.parts;
  if (b.synth) c.y = 1;
  if (b.cross) c.x = 1;
  if (b.t) c.a = 1;
  compact[name.replace(/^minecraft:/, '')] = c;
}
const out = JSON.stringify({ v: 2, dirs: DIRS, tex: texPool, blocks: compact });
const kb = (s) => (Buffer.byteLength(s) / 1024).toFixed(0) + 'KB';
console.log('原始      ', kb(raw), '方块', Object.keys(blocks).length);
console.log('紧凑      ', kb(out), '贴图池', texPool.length);
console.log('预计省下  ', (100 - (Buffer.byteLength(out) / Buffer.byteLength(raw)) * 100).toFixed(0) + '%');
