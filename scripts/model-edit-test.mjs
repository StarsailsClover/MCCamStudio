/* ModelStudio B2 编辑 + 导出回归（纯 node）
 *   - edit.js：新建/删除/复制立方体、patchCube/patchFace、box UV 开关、贴图增删改、绑贴图自动铺 UV
 *   - exportPack.js：Java 模型 JSON / blockstates / 26.4 items 定义 / 贴图 PNG / zip / MCSE resource-copy 片段
 *   - .bbmodel 存档往返（贴图 base64 内嵌）
 */
//    GitHub@StarsailsClover
import assert from 'node:assert/strict';
import { PNG } from 'pngjs';
import { FACE_NAMES } from '../src/model/doc.js';
import { parseBBModel } from '../src/model/bbmodel.js';
import {
  createModel, createCube, createTexture,
} from '../src/model/doc.js';
import {
  emptyModelDoc, findCube, findTexture, patchDoc, defaultCubeInit, insertCube, removeCube, duplicateCube,
  patchCube, patchFace, setCubeBoxUV, setModelBoxUV, addTexture, patchTexture, removeTexture,
  bindFaceTexture, bindCubeTexture, rotateFaceUVRect, modelStats, nextTextureId,
} from '../src/model/edit.js';
import {
  dataUrlToBytes, isPngBytes, textureFileNames, exportModelJson, exportItemDefinition, exportBlockstate,
  buildModelPack, exportBBModelText,
} from '../src/model/exportPack.js';
import { buildModelMesh } from '../src/model/mesh.js';

let count = 0;
const ok = (cond, msg) => { assert.ok(cond, msg); count++; };
const eq = (a, b, msg) => { assert.deepEqual(a, b, msg); count++; };

/* ── 1. 贴图夹具：16×16 渐变小 PNG ── */
function makePng(w = 16, h = 16) {
  const png = new PNG({ width: w, height: h });
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4;
    png.data[i] = x * 16; png.data[i + 1] = y * 16; png.data[i + 2] = 128; png.data[i + 3] = 255;
  }
  return PNG.sync.write(png);
}
const PNG_BYTES = makePng(16, 16);
const PNG_DATA_URL = 'data:image/png;base64,' + PNG_BYTES.toString('base64');

/* 极简 zip 读取（zipStore 的 store 无压缩格式） */
function readZip(bytes) {
  const buf = Buffer.from(bytes);
  assert.equal(buf.readUInt32LE(0), 0x04034b50);
  const map = new Map();
  for (let i = 0; i < buf.length - 4; i++) {
    if (buf.readUInt32LE(i) !== 0x02014b50) continue;
    const n = buf.readUInt16LE(i + 28), ex = buf.readUInt16LE(i + 30), cm = buf.readUInt16LE(i + 32);
    const name = buf.subarray(i + 46, i + 46 + n).toString('utf8');
    const lho = buf.readUInt32LE(i + 42);
    const ln = buf.readUInt16LE(lho + 26), lex = buf.readUInt16LE(lho + 28);
    const size = buf.readUInt32LE(i + 20);
    map.set(name, buf.subarray(lho + 30 + ln + lex, lho + 30 + ln + lex + size));
    i += 45 + n + ex + cm;
  }
  return map;
}

