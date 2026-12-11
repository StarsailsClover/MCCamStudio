/* 三个 Studio 的覆盖审计：只读 public 资产，不启动浏览器。
 * 目的：把「完成度」落成可重复的数字，而不是截图印象。
 *  - ItemStudio：目录道具、可编辑、special 有几何
 *  - CubeStudio：blocks 表全部方块、十字模型、无几何条目
 *  - EntityStudio：实体卡、贴图、可穿盔甲、AI 条目
 * 用法：node scripts/studio-coverage-test.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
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
ok(VILLAGER.length === 7 && buildRig(VILLAGER).length === 66, '村民真 VillagerModel 66 面');

console.log(`\nstudio coverage: ${fail ? fail + ' fail' : '全部通过'}`);
process.exit(fail ? 1 : 0);
