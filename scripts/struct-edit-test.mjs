/* B1 结构编辑的纯 node 回归（无浏览器）
 * 1) typed NBT：6 个原版样本 parseTAG → writeNBT → parseTAG 逐字段（含类型）一致；parseNBT 旧口径不变
 * 2) StructDoc：6 个样本 parse → serialize → parse 后 size/palette/blocks/blockEntities/entities 一致，DataVersion 默认 5141
 * 3) 方块实体：带 Items 列表（byte/int/string/float/intArray/longArray…）的箱子样本往返；改块清方块实体、同值保留
 * 4) 编辑操作：set/fill/erase/replace/intern 去重、rotateY 四步还原与 90° 坐标/属性/实体映射、mirror 两次还原、resize、pruneAir
 * 5) gzip 往返 + parseStructure 兼容
 * 6) 拾取：rayFromView 与渲染同口径、pickVoxel 命中格/法线/放置格/空射线
 *
 * 用法：node scripts/struct-edit-test.mjs
 */
//    GitHub@StarsailsClover
import fs from 'node:fs';
import zlib from 'node:zlib';
import assert from 'node:assert/strict';
import { TAG, parseTAG, parseNBT, untag, writeNBT, tag } from '../src/world/nbt.js';
import {
  parseStructureDoc, serializeStructure, gzipStructure, TARGET_DATA_VERSION, createStructure, cloneStructure,
  adoptStructure, internBlock, findBlock, getBlock, getBlockEntry, setBlock, setBox, fillBox, eraseBox,
  replaceBlock, rotateY, mirror, resize, pruneAir, rotateProps, mirrorProps, cellIndex, clearBlockEntity,
} from '../src/struct/structDoc.js';
import { parseStructure } from '../src/struct/nbtStruct.js';
import { rayFromView, pickVoxel } from '../src/struct/pick.js';
import { mat4 } from '../src/item/render.js';

const SAMPLES = ['plains_house', 'campsite', 'desert_well', 'end_tower', 'watchtower', 'accessory'];
let pass = 0, fail = 0;
const ok = (cond, msg) => { if (cond) pass++; else { fail++; console.log(' FAIL ' + msg); } };
const eq = (a, b, msg) => { try { assert.deepStrictEqual(a, b); pass++; } catch (e) { fail++; console.log(' FAIL ' + msg + '\n   ' + String(e.message).split('\n').slice(0, 6).join('\n   ')); } };
const bytesOf = (id) => {
  const gz = fs.readFileSync(new URL(`../public/struct/${id}.nbt`, import.meta.url));
  return { gz: new Uint8Array(gz), raw: new Uint8Array(zlib.gunzipSync(gz)) };
};

/* ── 1) typed NBT 往返 ── */
for (const id of SAMPLES) {
  const { raw } = bytesOf(id);
  const ab = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength);
  const a = parseTAG(ab);
  const written = writeNBT(a.value, a.name);
  const b = parseTAG(written.buffer.slice(written.byteOffset, written.byteOffset + written.byteLength));
  eq({ name: b.name, value: b.value }, { name: a.name, value: a.value }, `${id}: typed NBT 往返逐类型一致`);
  /* 纯 JS 读法仍然可用 */
  const plain = parseNBT(ab);
  ok(Array.isArray(plain.size) && plain.size.every((x) => typeof x === 'number'), `${id}: parseNBT 仍返回纯 JS size`);
  ok(typeof plain.DataVersion === 'number' && plain.DataVersion > 0, `${id}: parseNBT DataVersion=${plain.DataVersion}`);
}