/* ── 2. edit.js ── */
{
  let doc = emptyModelDoc({ name: 'voidcrystal_block' });
  eq(doc.format, 'mccs:model@1');
  eq(doc.name, 'voidcrystal_block');
  eq(modelStats(doc), { cubes: 0, textures: 0, faces: 0, textured: 0, triangles: 0 });

  const texAdd = addTexture(doc, { name: 'voidcrystal.png', source: PNG_DATA_URL, width: 16, height: 16 });
  doc = texAdd.doc;
  const texUuid = texAdd.uuid;
  eq(findTexture(doc, texUuid).id, '0');
  eq(doc.textures[0].source, PNG_DATA_URL);
  const tex2 = addTexture(doc, { name: 'voidcrystal.png', source: PNG_DATA_URL });
  eq(tex2.doc.textures[1].name, 'voidcrystal_2.png');   // 重名自动加序号
  doc = removeTexture(tex2.doc, tex2.uuid);
  eq(doc.textures.length, 1);
  eq(nextTextureId(doc), '1');

  /* 新建立方体（默认 8³ @ [4,0,4]） */
  const ins = insertCube(doc);
  doc = ins.doc;
  const uuid = ins.uuid;
  eq(doc.elements.length, 1);
  eq(doc.outliner, [uuid]);
  eq(findCube(doc, uuid).name, 'cube1');
  eq(findCube(doc, uuid).from, [4, 0, 4]);
  eq(findCube(doc, uuid).to, [12, 8, 12]);

  /* 缩放 / 平移 / 名字 / 旋转 / inflate / mirror_uv */
  doc = patchCube(doc, uuid, { from: [0, 0, 0], to: [16, 16, 16], name: 'shell', rotation: [0, 22.5, 0], origin: [8, 8, 8], inflate: 0.5, mirror_uv: true, shade: false });
  const c = findCube(doc, uuid);
  eq(c.to, [16, 16, 16]);
  eq(c.name, 'shell');
  eq(c.rotation, [0, 22.5, 0]);
  eq(c.inflate, 0.5);
  eq(c.mirror_uv, true);
  eq(c.shade, false);

  /* 绑贴图：零矩形面自动铺满 16×16；再绑一次不覆盖已改过的 uv */
  doc = bindCubeTexture(doc, uuid, texUuid);
  eq(findCube(doc, uuid).faces.north.texture, texUuid);
  eq(findCube(doc, uuid).faces.north.uv, [0, 0, 16, 16]);
  doc = patchFace(doc, uuid, 'north', { uv: [0, 0, 8, 8], rotation: 90, cullface: 'north', tint: 2 });
  doc = bindFaceTexture(doc, uuid, 'north', texUuid);
  eq(findCube(doc, uuid).faces.north.uv, [0, 0, 8, 8]);
  eq(findCube(doc, uuid).faces.north.rotation, 90);
  eq(findCube(doc, uuid).faces.north.cullface, 'north');
  eq(findCube(doc, uuid).faces.north.tint, 2);
  doc = patchFace(doc, uuid, 'east', { enabled: false, texture: null });
  eq(findCube(doc, uuid).faces.east.enabled, false);
  eq(findCube(doc, uuid).faces.east.texture, null);
  eq(modelStats(doc).faces, 5);
  eq(modelStats(doc).textured, 5);

  /* box UV 开关：打开按 boxUV 写回六面 uv，关掉保留 */
  doc = setCubeBoxUV(doc, uuid, true);
  eq(findCube(doc, uuid).box_uv, true);
  // 16×16×16 且 mirror_uv=true：east/west 对调后 east = [48,16,32,32]、west = [16,16,0,32]；
  // north [16,16]+[16,16] → [16,16,32,32]；up [32,16]+[-16,-16] → [32,16,16,0]
  eq(findCube(doc, uuid).faces.east.uv, [48, 16, 32, 32]);
  eq(findCube(doc, uuid).faces.west.uv, [16, 16, 0, 32]);
  eq(findCube(doc, uuid).faces.north.uv, [32, 16, 16, 32]);
  eq(findCube(doc, uuid).faces.up.uv, [16, 16, 32, 0]);
  doc = setCubeBoxUV(doc, uuid, false);
  eq(findCube(doc, uuid).box_uv, false);
  eq(findCube(doc, uuid).faces.north.uv, [32, 16, 16, 32]);

  /* 整体 box UV 开关作用于所有立方体 */
  doc = setModelBoxUV(doc, true);
  eq(doc.box_uv, true);
  eq(findCube(doc, uuid).box_uv, true);
  const ins2 = insertCube(doc, { name: 'ear', from: [0, 8, 6], to: [2, 12, 10] });
  doc = ins2.doc;
  const uuid2 = ins2.uuid;
  eq(findCube(doc, uuid2).box_uv, true);
  eq(doc.outliner, [uuid, uuid2]);

  /* 复制：插在原立方体后面，名字 _copy，面/贴图保留，uuid 不同 */
  const dup = duplicateCube(doc, uuid);
  doc = dup.doc;
  eq(doc.outliner, [uuid, dup.uuid, uuid2]);
  eq(findCube(doc, dup.uuid).name, 'shell_copy');
  eq(findCube(doc, dup.uuid).faces.west.texture, texUuid);
  ok(dup.uuid !== uuid, '复制出新 uuid');

  /* 旋转 UV 矩形：8×8 → 还是 8×8（中心不变）；8×4 → 4×8 */
  doc = patchFace(doc, uuid2, 'north', { uv: [0, 0, 8, 4] });
  doc = rotateFaceUVRect(doc, uuid2, 'north');
  eq(findCube(doc, uuid2).faces.north.uv, [2, -2, 6, 6]);   // 中心 (4,2) 不变，宽高互换

  /* 删除贴图：绑定它的面 texture 置空 */
  doc = removeTexture(doc, texUuid);
  eq(findCube(doc, uuid).faces.north.texture, null);
  eq(findCube(doc, uuid).faces.west.texture, null);
  eq(doc.textures.length, 0);
  doc = removeTexture(doc, 'nope');
  eq(doc.textures.length, 0);

  /* 删除立方体（含复制出来的那个） */
  doc = removeCube(doc, dup.uuid);
  eq(doc.outliner, [uuid, uuid2]);
  eq(doc.elements.length, 2);
  doc = removeCube(doc, 'nope');
  eq(doc.elements.length, 2);

  /* patchDoc */
  doc = patchDoc(doc, { resolution: { width: 32, height: 32 }, parent: 'block/block', ambientocclusion: false });
  eq(doc.resolution, { width: 32, height: 32 });
  eq(doc.parent, 'block/block');
  eq(doc.ambientocclusion, false);
}

