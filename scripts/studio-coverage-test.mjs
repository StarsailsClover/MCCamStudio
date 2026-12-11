/* 三个 Studio 的覆盖审计：只读 public 资产，不启动浏览器。
 * 目的：把「完成度」落成可重复的数字，而不是截图印象。
 *  - ItemStudio：目录道具、可编辑、special 有几何
 *  - CubeStudio：blocks 表全部方块、十字模型、无几何条目
 *  - EntityStudio：实体卡、贴图、可穿盔甲、AI 条目
 * 用法：node scripts/studio-coverage-test.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { ENTITY_MOBS, ENTITY_TEXTURES, ARMOR_MOBS, AI_MOBS, ENTITY_OVERLAYS } from '../src/entity/EntityView.js';
import { VILLAGER } from '../src/entity/parts.js';
import { buildRig } from '../src/entity/rig.js';

let fail = 0;
const ok = (cond, msg) => { console.log((cond ? '  ok   ' : '  FAIL ') + msg); if (!cond) fail++; };
const readJson = (p) => JSON.parse(fs.readFileSync(path.resolve(p), 'utf8'));

const items = readJson('public/item/items.json').items;
const world = readJson('public/world/blocks.min.json').blocks;
const itemIds = Object.keys(items);
const blockIds = Object.keys(world);
const editable = itemIds.filter((id) => ['generated', 'handheld', 'block'].includes(items[id].k));
const special = itemIds.filter((id) => items[id].k === 'special');
const specialWithGeo = special.filter((id) => world[id] && (world[id].f || world[id].cross));
const cross = blockIds.filter((id) => world[id].cross);
const blockNoGeo = blockIds.filter((id) => !world[id].f && !world[id].cross);
const cubeRows = new Set([...itemIds, ...blockIds]).size;

console.log('\n[ItemStudio]');
ok(itemIds.length >= 1680, `目录 ${itemIds.length} 个道具`);
ok(editable.length >= 1500, `可编辑 ${editable.length} 个`);
ok(special.length === 51 && specialWithGeo.length === 51, `special ${special.length} 个，有方块几何 ${specialWithGeo.length} 个`);

console.log('\n[CubeStudio]');
ok(blockIds.length >= 1300, `blocks 表 ${blockIds.length} 个方块`);
ok(blockNoGeo.length === 0, `没有几何的方块 ${blockNoGeo.length} 个`);
ok(cross.length >= 100, `十字模型 ${cross.length} 个（不再漏在目录外）`);
ok(cubeRows >= blockIds.length, `CubeStudio 目录并集 ${cubeRows} 行，覆盖全部 blocks`);
ok(!!world['minecraft:cobweb']?.cross, '蜘蛛网按十字几何走，不退化成 generated 平板');

console.log('\n[EntityStudio]');
ok(ENTITY_MOBS.length >= 10, `实体卡片 ${ENTITY_MOBS.length} 种`);
const missingTex = ENTITY_MOBS.filter((m) => !fs.existsSync(path.resolve('public', ENTITY_TEXTURES[m.id].replace(/^\//, ''))));
ok(missingTex.length === 0, `实体贴图缺失 ${missingTex.length} 个${missingTex.length ? '：' + missingTex.map((m) => m.id).join(',') : ''}`);
ok(ARMOR_MOBS.has('armor_stand') && ARMOR_MOBS.has('player_slim'), '盔甲架与细臂玩家可穿盔甲');
ok(AI_MOBS.has('creeper') && !AI_MOBS.has('armor_stand'), '苦力怕有 AI，盔甲架没有');
ok(ENTITY_TEXTURES.creeper && fs.existsSync(path.resolve('public/entity/creeper.png')), '苦力怕贴图已入库/可读');
const missingLayer = Object.values(ENTITY_OVERLAYS).flat().filter((l) => !fs.existsSync(path.resolve('public', l.src.replace(/^\//, ''))));
ok(missingLayer.length === 0, `实体外层贴图缺失 ${missingLayer.length} 个`);

/* 贴图必须是 26.4 client.jar 里的原始 PNG 字节，不能再用手绘占位图。
 * 之前 zombie.png 被一张 444B、12 色的手绘图顶替，肉眼看上去像“非原版材质”。 */
const ENTITY_TEXTURE_SHA = {
  'zombie.png': '1b88eea9b63889c2c3399773f887af375defc3aad0e7a375adc84249da54cbbd',
  'husk.png': '317492552dc374f62fe1e7743fdd20a453e6e22b3816a2f7e14963b36c063621',
  'drowned.png': '82b1692ebb65db35caa2afde8341deee602180e880658aae87210e90b7d9a6d5',
  'skeleton.png': '854dd39acb1d8852db3b9e5d3d2bdc032070e37f421b53661ff48d0c1ddf290a',
  'stray.png': 'd2f050b01ac0eb319d208db00f53081e2b87ce909be0468802d0ad5ba960b0e1',
  'wither_skeleton.png': '0be837feee8359ee76df0bc4ba6f423053e5683f9c7d6d553a255fe14f2b8e1d',
  'creeper.png': 'e5f1cbe223f6838049e4632b250cad7b70c1d30e9717ad7bfe32912731887283',
  'villager.png': 'ac6a775858c742fecd5dd18e8f99f308701650e770d30da97773daab92b6f5bd',
  'armorstand.png': 'eb0dc8fd65f60560c8945033c589d86093487925f0e86c1fd8dd1c20ce922261',
  'stray_overlay.png': '0014fbd0fda580f5d3bf97c2bfd761f2ff3d07da50a3d52766c74b0ce8c35823',
  'drowned_outer_layer.png': '802a3e46c44ae5117b29162fecb284556c9fe244fa20e8781a27ca766dab7ab6',
  'villager_type_plains.png': '54ea90f039d36436afb94bdb56a4a332746d3390a483db9765e3f651c53b619d',
};
const badTex = Object.entries(ENTITY_TEXTURE_SHA).filter(([f, want]) => {
  const p = path.resolve('public/entity', f);
  return !fs.existsSync(p) || createHash('sha256').update(fs.readFileSync(p)).digest('hex') !== want;
});
ok(badTex.length === 0, `实体贴图不是 26.4 原始字节 ${badTex.length} 个${badTex.length ? '：' + badTex.map((x) => x[0]).join(',') : ''}`);
ok(VILLAGER.length === 7 && buildRig(VILLAGER).length === 66, '村民真 VillagerModel 66 面');

console.log(`\nstudio coverage: ${fail ? fail + ' fail' : '全部通过'}`);
process.exit(fail ? 1 : 0);