/* typed 值类型保真：byte/short/int/long/float/double/byteArray/intArray/longArray/list/compound */
{
  const node = tag.compound({
    b: tag.byte(-7), s: tag.short(300), i: tag.int(-123456), l: tag.long('9007199254740993'),
    f: tag.float(0.5), d: tag.double(0.9375), ba: tag.byteArray([1, 2, 255]), ia: tag.intArray([-1, 2, 3]),
    la: tag.longArray(['1', '-2', '9007199254740993']), str: tag.string('minecraft:oak_stairs'),
    list: tag.list([tag.int(1), tag.int(2)]), empty: tag.list([]), sub: tag.compound({ x: tag.byte(1) }),
  });
  const w = writeNBT(node, 'probe');
  const back = parseTAG(w.buffer.slice(w.byteOffset, w.byteOffset + w.byteLength));
  eq(back.name, 'probe', 'typed 根名保留');
  eq(back.value, node, 'typed 各类型往返保真（含大 LONG 的 BigInt）');
  ok(back.value.v.l.v === 9007199254740993n, 'LONG 超过 2^53 仍精确保存');
  eq(untag(back.value.v.l), 9007199254740993, 'untag(LONG) → Number');
}

/* ── 2) StructDoc 六样本往返 ── */
for (const id of SAMPLES) {
  const { gz } = bytesOf(id);
  const doc = await parseStructureDoc(gz);
  ok(doc.format === 'mccs:struct@1' && doc.version === 1, `${id}: 文档格式标记`);
  const out = serializeStructure(doc);
  ok(out[0] === TAG.COMPOUND, `${id}: 输出是裸 NBT compound`);
  const back = await parseStructureDoc(out);
  eq(back.size, doc.size, `${id}: 尺寸一致`);
  eq(back.palette, doc.palette, `${id}: 调色板一致（${doc.palette.length} 项）`);
  eq(Array.from(back.blocks), Array.from(doc.blocks), `${id}: 网格一致`);
  eq(back.blockEntities, doc.blockEntities, `${id}: 方块实体一致（${doc.blockEntities.size} 个）`);
  eq(back.entities, doc.entities, `${id}: 实体一致（${doc.entities.length} 个）`);
  ok(back.dataVersion === TARGET_DATA_VERSION, `${id}: 写出 DataVersion=${TARGET_DATA_VERSION}（读到 ${back.dataVersion}）`);
  /* 再写一次字节级稳定 */
  const out2 = serializeStructure(back);
  ok(Buffer.compare(Buffer.from(out), Buffer.from(out2)) === 0, `${id}: 二次序列化字节稳定`);
}

/* 结构样本的方块实体 / 实体确实被保住（不是全空） */
{
  const house = await parseStructureDoc(bytesOf('plains_house').gz);
  ok(house.blockEntities.size === 2, `plains_house 保留 2 个方块实体（jigsaw）：${house.blockEntities.size}`);
  const camp = await parseStructureDoc(bytesOf('campsite').gz);
  ok(camp.entities.length === 2, `campsite 保留 2 个实体：${camp.entities.length}`);
  for (const e of camp.entities) {
    ok(e.t === TAG.COMPOUND && e.v.nbt?.t === TAG.COMPOUND, 'campsite 实体保留为 typed compound');
    ok(e.v.nbt.v.Pos?.t === TAG.LIST && e.v.nbt.v.Pos.e === TAG.DOUBLE && e.v.nbt.v.Pos.v.length === 3, '实体 Pos 保持 DOUBLE 列表');
    ok(e.v.nbt.v.UUID?.t === TAG.INT_ARRAY, '实体 UUID 保持 INT_ARRAY');
    ok(e.v.pos?.t === TAG.LIST && e.v.pos.e === TAG.DOUBLE, 'wrapper pos 保持 DOUBLE 列表');
    ok(e.v.blockPos?.t === TAG.LIST && e.v.blockPos.e === TAG.INT, 'wrapper blockPos 保持 INT 列表');
  }
}

