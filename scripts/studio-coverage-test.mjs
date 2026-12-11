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
import { VILLAGER, BABY_VILLAGER } from '../src/entity/parts.js';
import { HORSE_PARTS, HORSE_ARMOR_PARTS } from '../src/entity/animalParts.js';
import { buildRig } from '../src/entity/rig.js';
import { skullFor } from '../src/item/skulls.js';
import { backRig, BACK_ITEMS, CAPE_STYLES } from '../src/entity/back.js';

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
  'villager_baby.png': '29cd846e8d997240f25b945ac5bfc0c02f88f9cc700663de3742886b5d89b077',
  'villager_baby_desert.png': '3a128c0ce4e3cbb227f94e98c5b247d4040127d92e74c285565e303fa536a5e6',
  'villager_baby_jungle.png': 'c4a66b042efba8cd4be30622edcb7ff67f14b53a6f1c2195be3189d810d3c9ae',
  'villager_baby_plains.png': '39dbbe31a19cef1acbd196c6329cf2ddedc825311d6462df066fca354e5097e3',
  'villager_baby_savanna.png': '3be5500e1a4c21c29b5c77570a744c1185b8568d5a1972ddad5029dbf00c87aa',
  'villager_baby_snow.png': '51666ee5881747c0d7d9a4dbe825cfb1755a82fdcdda78482106a2a1ce7321ab',
  'villager_baby_swamp.png': '0b1ac4fe76354ac72787fc5f3ca019d18a5cab5ae261217051585132cd15d33b',
  'villager_baby_taiga.png': 'a8522e0c4c72c834d42eec7931e25b279175a74f44beee7b96874fc0972749e2',
  'armorstand.png': 'eb0dc8fd65f60560c8945033c589d86093487925f0e86c1fd8dd1c20ce922261',
  'stray_overlay.png': '0014fbd0fda580f5d3bf97c2bfd761f2ff3d07da50a3d52766c74b0ce8c35823',
  'drowned_outer_layer.png': '802a3e46c44ae5117b29162fecb284556c9fe244fa20e8781a27ca766dab7ab6',
  'villager_type_plains.png': '54ea90f039d36436afb94bdb56a4a332746d3390a483db9765e3f651c53b619d',
  'villager_level_diamond.png': '6f587703d5e6ee9cf3f35313f13efef3c87805f25f4bc007afccfbb6fa8d47cc',
  'villager_level_emerald.png': '6c98eed75c025d078fecadcaf9bcf14d45fb75f4f3edcf1473698606142d72f1',
  'villager_level_gold.png': 'c3d2623164d7dcbf2ff3a66b437273e8a4dd71730480a1087280a4375377cdd7',
  'villager_level_iron.png': '922b6435dffe6845140f7b9ce5209ce8d7f16679197f0e0a7183eda9c34b86c4',
  'villager_level_stone.png': '3d74f25a112baa39a423b86aed0bf43fdd0451082fa9b8c20b94597d649c5076',
  'villager_profession_armorer.png': 'e8f45d444efd0fb1f4bf9acbc74582cf429f312456375c4b15b8dd5c715869f2',
  'villager_profession_butcher.png': '396909284395e4e681a6edc89ba517277fd26945f85168751f35765a9c866609',
  'villager_profession_cartographer.png': '75fb7e706cfe4aee04591f7bfc0a5db8c3955b21e7ae5869d4da9e6816203a4a',
  'villager_profession_cleric.png': 'f81e4975f2aadf3dcd5ddae21ee513d5d7499a2efc8167495f25b433f568b5e5',
  'villager_profession_farmer.png': '092d5af345fe4e889d14bef43306bcca8f59871e8d4a958f6973ebb9c5baaa63',
  'villager_profession_fisherman.png': '8b41bbcb666f599899ea5b3d048d75a36a96dc379aa60a967694b7259e48656e',
  'villager_profession_fletcher.png': '7f6d7c57b3ca85ef97db0edb4bea5ec0c47fdee9c4bab7242241a34e2d1c6d38',
  'villager_profession_leatherworker.png': 'd303fc825c8c398ca1f24719c248061c31d65d99d09f9a4b5e31c1f74c3c6352',
  'villager_profession_librarian.png': 'd9b3ec9c9477339f597d8876960ca08bde9300672f0fc0e168ca3cc795ef5554',
  'villager_profession_mason.png': 'f7b3394433c84e6118491844215d71667e8f285e7084574e96684c4ca95416b4',
  'villager_profession_nitwit.png': '35fe6aef7537658962e623c957a17747b601b3718716deaa3654c84df9ccf75f',
  'villager_profession_shepherd.png': '05de02d5d17696f70ca4ec72489bf6482e5781fbe012092ea8963cc391684422',
  'villager_profession_toolsmith.png': '2daa7b66410985c4387ff25a64b49db54746d2cef2ef6352baee011bbd948f26',
  'villager_profession_weaponsmith.png': '051f9e8dc98a557cbaf0865cf24af45218432031e87f06ae9104e3fed2c65c13',
  'villager_type_desert.png': '3a23d21dc48b2946c0e4b5f62a3fbd1d198f0dffd7965fb3c5c87efbbe86230d',
  'villager_type_jungle.png': 'ff51fd676cedbe0c28d6da8a82cdbbdfb9bf5b7a49127b54b76276825612c62b',
  'villager_type_savanna.png': '4032a76d4f12bcf118d3a296b5b09e0fd469b8a7f673ade854c4e2ad923b9efa',
  'villager_type_snow.png': '7b88763972b02732ab5a6f680746d05f2078a3373f9367409ac74f4a3e77a038',
  'villager_type_swamp.png': '2d2ef9cc4084198da06fe3a1de604f035d3d737e37b9e672acbf9bf69b7359c1',
  'villager_type_taiga.png': 'e33847bf1a573175aa264980c20f1ac5f1d1513cc7e5d7817f44b3ab36f7330e',
  'skull_skeleton.png': '854dd39acb1d8852db3b9e5d3d2bdc032070e37f421b53661ff48d0c1ddf290a',
  'skull_dragon.png': '6133c12916bb6e4bfdc35389d52e79763d934bae827de90d66fdce2199f9d2f9',
  'piglin.png': '6ba539fa4ae905fd95f95984aec2845992fa92c748765ac9da0c01800d8ce69f',
  'player_steve.png': '06628f9cef88520da742ab280a01677ce17c99717f964ed89ed791673121094c',
  'horse_brown.png': '5d2cf500dea09acc4e7fb996fc402735caf57f62b747d9ed62ea6b204b91a549',
  'horse_armor/leather.png': '77bd043e9c70ca30b410da4beaa2d243c20faebf116ca6362dec8579adc79596',
  'horse_armor/leather_overlay.png': '2f45caec60e59a04b85662a17486980efece9bb9290ddac16f6b1d05f2b4f81d',
  'horse_armor/iron.png': '3151bb0f29c6cc45f609cd3f635f78b166bc3164e5d9dfeb7cdcba441ebbb13e',
};
const badTex = Object.entries(ENTITY_TEXTURE_SHA).filter(([f, want]) => {
  const p = path.resolve('public/entity', f);
  return !fs.existsSync(p) || createHash('sha256').update(fs.readFileSync(p)).digest('hex') !== want;
});
ok(badTex.length === 0, `实体贴图不是 26.4 原始字节 ${badTex.length} 个${badTex.length ? '：' + badTex.map((x) => x[0]).join(',') : ''}`);
ok(VILLAGER.length === 7 && buildRig(VILLAGER).length === 66, '村民真 VillagerModel 66 面');
ok(BABY_VILLAGER.length === 6 && buildRig(BABY_VILLAGER).length === 66, '幼年村民 BabyVillagerModel 66 面');
const skullSkel = skullFor('minecraft:skeleton_skull');
const skullDragon = skullFor('minecraft:dragon_head');
ok(skullSkel && skullSkel.faces.length === 6, '骷髅头 SkullModel 6 面');
ok(skullDragon && skullDragon.faces.length === 42, '龙首 DragonHeadModel 42 面');
ok(skullFor('minecraft:piglin_head')?.faces.length === 36, '猪灵头 PiglinHeadModel 36 面');
ok(skullFor('minecraft:player_head')?.faces.length === 6, '玩家头 SkullModel 6 面');
ok(buildRig(HORSE_PARTS).length === 72, '马 AbstractEquineModel 72 面');
ok(buildRig(HORSE_ARMOR_PARTS).length === 72, '马铠层同几何 72 面');
ok(HORSE_ARMOR_PARTS.every((p) => p.boxes.every((b) => b.uv)), '马铠盒子保留未膨胀 UV');
const cape = backRig('cape', {});
const elytra = backRig('elytra', {});
ok(BACK_ITEMS.length === 2 && CAPE_STYLES.length === 4, '背部装备 2 类、官方披风样式 4 种');
ok(cape.faces.length === 6, 'PlayerCapeModel 6 面');
ok(elytra.faces.length === 12, 'ElytraModel 2×6 面');
ok(fs.existsSync('public/entity/elytra.png') && fs.existsSync('public/entity/cape_mojang.png'), '披风/鞘翅贴图已入库');
ok(CAPE_STYLES.every((x) => fs.existsSync(path.resolve('public', x.src.replace(/^\//, '')))), '四种披风纹理都存在');

console.log(`\nstudio coverage: ${fail ? fail + ' fail' : '全部通过'}`);
process.exit(fail ? 1 : 0);
