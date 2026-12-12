/* HUD 组合 / 定义 / 资源包纯 node 验收：不依赖浏览器。 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { buildHudCompose, buildHudDefinition, HUD_COMPOSE_SCHEMA } from '../src/hud/compose.js';
import { buildHudPack } from '../src/hud/pack.js';
import { inventoryLayout, containerLayout, containerSize } from '../src/hud/layout.js';

const hotbar = Array.from({ length: 9 }, (_, i) => (i === 0 ? { id: 'minecraft:stone', count: 64 } : null));
const inv = inventoryLayout(176, 166);
const compose = buildHudCompose({ asset: { id: 'minecraft:hud/hotbar', path: 'hud/gui/sprites/hud/hotbar.png', source: 'assets/minecraft/textures/gui/sprites/hud/hotbar.png', size: [182, 22] }, layout: inv, health: 14, food: 16, xp: 0.45, selectedSlot: 2, hotbar });
assert.equal(compose.schema, HUD_COMPOSE_SCHEMA);
assert.equal(compose.status.hearts.length, 10);
assert.equal(compose.status.hearts.filter((x) => x === 'full').length, 7);
assert.equal(compose.status.hunger.filter((x) => x === 'full').length, 8);
assert.equal(compose.hotbar.selectedSlot, 2);
assert.equal(compose.hotbar.slots[0].count, 64);
assert.equal(compose.layout.slotCount, 46);
assert.equal(compose.layout.slots[0].id, 'result');

const chest = containerLayout('chest_3', 176, 168);
assert.equal(chest.all.length, 63);
assert.equal(containerSize('chest_3').h, 168);

const def = buildHudDefinition({
  asset: { id: 'minecraft:advancements/box_obtained', path: 'hud/gui/sprites/advancements/box_obtained.png', source: 'assets/minecraft/textures/gui/sprites/advancements/box_obtained.png', size: [200, 26], cat: 'widget' },
  layout: null,
  nine: { border: 10 },
  nineWidth: 280,
  nineHeight: 76,
});
assert.equal(def.schema, 'mccs:hud-definition@1');
assert.equal(def.nineSlice.border, 10);
assert.equal(def.nineSlice.previewWidth, 280);

/* 假 fetch 返回 PNG 签名；不碰真实网络，也能验路径和 mcmeta。 */
const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const assets = [
  {
    id: 'minecraft:hud/hotbar', path: 'hud/gui/sprites/hud/hotbar.png',
    source: 'assets/minecraft/textures/gui/sprites/hud/hotbar.png', meta: null,
  },
  {
    id: 'minecraft:advancements/box_obtained', path: 'hud/gui/sprites/advancements/box_obtained.png',
    source: 'assets/minecraft/textures/gui/sprites/advancements/box_obtained.png',
    meta: { gui: { scaling: { type: 'nine_slice', width: 200, height: 26, border: 10 } }, animationInfo: null },
  },
];
const out = await buildHudPack(assets, {
  name: 'hud-test',
  fetchImpl: async () => ({ ok: true, arrayBuffer: async () => png.buffer.slice(0) }),
});
assert.equal(out.count, 2);
assert.ok(out.bytes > 200);
fs.mkdirSync('out', { recursive: true });
fs.writeFileSync('out/hud-pack-test.zip', out.zip);
const names = [];
for (let p = 0; p + 4 <= out.zip.length;) {
  const sig = Buffer.from(out.zip.subarray(p, p + 4)).readUInt32LE(0);
  if (sig !== 0x04034b50) break;
  const n = Buffer.from(out.zip.subarray(p + 26, p + 28)).readUInt16LE(0);
  const size = Buffer.from(out.zip.subarray(p + 18, p + 22)).readUInt32LE(0);
  names.push(Buffer.from(out.zip.subarray(p + 30, p + 30 + n)).toString('utf8'));
  p += 30 + n + size;
}
assert.ok(names.includes('pack.mcmeta'));
assert.ok(names.includes('assets/minecraft/textures/gui/sprites/hud/hotbar.png'));
assert.ok(names.includes('assets/minecraft/textures/gui/sprites/advancements/box_obtained.png.mcmeta'));
try { execFileSync('unzip', ['-t', 'out/hud-pack-test.zip'], { stdio: 'pipe' }); } catch { throw new Error('zip CRC 校验失败'); }

console.log('HUD compose / definition / pack OK · 2 assets · zip ' + (out.bytes / 1024).toFixed(1) + 'KB');