/* ── 3) 箱子：带 Items 的方块实体往返 + 编辑清空 ── */
{
  const doc = createStructure([3, 3, 3]);
  const chestNbt = tag.compound({
    id: tag.string('minecraft:chest'),
    facing: tag.string('north'),
    Items: tag.list([
      tag.compound({ Slot: tag.byte(0), Count: tag.byte(5), id: tag.string('minecraft:oak_planks') }),
      tag.compound({ Slot: tag.byte(1), Count: tag.byte(1), id: tag.string('minecraft:diamond_pickaxe'), damage: tag.int(3) }),
    ]),
    Keep: tag.byte(1),
    Cool: tag.short(12),
    Mass: tag.float(0.25),
    Seed: tag.long('123456789012345678'),
    Flags: tag.intArray([1, 0, -1]),
  });
  const chestVal = internBlock(doc, 'minecraft:chest', { facing: 'north', type: 'single', waterlogged: 'false' });
  const idx = cellIndex(doc.size, 1, 0, 1);
  doc.blocks[idx] = chestVal;
  doc.blockEntities.set(idx, chestNbt);
  const bytes = serializeStructure(doc);
  const back = await parseStructureDoc(bytes);
  eq(back.blockEntities.get(idx), chestNbt, '箱子 Items/byte/short/float/long/intArray 原样往返');
  ok(back.blockEntities.get(idx).v.Items.v[0].v.Count.t === TAG.BYTE, '箱子 Count 仍是 BYTE（没被推断成 INT）');
  /* 同值写入保留方块实体 */
  ok(setBlock(doc, 1, 0, 1, chestVal) === false, '写同值返回 false');
  ok(doc.blockEntities.has(idx), '同值写入保留方块实体');
  /* 换成别的方块 → 清掉方块实体 */
  ok(setBlock(doc, 1, 0, 1, { name: 'minecraft:stone' }) === true, '换方块返回 true');
  ok(!doc.blockEntities.has(idx), '换方块清掉方块实体');
  ok(getBlockEntry(doc, 1, 0, 1).name === 'minecraft:stone' && getBlockEntry(doc, 1, 0, 1).props === null, '替换后的方块条目正确');
  /* 越界写 */
  ok(setBlock(doc, -1, 0, 0, 'minecraft:stone') === false && getBlock(doc, 9, 9, 9) === 0, '越界写入被拒、越界读回空气');
}

/* ── 4) 编辑操作 ── */
{
  /* intern 去重 + 属性键排序 */
  const doc = createStructure([4, 4, 4]);
  const a = internBlock(doc, 'oak_stairs', { facing: 'east', half: 'bottom' });
  const b = internBlock(doc, 'minecraft:oak_stairs', { half: 'bottom', facing: 'east' });
  ok(a === b && doc.palette.length === 1, 'internBlock 属性键顺序无关去重');
  ok(findBlock(doc, 'minecraft:oak_stairs', { facing: 'east', half: 'bottom' }) === a, 'findBlock 命中');
  ok(findBlock(doc, 'minecraft:oak_stairs', { facing: 'west', half: 'bottom' }) === 0, 'findBlock 不同属性不命中');

  /* setBox / fillBox / eraseBox */
  const stone = internBlock(doc, 'minecraft:stone');
  const glass = internBlock(doc, 'minecraft:glass');
  ok(setBox(doc, [3, 1, 0], [1, 0, 2], stone) === 18, 'setBox 3×2×3 格 = 18');
  ok(getBlock(doc, 2, 1, 1) === stone && getBlock(doc, 0, 0, 0) === 0, 'setBox 只写盒内');
  ok(fillBox(doc, [0, 0, 0], [3, 3, 3], glass) === 64 - 18, 'fillBox 只填空气格');
  ok(getBlock(doc, 2, 1, 1) === stone && getBlock(doc, 0, 0, 0) === glass, 'fillBox 不动已有方块');
  ok(eraseBox(doc, [0, 0, 1], [0, 0, 0]) === 2, 'eraseBox 擦 1×1×2（两角乱序也行）');
  ok(getBlock(doc, 0, 0, 1) === 0 && getBlock(doc, 2, 1, 1) === stone && getBlock(doc, 3, 3, 3) === glass, 'eraseBox 只擦盒内');
  const n = replaceBlock(doc, glass, stone);
  ok(n === 64 - 18 - 2 && getBlock(doc, 3, 3, 3) === stone, `replaceBlock glass→stone = ${n}`);
  ok(replaceBlock(doc, stone, stone) === 0 && replaceBlock(doc, 'minecraft:diamond_block', stone) === 0, 'replaceBlock 空操作返回 0');
}