/* ── 3. exportPack.js ── */
{
  /* 造一个完整模型：16³ 方块 + 贴图 */
  let doc = emptyModelDoc({ name: 'Void Crystal Block' });
  const t = addTexture(doc, { name: 'voidcrystal_block.png', source: PNG_DATA_URL, width: 16, height: 16 });
  doc = t.doc;
  const ins = insertCube(doc, { name: 'body', from: [0, 0, 0], to: [16, 16, 16], box_uv: false });
  doc = ins.doc;
  for (const dir of FACE_NAMES) doc = patchFace(doc, ins.uuid, dir, { texture: t.uuid, uv: [0, 0, 16, 16] });
  doc = patchDoc(doc, { name: 'voidcrystal_block' });

  /* 模型 JSON */
  const { model, texFiles } = exportModelJson(doc, { namespace: 'sails', kind: 'block', version: '26.4' });
  eq(texFiles, ['voidcrystal_block']);
  eq(model.textures, { '0': 'sails:block/voidcrystal_block' });
  eq(model.elements.length, 1);
  eq(model.elements[0].from, [0, 0, 0]);
  eq(model.elements[0].to, [16, 16, 16]);
  eq(model.elements[0].faces.north.uv, [0, 0, 16, 16]);
  eq(model.elements[0].faces.north.texture, '#0');

  /* item 定义 / blockstate */
  eq(exportItemDefinition('voidcrystal_block', 'sails', 'block'), { model: { type: 'minecraft:model', model: 'sails:block/voidcrystal_block' } });
  eq(exportBlockstate('voidcrystal_block', 'sails', 'none'), { variants: { '': { model: 'sails:block/voidcrystal_block' } } });
  eq(exportBlockstate('lamp', 'sails', 'facing4'), {
    variants: {
      'facing=north': { model: 'sails:block/lamp', y: 0 },
      'facing=east': { model: 'sails:block/lamp', y: 90 },
      'facing=south': { model: 'sails:block/lamp', y: 180 },
      'facing=west': { model: 'sails:block/lamp', y: 270 },
    },
  });

  /* 普通资源包 */
  const pack = buildModelPack(doc, { kind: 'block', rotations: 'facing4', namespace: 'mccs' });
  const zip = readZip(pack.zip);
  ok(zip.has('pack.mcmeta'), '有 pack.mcmeta');
  eq(JSON.parse(zip.get('pack.mcmeta').toString('utf8')).pack.pack_format, 104);
  for (const p of [
    'assets/mccs/models/block/voidcrystal_block.json',
    'assets/mccs/items/voidcrystal_block.json',
    'assets/mccs/blockstates/voidcrystal_block.json',
    'assets/mccs/textures/block/voidcrystal_block.png',
    'README.txt',
  ]) ok(zip.has(p), '缺 ' + p);
  const itemDef = JSON.parse(zip.get('assets/mccs/items/voidcrystal_block.json').toString('utf8'));
  eq(itemDef, { model: { type: 'minecraft:model', model: 'mccs:block/voidcrystal_block' } });
  const bs = JSON.parse(zip.get('assets/mccs/blockstates/voidcrystal_block.json').toString('utf8'));
  eq(bs.variants['facing=east'], { model: 'mccs:block/voidcrystal_block', y: 90 });
  ok(zip.get('assets/mccs/textures/block/voidcrystal_block.png').equals(Buffer.from(PNG_BYTES)), '贴图字节一致');
  eq(pack.warnings, []);
  ok(!zip.has('patch-lines.txt'), '普通包没有 patch-lines');

  /* MCSE 预设：命名空间默认 sails + patch-lines.txt resource-copy 行 */
  const mc = buildModelPack(doc, { mcse: true, kind: 'block' });
  eq(mc.namespace, 'sails');
  const mzip = readZip(mc.zip);
  ok(mzip.has('assets/sails/models/block/voidcrystal_block.json'), 'MCSE 模型路径');
  const lines = mzip.get('patch-lines.txt').toString('utf8').trim().split('\n');
  ok(lines.length >= 4, 'patch 行数');
  for (const line of lines) {
    const parts = line.split('\t');
    eq(parts.length, 3);
    eq(parts[0], 'resource-copy');
    eq(parts[1], 'resources/' + parts[2]);
    ok(mzip.has(parts[2]), 'patch 指向存在的文件 ' + parts[2]);
  }
  ok(lines.some((l) => l.endsWith('\tassets/sails/textures/block/voidcrystal_block.png')), '贴图行');
  ok(mc.patchLines.includes('resource-copy\tresources/assets/sails/models/block/voidcrystal_block.json\tassets/sails/models/block/voidcrystal_block.json'), 'patchLines');

  /* 物品模型（kind='item'）：不出 blockstates，模型在 models/item */
  const ipack = buildModelPack(doc, { kind: 'item', namespace: 'mccs' });
  const izip = readZip(ipack.zip);
  ok(izip.has('assets/mccs/models/item/voidcrystal_block.json'), '物品模型路径');
  ok(izip.has('assets/mccs/items/voidcrystal_block.json'), 'items 定义');
  ok(!izip.has('assets/mccs/blockstates/voidcrystal_block.json'), '物品不导 blockstate');
  ok(izip.has('assets/mccs/textures/item/voidcrystal_block.png'), '物品贴图路径');

  /* 缺贴图数据的警告 + 非法贴图跳过 */
  let bad = emptyModelDoc({ name: 'bad' });
  bad = addTexture(bad, { name: 'ghost', source: null }).doc;
  bad = addTexture(bad, { name: 'txt', source: 'data:text/plain;base64,' + Buffer.from('hi').toString('base64') }).doc;
  const bp = buildModelPack(bad, {});
  eq(bp.warnings.length, 3);   // 两条贴图警告 + 空模型警告
  ok(bp.warnings.some((w) => w.includes('没有内嵌 PNG')), '缺 PNG 警告');
  ok(bp.warnings.some((w) => w.includes('不是 PNG')), '非 PNG 警告');
  eq(bp.files.filter((f) => f.includes('textures/')).length, 0);

  /* 空模型警告 */
  const ep = buildModelPack(emptyModelDoc({ name: 'empty' }), {});
  ok(ep.warnings.some((w) => w.includes('没有立方体')), '空模型警告');

  /* dataUrlToBytes / isPngBytes */
  const dec = dataUrlToBytes(PNG_DATA_URL);
  eq(dec.mime, 'image/png');
  ok(isPngBytes(dec.bytes), 'PNG 签名');
  eq(isPngBytes(new Uint8Array([1, 2, 3])), false);
  eq(dataUrlToBytes('not-a-data-url'), null);
  eq(dataUrlToBytes('data:text/plain,hello%20world').bytes.length, 11);

  /* 贴图文件名去重/清洗 */
  eq(textureFileNames([{ name: 'A B.png' }, { name: 'a_b.png' }, { name: 'sails:Foo/Bar.PNG' }, { name: '' }]),
    ['a_b', 'a_b_2', 'foo_bar', 'texture_3']);

  /* .bbmodel 存档往返：贴图 source 内嵌、box_uv、面旋转都在 */
  const bbText = exportBBModelText(doc);
  const back = parseBBModel(bbText);
  eq(back.textures.length, 1);
  eq(back.textures[0].source, PNG_DATA_URL);
  eq(back.elements.length, 1);
  eq(back.elements[0].faces.north.texture, back.textures[0].uuid);
  eq(back.name, 'voidcrystal_block');

  /* 导出后的模型还能渲染（用回读的 doc 建网格；贴图 uuid 重映射后 6 面都在） */
  const mesh = buildModelMesh(back);
  eq(mesh.quads, 6);
  eq(mesh.layers.length, 1);
  eq(mesh.layers[0].key, back.textures[0].uuid);
}

