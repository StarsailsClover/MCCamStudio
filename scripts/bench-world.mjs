/* World 渲染可行性基准：section mesher 吞吐 + zlib 解析吞吐
 * 跑法：node scripts/bench-world.mjs */
const N = 16, S = N * N * N, idx = (x, y, z) => (y * N + z) * N + x;

function heightSection(baseY, seed) {
  const a = new Uint16Array(S);
  let s = seed >>> 0;
  const h = [];
  for (let i = 0; i < N * N; i++) { s = (s * 1664525 + 1013904223) >>> 0; h.push(6 + ((s >>> 16) % 5)); }
  for (let z = 0; z < N; z++) for (let x = 0; x < N; x++) {
    const top = h[z * N + x];
    for (let y = 0; y <= Math.min(15, top); y++) a[idx(x, y, z)] = y === Math.min(15, top) ? 1 : 2;
  }
  return a;
}

function meshTyped(sec) {
  const cap = 16 * 16 * 16 * 6 * 6;
  const pos = new Int16Array(cap * 3), uv = new Uint16Array(cap * 2), nor = new Int8Array(cap * 3);
  let n = 0;
  const P = (x, y, z) => { pos[n * 3] = x; pos[n * 3 + 1] = y; pos[n * 3 + 2] = z; n++; };
  for (let y = 0; y < 16; y++) for (let z = 0; z < 16; z++) for (let x = 0; x < 16; x++) {
    if (!sec[idx(x, y, z)]) continue;
    const nb = [x > 0 ? sec[idx(x - 1, y, z)] : 0, x < 15 ? sec[idx(x + 1, y, z)] : 0,
      y > 0 ? sec[idx(x, y - 1, z)] : 0, y < 15 ? sec[idx(x, y + 1, z)] : 0,
      z > 0 ? sec[idx(x, y, z - 1)] : 0, z < 15 ? sec[idx(x, y, z + 1)] : 0];
    for (let f = 0; f < 6; f++) { if (nb[f]) continue; P(x, y, z); P(x, y, z); P(x, y, z); P(x, y, z); P(x, y, z); P(x, y, z); }
  }
  return n;
}

const secs = Array.from({ length: 24 }, (_, i) => heightSection(i, i + 7));
for (let w = 0; w < 3; w++) for (const s of secs) meshTyped(s);
let t0 = performance.now(), tot = 0, runs = 40;
for (let r = 0; r < runs; r++) for (const s of secs) tot += meshTyped(s);
const ms = performance.now() - t0;
const perSec = tot / (runs * secs.length);
console.log(`mesher  ${(ms / (runs * secs.length)).toFixed(2)} ms/section · ${perSec.toFixed(0)} verts/section · ${(perSec * 13 / 1024).toFixed(1)} KB/section (13B/vert)`);
for (const r of [8, 12, 16]) {
  const chunks = (2 * r + 1) ** 2, live = chunks * 8;
  console.log(`  render=${r}  → ${chunks} chunks / ~${live} sections · ${(live * (ms / (runs * secs.length)) / 1000).toFixed(2)} s 单线程 · ${(live * perSec * 13 / 1048576).toFixed(1)} MB 顶点`);
}

import zlib from 'node:zlib';
const raw = Buffer.alloc(64 * 1024, 7), z = zlib.deflateSync(raw);
t0 = performance.now();
for (let i = 0; i < 200; i++) {
  const ds = new DecompressionStream('deflate');
  const w = ds.writable.getWriter(); w.write(z); w.close();
  const rd = ds.readable.getReader();
  for (;;) { const { done } = await rd.read(); if (done) break; }
}
console.log(`inflate ${((performance.now() - t0) / 200).toFixed(2)} ms / 64KB compressed block (DecompressionStream)`);