/* rotateY 90° 坐标 / 属性 / 实体映射 + 四步还原 */
{
  const doc = createStructure([3, 2, 2]);
  const stone = internBlock(doc, 'minecraft:stone');
  const stairs = internBlock(doc, 'minecraft:oak_stairs', { facing: 'east', half: 'bottom', shape: 'inner_left', waterlogged: 'false' });
  const door = internBlock(doc, 'minecraft:oak_door', { facing: 'north', hinge: 'left', half: 'lower', open: 'false', powered: 'false' });
  const log = internBlock(doc, 'minecraft:oak_log', { axis: 'x' });
  doc.blocks[cellIndex(doc.size, 0, 0, 0)] = stone;
  doc.blocks[cellIndex(doc.size, 2, 1, 1)] = stairs;
  doc.blocks[cellIndex(doc.size, 1, 1, 0)] = door;
  doc.blocks[cellIndex(doc.size, 0, 1, 1)] = log;
  doc.entities.push(tag.compound({
    nbt: tag.compound({ id: tag.string('minecraft:armor_stand'), Pos: tag.list([tag.double(0.5), tag.double(0), tag.double(0.5)]) }),
    pos: tag.list([tag.int(0), tag.int(0), tag.int(0)]),
    blockPos: tag.list([tag.double(0.5), tag.double(0), tag.double(0.5)]),
  }));
  /* 注意上面的 wrapper 故意把类型放反，验证变换按各自 LIST 元素类型写回；下面另建一个正常实体 */
  const doc2 = cloneStructure(doc);
  doc2.entities = [tag.compound({
    nbt: tag.compound({ id: tag.string('minecraft:armor_stand'), Motion: tag.list([tag.double(0), tag.double(0), tag.double(0)]) }),
    pos: tag.list([tag.double(0.5), tag.double(0), tag.double(0.5)]),
    blockPos: tag.list([tag.int(0), tag.int(0), tag.int(0)]),
  })];

  const r = rotateY(doc2, 1);
  eq(r.size, [2, 2, 3], 'rotateY(1) 尺寸 [sz,sy,sx]');
  ok(getBlock(r, 1, 0, 0) === stone, 'stone (0,0,0) → (1,0,0)');
  ok(getBlock(r, 0, 1, 2) === stairs, 'stairs (2,1,1) → (0,1,2)');
  ok(getBlock(r, 1, 1, 1) === door, 'door (1,1,0) → (1,1,1)');
  ok(getBlock(r, 0, 1, 0) === log, 'log (0,1,1) → (0,1,0)');
  eq(r.palette[stairs - 1].props, { facing: 'south', half: 'bottom', shape: 'inner_left', waterlogged: 'false' }, '旋转 90°：facing east→south，楼梯 shape 不变');
  eq(r.palette[door - 1].props, { facing: 'east', hinge: 'left', half: 'lower', open: 'false', powered: 'false' }, '旋转 90°：门 facing north→east，hinge 不变');
  eq(r.palette[log - 1].props, { axis: 'z' }, '旋转 90°：原木 axis x→z');
  const ent = r.entities[0];
  eq(untag(ent.v.pos), [1.5, 0, 0.5], '实体 pos 90° 顺时针 (x,z)→(sz-z, x)');
  eq(untag(ent.v.blockPos), [1, 0, 0], '实体 blockPos 90° 顺时针 → (sz-1-z, x)');
  eq(untag(r.entities[0].v.nbt.v.Motion), [0, 0, 0], '实体 nbt 内其它 DOUBLE 列表保留');
  eq(ent.v.pos.e, TAG.DOUBLE, '实体 pos 保持 DOUBLE 列表');
  eq(ent.v.blockPos.e, TAG.INT, '实体 blockPos 保持 INT 列表');

  /* 四步还原 */
  const r2 = rotateY(r, 1), r3 = rotateY(r2, 1), r4 = rotateY(r3, 1);
  eq(r2.size, [3, 2, 2], 'rotateY(2) 尺寸还原');
  eq(Array.from(r4.blocks), Array.from(doc2.blocks), 'rotateY 四次网格还原');
  eq(r4.palette, doc2.palette, 'rotateY 四次调色板属性还原');
  eq(untag(r4.entities[0].v.pos), [0.5, 0, 0.5], 'rotateY 四次实体 pos 还原');
  eq(untag(r4.entities[0].v.blockPos), [0, 0, 0], 'rotateY 四次实体 blockPos 还原');
  /* 原文档没被改 */
  ok(getBlock(doc2, 2, 1, 1) === stairs && doc2.size[0] === 3, 'rotateY 不改入参文档');
  ok(r.entities[0] !== doc2.entities[0], 'rotateY 克隆实体节点');
}