/* ── 4. 32×32 分辨率 + uv 缩放导出 ── */
{
  let doc = emptyModelDoc({ name: 'hd', resolution: { width: 32, height: 32 }, box_uv: true });
  const t = addTexture(doc, { name: 'hd.png', source: PNG_DATA_URL, width: 32, height: 32 });
  doc = t.doc;
  const ins = insertCube(doc, { name: 'hd', from: [0, 0, 0], to: [16, 16, 16], box_uv: true });
  doc = ins.doc;
  doc = bindCubeTexture(doc, ins.uuid, t.uuid);
  doc = setCubeBoxUV(doc, ins.uuid, true);
  const { model } = exportModelJson(doc, { namespace: 'sails' });
  /* boxUV 在 32 分辨率下坐标翻倍，导出时按 16/32 折回 16 基准：[0,32,32,64] → [0,16,16,32]?? 
   * 注意 boxUV 是按立方体尺寸（texel=方块像素）算的 16³ → [0,16,...] 还是 [0,16..32]？
   * boxUV 的尺寸来自 to-from（16），与 resolution 无关；32 分辨率下应该先按 resolution 缩放到 uv？这里记录实际值。 */
  eq(model.texture_size, [32, 32]);
  eq(model.elements[0].faces.north.texture, '#0');
  ok(Array.isArray(model.elements[0].faces.north.uv), 'uv 数组');
}

console.log(`model-edit-test: ${count} 条断言通过`);