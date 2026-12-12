/* HUD 资产 H1 回归：不测界面，只测「原版贴图是否原样落盘、manifest 是否对得上」。
 *
 * 这是纯 node 测试，不需要 jar、不需要浏览器；jar 更新后先跑 `npm run hud:assets`。
 */
//    GitHub@StarsailsClover
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { PNG } from 'pngjs';

const ROOT = 'public';
const OUT = path.join(ROOT, 'hud');
const MANIFEST = path.join(OUT, 'assets.json');
assert.ok(fs.existsSync(MANIFEST), `缺少 ${MANIFEST}，先跑 npm run hud:assets`);

const manifest = JSON.parse(fs.readFileSync(MANIFEST, 'utf8'));
assert.equal(manifest.schema, 1, 'manifest schema 应为 1');
assert.equal(manifest.client, '26.4', 'manifest 应锁 26.4');
assert.equal(manifest.guiRoot, 'hud/gui');
assert.equal(manifest.count, 572, '26.4 GUI PNG 应为 572 张');
assert.equal(manifest.mcmetaCount, 55, '26.4 GUI mcmeta 应为 55 张');
assert.equal(manifest.assets.length, manifest.count, 'count 与 assets 长度不一致');
assert.equal(manifest.effectCount, 41, '26.4 mob_effect PNG 应为 41 张');
assert.equal(manifest.effects.length, manifest.effectCount, 'effectCount 与 effects 长度不一致');

const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const byId = new Map();
const paths = new Set();

for (const a of manifest.assets) {
  assert.ok(a.id && typeof a.id === 'string', `${a.path}: id 缺失`);
  assert.ok(!byId.has(a.id), `重复 id: ${a.id}`);
  assert.ok(!paths.has(a.path), `重复 path: ${a.path}`);
  byId.set(a.id, a);
  paths.add(a.path);

  assert.ok(['sprite', 'screen', 'title', 'misc'].includes(a.kind), `${a.id}: kind 非法`);
  assert.ok(Array.isArray(a.size) && a.size.length === 2, `${a.id}: size 非法`);
  assert.equal(typeof a.sha256, 'string', `${a.id}: sha256 缺失`);

  const file = path.join(ROOT, a.path);
  assert.ok(fs.existsSync(file), `${a.id}: 文件不存在 ${file}`);
  const buf = fs.readFileSync(file);
  assert.equal(sha256(buf), a.sha256, `${a.id}: sha256 不一致`);
  const img = PNG.sync.read(buf);
  assert.deepEqual([img.width, img.height], a.size, `${a.id}: 尺寸与 manifest 不一致`);

  if (a.meta) {
    const metaFile = `${file}.mcmeta`;
    assert.ok(fs.existsSync(metaFile), `${a.id}: 有 meta 但缺 .mcmeta`);
    const raw = JSON.parse(fs.readFileSync(metaFile, 'utf8'));
    if (a.meta.gui) assert.deepEqual(raw.gui, a.meta.gui, `${a.id}: gui meta 不一致`);
    if (a.meta.animation) assert.deepEqual(raw.animation, a.meta.animation, `${a.id}: animation meta 不一致`);
  }
}

const effectById = new Map();
const effectPaths = new Set();
for (const a of manifest.effects) {
  assert.ok(a.id && a.id.startsWith('minecraft:mob_effect/'), `${a.path}: effect id 非法`);
  assert.ok(!effectById.has(a.id), `重复 effect id: ${a.id}`);
  assert.ok(!effectPaths.has(a.path), `重复 effect path: ${a.path}`);
  effectById.set(a.id, a);
  effectPaths.add(a.path);
  assert.equal(a.kind, 'effect', `${a.id}: kind 应为 effect`);
  assert.deepEqual(a.size, [18, 18], `${a.id}: 效果图标应为 18×18`);
  assert.equal(typeof a.sha256, 'string', `${a.id}: sha256 缺失`);
  const file = path.join(ROOT, a.path);
  assert.ok(fs.existsSync(file), `${a.id}: 文件不存在 ${file}`);
  const buf = fs.readFileSync(file);
  assert.equal(sha256(buf), a.sha256, `${a.id}: sha256 不一致`);
  assert.deepEqual([PNG.sync.read(buf).width, PNG.sync.read(buf).height], a.size, `${a.id}: 尺寸不一致`);
}

const countPng = (dir) => fs.readdirSync(dir, { withFileTypes: true }).reduce((n, e) => {
  const p = path.join(dir, e.name);
  return n + (e.isDirectory() ? countPng(p) : e.name.endsWith('.png') ? 1 : 0);
}, 0);
assert.equal(countPng(path.join(OUT, 'gui')), manifest.count, 'public/hud/gui 下 PNG 数与 manifest 不一致');
assert.equal(countPng(path.join(OUT, 'mob_effect')), manifest.effectCount, 'public/hud/mob_effect 下 PNG 数与 manifest 不一致');

const expect = (id, kind, size) => {
  const a = byId.get(id);
  assert.ok(a, `缺少关键资产 ${id}`);
  assert.equal(a.kind, kind, `${id}: kind`);
  assert.deepEqual(a.size, size, `${id}: size`);
  return a;
};

expect('minecraft:hud/hotbar', 'sprite', [182, 22]);
expect('minecraft:hud/hotbar_selection', 'sprite', [24, 23]);
expect('minecraft:hud/heart/full', 'sprite', [9, 9]);
expect('minecraft:hud/food_full', 'sprite', [9, 9]);
expect('minecraft:hud/armor_full', 'sprite', [9, 9]);
expect('minecraft:hud/experience_bar_background', 'sprite', [182, 5]);
expect('minecraft:hud/crosshair', 'sprite', [15, 15]);
expect('mccs:gui/container/inventory', 'screen', [256, 256]);
expect('mccs:gui/container/generic_54', 'screen', [256, 256]);
expect('minecraft:widget/button', 'sprite', [200, 20]);

const button = byId.get('minecraft:widget/button');
assert.equal(button.meta?.gui?.scaling?.type, 'nine_slice', '按钮应有 nine_slice');
assert.deepEqual(button.meta.gui.scaling.border, 3, '按钮九宫格 border 应为 3');

const effectSpeed = effectById.get('minecraft:mob_effect/speed');
assert.ok(effectSpeed, '缺少 speed 效果图标');
assert.equal(effectSpeed.source, 'assets/minecraft/textures/mob_effect/speed.png');

const locator = byId.get('minecraft:hud/locator_bar_arrow_down');
assert.equal(locator.meta?.animationInfo?.frameCount, 2, '定位条箭头应有 2 帧');
assert.equal(locator.meta.animationInfo.frameHeight, 5, '定位条箭头帧高应为 5');

const animated = manifest.assets.filter((a) => a.meta?.animationInfo).length;
const nine = manifest.assets.filter((a) => a.meta?.gui?.scaling).length;
assert.equal(animated, 6, '动画 GUI sprite 应为 6');
assert.equal(nine, 48, '九宫格 GUI sprite 应为 48');

console.log(`hud assets: ${manifest.count} GUI PNG / ${manifest.effectCount} effects / ${manifest.mcmetaCount} mcmeta / ${animated} animated / ${nine} nine-slice · 字节与坐标通过`);