/* rotateProps 明细表 */
{
  eq(rotateProps({ facing: 'north' }, 1), { facing: 'east' }, 'facing north→east');
  eq(rotateProps({ facing: 'west' }, 1), { facing: 'north' }, 'facing west→north');
  eq(rotateProps({ facing: 'up' }, 1), { facing: 'up' }, 'facing up 不变');
  eq(rotateProps({ rotation: '12' }, 1), { rotation: '0' }, 'rotation 12→0（+4 &15）');
  eq(rotateProps({ rotation: '2' }, 2), { rotation: '10' }, 'rotation 2→10（180°）');
  eq(rotateProps({ north: 'true', east: 'true', south: 'false', west: 'false', up: 'true' }, 1),
    { north: 'false', east: 'true', south: 'true', west: 'false', up: 'true' }, '四向布尔键跟着转');
  eq(rotateProps({ shape: 'outer_right' }, 1), { shape: 'outer_right' }, '楼梯 shape 旋转不变（相对 facing 的手性）');
  eq(rotateProps({ shape: 'north_south' }, 1), { shape: 'east_west' }, '铁轨 north_south→east_west');
  eq(rotateProps({ shape: 'ascending_north' }, 1), { shape: 'ascending_east' }, '铁轨 ascending_north→ascending_east');
  eq(rotateProps({ shape: 'south_east' }, 1), { shape: 'south_west' }, '铁轨拐角 south_east→south_west');
  eq(rotateProps({ shape: 'north_east' }, 2), { shape: 'south_west' }, '铁轨拐角 180° north_east→south_west');
  eq(rotateProps({ shape: 'south_east' }, 3), { shape: 'north_east' }, '铁轨拐角 270° south_east→north_east');
  eq(rotateProps(null, 1), null, 'rotateProps(null) = null');
}

/* mirror */
{
  const doc = createStructure([4, 2, 4]);
  const stairs = internBlock(doc, 'minecraft:oak_stairs', { facing: 'east', shape: 'inner_left' });
  const door = internBlock(doc, 'minecraft:oak_door', { facing: 'east', hinge: 'left' });
  const banner = internBlock(doc, 'minecraft:white_banner', { rotation: '4' });
  const wall = internBlock(doc, 'minecraft:cobblestone_wall', { east: 'true', west: 'false', north: 'true', south: 'false', up: 'true' });
  const torch = internBlock(doc, 'minecraft:wall_torch', { facing: 'east' });
  doc.blocks[cellIndex(doc.size, 0, 0, 0)] = stairs;
  doc.blocks[cellIndex(doc.size, 3, 0, 1)] = door;
  doc.blocks[cellIndex(doc.size, 1, 0, 2)] = banner;
  doc.blocks[cellIndex(doc.size, 2, 0, 3)] = wall;
  doc.blocks[cellIndex(doc.size, 3, 1, 3)] = torch;
  doc.entities.push(tag.compound({
    nbt: tag.compound({ id: tag.string('minecraft:cushion') }),
    pos: tag.list([tag.double(0.5), tag.double(0), tag.double(0.5)]),
    blockPos: tag.list([tag.int(0), tag.int(0), tag.int(0)]),
  }));

  const mx = mirror(doc, 'x');
  ok(getBlock(mx, 3, 0, 0) === stairs, 'mirror x：(0,0,0)→(3,0,0)');
  ok(getBlock(mx, 0, 0, 1) === door && getBlock(mx, 2, 0, 2) === banner && getBlock(mx, 1, 0, 3) === wall && getBlock(mx, 0, 1, 3) === torch, 'mirror x：其余格也不动 z');
  eq(mx.palette[stairs - 1].props, { facing: 'west', shape: 'inner_right' }, 'mirror x：facing east→west、楼梯 inner_left→inner_right');
  eq(mx.palette[door - 1].props, { facing: 'west', hinge: 'right' }, 'mirror x：门 hinge left→right');
  eq(mx.palette[banner - 1].props, { rotation: '12' }, 'mirror x：banner rotation 4→12');
  eq(mx.palette[wall - 1].props, { east: 'false', west: 'true', north: 'true', south: 'false', up: 'true' }, 'mirror x：墙 east↔west');
  eq(mx.palette[torch - 1].props, { facing: 'west' }, 'mirror x：火把 facing east→west');
  eq(untag(mx.entities[0].v.pos), [3.5, 0, 0.5], 'mirror x：实体 pos.x = sx - x');
  eq(untag(mx.entities[0].v.blockPos), [3, 0, 0], 'mirror x：实体 blockPos.x = sx-1-x');

  const mz = mirror(doc, 'z');
  ok(getBlock(mz, 0, 0, 3) === stairs && getBlock(mz, 3, 0, 2) === door && getBlock(mz, 2, 0, 0) === wall, 'mirror z：翻 z 轴');
  eq(mz.palette[wall - 1].props, { east: 'true', west: 'false', north: 'false', south: 'true', up: 'true' }, 'mirror z：墙 north↔south');
  eq(mz.palette[banner - 1].props, { rotation: '4' }, 'mirror z：banner rotation 4 不变');
  eq(untag(mz.entities[0].v.pos), [0.5, 0, 3.5], 'mirror z：实体 pos.z = sz - z');
  eq(untag(mz.entities[0].v.blockPos), [0, 0, 3], 'mirror z：实体 blockPos.z = sz-1-z');
  eq(mirrorProps({ facing: 'north', rotation: '0', hinge: 'right', shape: 'outer_left' }, 'z'), { facing: 'south', rotation: '8', hinge: 'left', shape: 'outer_right' }, 'mirror z：facing/rotation/hinge/shape');

  const twice = mirror(mx, 'x');
  eq(Array.from(twice.blocks), Array.from(doc.blocks), 'mirror x 两次网格还原');
  eq(twice.palette, doc.palette, 'mirror x 两次调色板还原');
  eq(untag(twice.entities[0].v.pos), [0.5, 0, 0.5], 'mirror x 两次实体还原');
}

/* resize / pruneAir / clone 独立性 */
{
  const doc = createStructure([3, 3, 3]);
  const stone = internBlock(doc, 'minecraft:stone');
  const dirt = internBlock(doc, 'minecraft:dirt');
  const air = internBlock(doc, 'minecraft:air');
  doc.blocks[cellIndex(doc.size, 2, 2, 2)] = stone;
  doc.blocks[cellIndex(doc.size, 1, 0, 1)] = dirt;
  const idx = cellIndex(doc.size, 1, 0, 1);
  doc.blockEntities.set(idx, tag.compound({ id: tag.string('minecraft:chest') }));

  const grow = resize(doc, [5, 4, 6]);
  eq(grow.size, [5, 4, 6], 'resize 放大尺寸');
  ok(getBlock(grow, 2, 2, 2) === stone && getBlock(grow, 1, 0, 1) === dirt, 'resize 放大保留原位方块');
  const gIdx = cellIndex(grow.size, 1, 0, 1);
  ok(grow.blockEntities.has(gIdx), 'resize 放大保留方块实体');
  eq(grow.blockEntities.get(gIdx), doc.blockEntities.get(idx), 'resize 后方块实体节点不丢');

  const shrink = resize(doc, [2, 1, 2]);
  const sIdx = cellIndex(shrink.size, 1, 0, 1);
  ok(getBlock(shrink, 1, 0, 1) === dirt && getBlock(shrink, 2, 2, 2) === 0 && shrink.blockEntities.has(sIdx), 'resize 缩小丢弃出界方块、保留界内方块实体');
  eq(shrink.size, [2, 1, 2], 'resize 缩小尺寸');
  assert.throws(() => resize(doc, [0, 3, 3]), 'resize 0 尺寸抛错'); pass++;
  assert.throws(() => resize(doc, [999, 3, 3]), 'resize 超限抛错'); pass++;

  /* pruneAir: 去掉空气条目与未引用条目，grid 重映射 */
  const pr = pruneAir(doc);
  eq(pr.palette.map((e) => e.name), ['minecraft:stone', 'minecraft:dirt'], 'pruneAir 去掉 air 与未引用条目');
  ok(pr.blocks[cellIndex(doc.size, 2, 2, 2)] === 1 && pr.blocks[cellIndex(doc.size, 1, 0, 1)] === 2, 'pruneAir grid 重映射');
  eq(pr.blockEntities, doc.blockEntities, 'pruneAir 保留方块实体键');

  /* clone 独立 */
  const c = cloneStructure(doc);
  setBlock(c, 0, 0, 0, stone);
  c.palette[0].props = { hacked: 'true' };
  ok(getBlock(doc, 0, 0, 0) === 0 && doc.palette[0].name === 'minecraft:stone' && doc.palette[0].props === null, 'cloneStructure 深拷贝 palette / blocks');
}

/* adoptStructure：旧 parseStructure / growTree 产物补全 */
{
  const raw = { size: [2, 2, 2], palette: [{ name: 'stone', props: null }], blocks: new Uint16Array(8), dataVersion: 5136 };
  raw.blocks[0] = 1;
  const d = adoptStructure(raw);
  ok(d.format === 'mccs:struct@1' && d.blockEntities instanceof Map && Array.isArray(d.entities), 'adoptStructure 补全字段');
  eq(d.palette[0].name, 'minecraft:stone', 'adoptStructure 补命名空间');
}

/* ── 5) gzip 往返 + parseStructure 兼容 ── */
{
  const doc = await parseStructureDoc(bytesOf('end_tower').gz);
  const gz = await gzipStructure(doc);
  ok(gz[0] === 0x1f && gz[1] === 0x8b, 'gzipStructure 产出 gzip 魔数');
  const back = await parseStructureDoc(gz);
  eq(Array.from(back.blocks), Array.from(doc.blocks), 'gzip 往返网格一致');
  eq(back.palette, doc.palette, 'gzip 往返调色板一致');
  const legacy = await parseStructure(gz);
  ok(legacy.size[0] === doc.size[0] && legacy.blocks.length === doc.blocks.length && Array.isArray(legacy.palette), 'parseStructure 兼容旧返回形状');
  /* 裸 NBT 输入也能解析 */
  const rawDoc = await parseStructureDoc(serializeStructure(doc));
  eq(rawDoc.palette, doc.palette, '未压缩 NBT 输入同样可解析');
}

/* ── 6) 拾取 ── */
{
  const doc = createStructure([3, 3, 3]);
  const stone = internBlock(doc, 'minecraft:stone');
  doc.blocks[cellIndex(doc.size, 1, 1, 1)] = stone;
  doc.blocks[cellIndex(doc.size, 2, 1, 1)] = stone;

  /* 轴向射线：从 -x 射向 (1,1,1) */
  let hit = pickVoxel(doc, [-2, 1.5, 1.5], [1, 0, 0]);
  ok(hit && hit.x === 1 && hit.y === 1 && hit.z === 1, '从 -x 命中 (1,1,1)');
  eq(hit.normal, [-1, 0, 0], '法线朝 -x');
  eq(hit.adjacent, [0, 1, 1], '放置格 = 命中格 + 法线');
  ok(Math.abs(hit.distance - 3) < 1e-6, 'distance = 3（-2 → x=1 面）');
  /* 从 +x 射过来先命中 (2,1,1) */
  hit = pickVoxel(doc, [5, 1.5, 1.5], [-1, 0, 0]);
  ok(hit && hit.x === 2 && hit.y === 1 && hit.z === 1, '从 +x 先命中 (2,1,1)');
  eq(hit.normal, [1, 0, 0], '法线朝 +x');
  eq(hit.adjacent, [3, 1, 1], '放置格 (3,1,1)（越界由调用方判断）');
  /* 斜射线从上空打顶面 */
  hit = pickVoxel(doc, [1.5, 5, 1.5], [0, -1, 0]);
  ok(hit && hit.y === 1 && hit.z === 1 && hit.x === 1, '从上往下命中顶面');
  eq(hit.normal, [0, 1, 0], '法线朝 +y');
  eq(hit.adjacent, [1, 2, 1], '放置格在顶上');
  /* 空方向 & 越界 */
  eq(pickVoxel({ ...doc, blocks: new Uint16Array(doc.blocks.length) }, [1.5, 1.5, 1.5], [0, -1, 0]), null, '全空气网格返回 null');
  eq(pickVoxel(doc, [1.5, 5, 1.5], [0, 1, 0]), null, '背向网格返回 null');
  eq(pickVoxel(doc, [-2, 0.5, 0.5], [1, 0, 0])?.x, undefined, '空层射线穿过（不命中 y=0）');

  /* rayFromView 与渲染同口径：相机按 StructRenderer.view 的公式摆，投一个格子中心到 NDC 再反投回来 */
  const [sx, sy, sz] = doc.size;
  const target = [sx / 2, sy / 2, sz / 2];
  const yaw = 0.7, pitch = 0.45, dist = 9, fov = 0.7;
  const cp = Math.cos(pitch);
  const eye = [target[0] + Math.sin(yaw) * cp * dist, target[1] + Math.sin(pitch) * dist, target[2] + Math.cos(yaw) * cp * dist];
  const vp = mat4.mul(mat4.perspective(fov, 1, 0.1, 800), mat4.lookAt(eye, target, [0, 1, 0]));
  const project = (p) => {
    const x = vp[0] * p[0] + vp[4] * p[1] + vp[8] * p[2] + vp[12];
    const y = vp[1] * p[0] + vp[5] * p[1] + vp[9] * p[2] + vp[13];
    const z = vp[2] * p[0] + vp[6] * p[1] + vp[10] * p[2] + vp[14];
    const w = vp[3] * p[0] + vp[7] * p[1] + vp[11] * p[2] + vp[15];
    return [x / w, y / w, z / w];
  };
  const ndc = project([1.5, 1.5, 1.5]);
  const ray = rayFromView(vp, ndc[0], ndc[1]);
  hit = pickVoxel(doc, ray.origin, ray.dir);
  ok(hit && hit.x === 1 && hit.y === 1 && hit.z === 1, `rayFromView 命中格子中心对应的方块（命中 ${hit ? [hit.x, hit.y, hit.z] : null}）`);
  ok(hit && hit.normal && hit.normal.includes(1), 'rayFromView 命中法线有效');
  /* 屏幕角落 → 大概率打空 */
  const corner = rayFromView(vp, -0.98, 0.98);
  const far = pickVoxel({ ...doc, blocks: new Uint16Array(doc.blocks.length) }, corner.origin, corner.dir);
  eq(far, null, '角落射线打空');
}

console.log(`\nstruct-edit-test: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
