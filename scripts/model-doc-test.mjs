/* ModelDoc（`mccs:model@1`）回归：数据工厂 / box UV / ZYX 旋转 / bbmodel 5.0 & 4.x / java_block 26.4。
 *
 * 纯 node，不依赖浏览器。期望值全部从 Blockbench v5.2.4 官方仓库的代码逐行抄来：
 *   - box UV 六面表：js/outliner/types/cube.js updateUV（east/west/up/down/south/north）
 *   - 旋转：Format.euler_order 默认 'ZYX' → R = Rz·Ry·Rx
 *   - rescale：cube.js getRescalingFactor / updateTransform
 *   - java_block：js/formats/java/java_block.ts compile/parse
 */
//    GitHub@StarsailsClover
import assert from 'node:assert/strict';
import {
  MODEL_FORMAT, MODEL_VERSION, FACE_NAMES, EULER_ORDER,
  newUuid, createModel, createCube, createGroup, createFace, createTexture, createAnimation,
  normalizeModel, normalizeCube, normalizeKeyframe,
  boxUV, applyBoxUV, rotateVec3, rescalingFactor, elementPoint, cubeCorners, cubeBounds, cubeBox,
  outlinerCubes, outlinerGroups,
} from '../src/model/doc.js';
import { BBMODEL_FORMAT_VERSION, parseBBModel, toBBModel } from '../src/model/bbmodel.js';
import { compareVersion, javaCapabilities, toJavaBlockModel, fromJavaBlockModel } from '../src/model/javaModel.js';

const near = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, `${a} ≉ ${b}`);
const nearAll = (a, b, eps = 1e-9) => { assert.equal(a.length, b.length); a.forEach((v, i) => near(v, b[i], eps)); };

/* ── 1. 文档与默认值 ── */
assert.equal(MODEL_FORMAT, 'mccs:model@1');
assert.equal(MODEL_VERSION, 1);
assert.deepEqual([...FACE_NAMES], ['north', 'east', 'south', 'west', 'up', 'down']);
assert.equal(EULER_ORDER, 'ZYX');

const empty = createModel({ name: 'demo' });
assert.equal(empty.format, MODEL_FORMAT);
assert.equal(empty.version, 1);
assert.equal(empty.name, 'demo');
assert.deepEqual(empty.resolution, { width: 16, height: 16 });
assert.equal(empty.model_format, 'java_block');
assert.equal(empty.java_block_version, '26.4');
assert.equal(empty.ambientocclusion, true);
assert.deepEqual(empty.elements, []);
assert.deepEqual(empty.outliner, []);
assert.deepEqual(empty.animations, []);

const cube = createCube({ from: [0, 0, 0], to: [2, 3, 4] });
assert.equal(cube.type, 'cube');
assert.equal(cube.shade, true);
assert.equal(cube.mirror_uv, false);
assert.equal(cube.autouv, 0);
assert.equal(cube.light_emission, 0);
assert.equal(cube.visibility, true);
assert.equal(cube.export, true);
assert.deepEqual(cube.stretch, [1, 1, 1]);
for (const dir of FACE_NAMES) {
  assert.deepEqual(cube.faces[dir], { uv: [0, 0, 0, 0], texture: null, rotation: 0, tint: -1, cullface: null, enabled: true });
}
assert.ok(newUuid() && newUuid() !== newUuid(), 'uuid 唯一');

assert.deepEqual(createFace({ uv: [1, 2, 3, 4], tint: 0, rotation: 90, cullface: 'north', texture: 't1' }),
  { uv: [1, 2, 3, 4], texture: 't1', rotation: 90, tint: 0, cullface: 'north', enabled: true });
assert.equal(createFace({ rotation: -90 }).rotation, 270);

const group = createGroup({ name: 'head', children: [cube.uuid] });
assert.equal(group.type, 'group');
assert.equal(group.shade, true);
assert.equal(group.isOpen, true);
assert.equal(group.export, true);
assert.deepEqual(group.children, [cube.uuid]);

/* normalize 幂等 */
const once = normalizeModel({ elements: [cube], outliner: [group], animations: [createAnimation({ name: 'idle' })] });
const twice = normalizeModel(once);
assert.deepStrictEqual(twice, once);

/* ── 2. box UV：Blockbench cube.js updateUV 的六面表 ── */
/* from [0,0,0] to [2,3,4] → w=2 h=3 d=4 */
const b = { from: [0, 0, 0], to: [2, 3, 4], uv_offset: [0, 0], mirror_uv: false };
assert.deepEqual(boxUV(b), {
  east: [0, 4, 4, 7],
  west: [6, 4, 10, 7],
  up: [6, 4, 4, 0],
  down: [8, 0, 6, 4],
  south: [10, 4, 12, 7],
  north: [4, 4, 6, 7],
});
assert.deepEqual(boxUV({ ...b, uv_offset: [1, 2] }), {
  east: [1, 6, 5, 9],
  west: [7, 6, 11, 9],
  up: [7, 6, 5, 2],
  down: [9, 2, 7, 6],
  south: [11, 6, 13, 9],
  north: [5, 6, 7, 9],
});
/* mirror_uv：每面 from[0] += size[0]、size[0] *= -1，然后 east/west 互换（cube.js 原样） */
assert.deepEqual(boxUV({ ...b, mirror_uv: true }), {
  east: [10, 4, 6, 7],
  west: [4, 4, 0, 7],
  up: [4, 4, 6, 0],
  down: [6, 0, 8, 4],
  south: [12, 4, 10, 7],
  north: [6, 4, 4, 7],
});
/* 尺寸向下取整（Math.floor(to - from + 1e-7)） */
const frac = boxUV({ from: [0, 0, 0], to: [2.9, 3.2, 4.99], uv_offset: [0, 0], mirror_uv: false });
assert.deepEqual(frac.east, [0, 4, 4, 7], 'w=2 h=3 d=4');
const uvCube = createCube({ from: [0, 0, 0], to: [1, 1, 1], box_uv: true });
const applied = applyBoxUV(uvCube);
assert.equal(applied, uvCube);
assert.deepEqual(uvCube.faces.up.uv, [2, 1, 1, 0]);
assert.deepEqual(uvCube.faces.down.uv, [3, 0, 2, 1]);
assert.deepEqual(uvCube.faces.east.uv, [0, 1, 1, 2]);

/* ── 3. ZYX 旋转（R = Rz·Ry·Rx）── */
const r1 = (v, rot) => rotateVec3(v, rot).map((n) => Math.round(n * 1e9) / 1e9 + 0);
assert.deepEqual(r1([1, 0, 0], [0, 0, 90]), [0, 1, 0], '绕 Z +90°：X→Y');
assert.deepEqual(r1([0, 1, 0], [90, 0, 0]), [0, 0, 1], '绕 X +90°：Y→Z');
assert.deepEqual(r1([0, 0, 1], [0, 90, 0]), [1, 0, 0], '绕 Y +90°：Z→X');
assert.deepEqual(r1([0, 1, 0], [0, 90, 0]), [0, 1, 0], '绕 Y 不动 Y 轴');
/* 顺序证据：[0,0,1] 先绕 X(90°) 得 (0,-1,0)，再绕 Y(90°) 仍是 (0,-1,0)；
 * 若按 XYZ（先 Y 后 X）会得到 (1,0,0)。 */
assert.deepEqual(r1([0, 0, 1], [90, 90, 0]), [0, -1, 0], 'ZYX：先 X 后 Y');
assert.deepEqual(r1([1, 0, 0], [90, 0, 90]), [0, 1, 0], 'Rx 不动 X，Rz(90) 把 X 转到 Y');
assert.deepEqual(r1([0, 0, 1], [90, 0, 90]), [1, 0, 0], 'Rx 后变 (0,-1,0)，Rz 后变 (1,0,0)');
assert.deepEqual(rotateVec3([3, 4, 5], [0, 0, 0]), [3, 4, 5]);

/* rescale：45° → √2 */
near(rescalingFactor(45), Math.SQRT2);
near(rescalingFactor(-45), Math.SQRT2);
near(rescalingFactor(0), 1);
near(rescalingFactor(60), 1 / Math.cos(Math.PI / 6), 1e-9);
assert.equal(rescalingFactor(60), rescalingFactor(30));

/* 斜放 45° + rescale：origin [1,1,1] 处 [2,2,2] 盒子的 x+ 面中心落在 (2,1,0) */
const tilted = createCube({ from: [0, 0, 0], to: [2, 2, 2], origin: [1, 1, 1], rotation: [0, 45, 0], rescale: true });
const pt = elementPoint(tilted, [2, 1, 1]);
nearAll(pt, [2, 1, 0], 1e-9);
const tiltedNoRescale = { ...tilted, rescale: false };
nearAll(elementPoint(tiltedNoRescale, [2, 1, 1]), [1 + Math.SQRT1_2, 1, 1 - Math.SQRT1_2], 1e-9);

/* inflate / stretch */
assert.deepEqual(cubeBox({ from: [0, 0, 0], to: [2, 2, 2], inflate: 1, stretch: [1, 1, 1] }),
  { from: [-1, -1, -1], to: [3, 3, 3] });
assert.deepEqual(cubeBox({ from: [0, 0, 0], to: [2, 2, 2], inflate: 0.5, stretch: [2, 1, 0.5] }),
  { from: [-2, -0.5, 0.25], to: [4, 2.5, 1.75] });
assert.deepEqual(cubeBox({ from: [4, 4, 4], to: [6, 6, 6], inflate: 0.25, stretch: [1, 1, 1] }),
  { from: [3.75, 3.75, 3.75], to: [6.25, 6.25, 6.25] }, 'inflate 向四周均匀外胀');
assert.deepEqual(cubeBox({ from: [0, 0, 0], to: [4, 4, 4], inflate: 0, stretch: [1, 1, 2] }),
  { from: [0, 0, -2], to: [4, 4, 6] }, 'stretch 以盒子中心为锚');

/* 8 角点与包围盒 */
const cube8 = createCube({ from: [0, 0, 0], to: [2, 3, 4] });
const corners = cubeCorners(cube8);
assert.equal(corners.length, 8);
assert.deepEqual(corners[0], [0, 0, 0]);
assert.deepEqual(corners[6], [2, 3, 4]);
assert.deepEqual(cubeBounds(cube8), { min: [0, 0, 0], max: [2, 3, 4] });
const rotBounds = cubeBounds(createCube({ from: [0, 0, 0], to: [2, 2, 2], origin: [1, 1, 1], rotation: [0, 45, 0] }));
near(rotBounds.max[0], 1 + Math.SQRT2, 1e-9);

/* 大纲遍历 */
const c1 = createCube({ name: 'a' });
const c2 = createCube({ name: 'b' });
const c3 = createCube({ name: 'c' });
const g1 = createGroup({ name: 'g1', children: [c1.uuid, { ...createGroup({ name: 'g2' }), children: [c2.uuid] }] });
const treeDoc = createModel({ elements: [c1, c2, c3], outliner: [g1, c3.uuid, 'missing-uuid'] });
assert.deepEqual(outlinerCubes(treeDoc).map((el) => el.name), ['a', 'b', 'c']);
assert.deepEqual(outlinerGroups(treeDoc).map((g) => g.name), ['g1', 'g2']);

/* ── 4. bbmodel 5.0 往返 ── */
const TEX0 = '11111111-1111-4111-8111-111111111111';
const TEX1 = '22222222-2222-4222-8222-222222222222';
const BONE = '33333333-3333-4333-8333-333333333333';
const doc = normalizeModel({
  name: 'model',
  model_format: 'java_block',
  resolution: { width: 32, height: 16 },
  box_uv: true,
  textures: [
    { uuid: TEX0, id: '0', name: 'base.png', source: 'data:image/png;base64,AAAA', width: 32, height: 16 },
    { uuid: TEX1, id: 'skin', name: 'skin.png', source: null, width: 32, height: 16, path: 'block/skin' },
  ],
  elements: [
    {
      uuid: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', name: 'post', box_uv: true,
      from: [0, 0, 0], to: [4, 6, 4], origin: [2, 3, 2], rotation: [0, 22.5, 0], rescale: true,
      mirror_uv: true, uv_offset: [1, 2], inflate: 0.25, stretch: [1, 1, 1.5],
      shade: false, light_emission: 7, shade_direction_override: 'up',
      autouv: 0, color: 3,
      faces: {
        north: { uv: [0, 0, 4, 4], texture: TEX0, rotation: 90, tint: -1, cullface: 'north', enabled: true },
        east: { uv: [4, 0, 8, 4], texture: TEX0, rotation: 0, tint: 1, cullface: null, enabled: true },
        south: { uv: [8, 0, 12, 4], texture: TEX1, rotation: 180, tint: -1, cullface: null, enabled: false },
        west: { uv: [0, 0, 0, 0], texture: null, rotation: 0, tint: -1, cullface: null, enabled: true },
      },
    },
    {
      uuid: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', name: 'cube',
      from: [-1, 0, -1], to: [1, 1, 1],
      faces: { up: { uv: [0, 0, 2, 2], texture: TEX1 } },
    },
  ],
  outliner: [
    {
      uuid: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', name: 'root', origin: [0, 0, 0], rotation: [0, 0, 0],
      shade: true, mirror_uv: false, isOpen: false,
      children: ['aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', {
        uuid: BONE, name: 'head', origin: [0, 4, 0], rotation: [0, 0, 0], visibility: true, export: true,
        children: ['bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'],
      }],
    },
  ],
  animations: [
    {
      uuid: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd', name: 'idle', loop: 'loop', override: true, length: 2, snapping: 24,
      animators: {
        [BONE]: {
          name: 'head',
          keyframes: [
            { uuid: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', channel: 'rotation', time: 0, color: -1, interpolation: 'linear', uniform: false, data_points: [{ x: 0, y: 0, z: 0 }] },
            { uuid: 'ffffffff-ffff-4fff-8fff-ffffffffffff', channel: 'scale', time: 1, color: 2, interpolation: 'bezier', uniform: true, data_points: [{ x: 1, y: 1, z: 1 }, { x: 1.2, y: 1.2, z: 1.2 }] },
            { uuid: '99999999-9999-4999-8999-999999999999', channel: 'position', time: 2, color: -1, interpolation: 'step', uniform: false, data_points: [{ x: 0, y: 0.5, z: 0 }] },
          ],
        },
      },
    },
  ],
});
const bb = toBBModel(doc);
assert.equal(BBMODEL_FORMAT_VERSION, '5.0');
assert.deepEqual(bb.meta, { format_version: '5.0', model_format: 'java_block', box_uv: true });
assert.deepEqual(bb.resolution, { width: 32, height: 16 });
/* 5.0：组属性在 groups[]，outliner 只有 {uuid,isOpen,children} */
assert.equal(bb.groups.length, 2);
assert.deepEqual(bb.groups.map((g) => g.name), ['root', 'head']);
assert.deepEqual(bb.outliner, [{
  uuid: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', isOpen: false,
  children: ['aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', {
    uuid: BONE, isOpen: true, children: ['bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'],
  }],
}]);
/* 面存的是贴图下标；默认字段不写 */
const bbCube0 = bb.elements[0];
assert.equal(bbCube0.faces.north.texture, 0);
assert.equal(bbCube0.faces.south.texture, 1);
assert.equal(bbCube0.faces.south.enabled, false);
assert.equal(bbCube0.faces.west.texture, null);
assert.equal(bbCube0.faces.east.tint, 1);
assert.equal(bbCube0.faces.north.cullface, 'north');
assert.equal(bbCube0.shade, false);
assert.equal(bbCube0.light_emission, 7);
assert.equal(bbCube0.shade_direction_override, 'up');
assert.equal(bbCube0.rotation[1], 22.5);
assert.equal(bbCube0.rescale, true);
assert.equal(bbCube0.inflate, 0.25);
assert.equal(bbCube0.mirror_uv, true);
assert.deepEqual(bbCube0.uv_offset, [1, 2]);
assert.deepEqual(bbCube0.stretch, [1, 1, 1.5]);
assert.equal('visibility' in bbCube0, false, '默认字段不写');
const bbCube1 = bb.elements[1];
assert.equal('rotation' in bbCube1, false);
assert.equal('name' in bbCube1, false, 'cube 默认名不写');
assert.equal(bbCube1.origin.length, 3);
assert.equal(bb.animations[0].animators[BONE].name, 'head');
assert.equal(bb.animations[0].animators[BONE].keyframes[1].bezier_linked, true);

const back = parseBBModel(JSON.parse(JSON.stringify(bb)));
assert.deepStrictEqual(back, doc, 'bbmodel 5.0 往返应逐字段相等');
/* 再转一次得到同一个 bbmodel（幂等） */
assert.deepStrictEqual(toBBModel(back), bb);

/* bbmodel 4.x：组属性内联在 outliner，没有 groups[] */
const legacy = {
  meta: { format_version: '4.10', model_format: 'java_block', box_uv: false },
  resolution: { width: 16, height: 16 },
  textures: [],
  elements: [{ type: 'cube', uuid: 'c1', name: 'bar', from: [0, 0, 0], to: [16, 1, 16], origin: [8, 0, 8],
    faces: { up: { uv: [0, 0, 16, 16], texture: null }, down: { uv: [0, 0, 0, 0], texture: null } } }],
  outliner: [{ name: 'legacy', origin: [0, 0, 0], rotation: [0, 0, 0], color: 0, uuid: 'g1', children: ['c1'] }],
};
const doc4 = parseBBModel(legacy);
assert.equal(doc4.name, 'model');
assert.equal(doc4.outliner[0].name, 'legacy');
assert.equal(doc4.elements[0].name, 'bar');
assert.deepEqual(doc4.outliner[0].children, ['c1']);
assert.equal(doc4.elements[0].faces.up.uv[2], 16);

/* 大纲里没挂到的立方体会被补到根上 */
const orphanDoc = parseBBModel({ meta: { format_version: '5.0', model_format: 'free' }, elements: [{ uuid: 'x1', from: [0, 0, 0], to: [1, 1, 1] }], outliner: [] });
assert.deepEqual(orphanDoc.outliner, ['x1']);

/* 贴图下标越界 → 面贴图置空，不崩 */
const badIdx = parseBBModel({ meta: { format_version: '5.0', model_format: 'free' }, textures: [], elements: [{ uuid: 'z', from: [0, 0, 0], to: [1, 1, 1], faces: { up: { uv: [0, 0, 1, 1], texture: 3 } } }], outliner: ['z'] });
assert.equal(badIdx.elements[0].faces.up.texture, null);

/* 动画默认值 */
assert.equal(normalizeKeyframe({}).interpolation, 'linear');
assert.equal(normalizeKeyframe({}).channel, 'rotation');
assert.equal(normalizeKeyframe({}).data_points.length, 1);
assert.equal(normalizeKeyframe({ interpolation: 'bezier' }).bezier_linked, true);
assert.equal(normalizeKeyframe({ interpolation: 'bezier' }).bezier_left_time[0], -0.1);
assert.equal(normalizeKeyframe({ channel: 'effect' }).channel, 'rotation');

/* ── 5. Java 方块模型（26.4 口径）── */
assert.equal(compareVersion('26.4', '26.3'), 1);
assert.equal(compareVersion('1.21.11', '1.21.4'), 1);
assert.equal(compareVersion('26.3', '26.3'), 0);
assert.equal(javaCapabilities('26.4').shadeDirectionOverride, true);
assert.equal(javaCapabilities('26.4').rotationLimit, false);
assert.equal(javaCapabilities('1.21.4').shadeDirectionOverride, false);
assert.equal(javaCapabilities('1.21.4').rotationLimit, true);

const jdoc = createModel({
  name: 'lamp', model_format: 'java_block', resolution: { width: 32, height: 32 }, java_block_version: '26.4',
  textures: [
    { uuid: TEX0, id: '0', name: 'lamp.png', path: 'mccs:block/lamp' },
    { uuid: TEX1, id: 'glow', name: 'glow.png', path: 'mccs:block/lamp_glow' },
    { uuid: 'unused', id: 'unused', name: 'unused.png', path: 'mccs:block/unused' },
  ],
  elements: [
    {
      uuid: 'el1', name: 'body', from: [1, 0, 1], to: [15, 12, 15], inflate: 1, light_emission: 9,
      faces: {
        north: { uv: [0, 0, 16, 16], texture: TEX0, rotation: 90, tint: 1, cullface: 'north' },
        south: { uv: [0, 16, 16, 32], texture: TEX0 },
        up: { uv: [0, 0, 16, 16], texture: TEX1 },
        down: { uv: [0, 0, 16, 16], texture: null },
      },
    },
    {
      uuid: 'el2', name: 'arm', from: [-2, 8, 6], to: [18, 12, 10], origin: [8, 8, 8], rotation: [22.5, 30, 0],
      faces: { east: { uv: [16, 16, 24, 24], texture: TEX0 } },
    },
    {
      uuid: 'el3', name: 'skinny', from: [4, 0, 4], to: [12, 16, 12], origin: [8, 0, 8], rotation: [0, 45, 0],
      faces: { east: { uv: [0, 0, 8, 8], texture: TEX0 } },
    },
    {
      uuid: 'el4', name: 'hollow', from: [0, 0, 0], to: [1, 1, 1], shade: false,
      faces: { west: { uv: [0, 0, 8, 8], texture: TEX0 } },
    },
  ],
});
jdoc.outliner = ['el1', 'el2', 'el3', 'el4'];
const java = toJavaBlockModel(jdoc);
assert.equal(java.format_version, '26.4');
assert.deepEqual(java.texture_size, [32, 32]);
assert.deepEqual(Object.keys(java.textures), ['0', 'glow'], '只列被引用的贴图');
assert.equal(java.textures['0'], 'mccs:block/lamp');
assert.equal(java.elements.length, 4);

const jb = java.elements[0];
assert.equal(jb.name, 'body');
assert.deepEqual(jb.from, [0, -1, 0], 'inflate 烘焙进 from/to');
assert.deepEqual(jb.to, [16, 13, 16]);
assert.equal(jb.light_emission, 9);
assert.equal('shade' in jb, false);
/* uv：16/32 → ×0.5；rotation/tintindex/cullface 透传 */
assert.deepEqual(jb.faces.north, { uv: [0, 0, 8, 8], rotation: 90, texture: '#0', cullface: 'north', tintindex: 1 });
assert.deepEqual(jb.faces.south, { uv: [0, 8, 8, 16], texture: '#0' });
assert.deepEqual(jb.faces.up, { uv: [0, 0, 8, 8], texture: '#glow' });
assert.equal('down' in jb.faces, false, '没挂贴图的面不写');

/* 26.4 新旋转：多轴写 x/y/z */
const ja = java.elements[1];
assert.deepEqual(ja.rotation, { x: 22.5, y: 30, z: 0, origin: [8, 8, 8] });
/* 单轴 45° 仍走 angle/axis（Blockbench：多轴或 |angle|>45 才用新格式） */
assert.deepEqual(java.elements[2].rotation, { angle: 45, axis: 'y', origin: [8, 0, 8] });
/* 26.4：shade:false 但没写 shade_direction_override → 不输出 shade，也不输出 override（Blockbench 行为） */
assert.equal('shade' in java.elements[3], false);
assert.equal('shade_direction_override' in java.elements[3], false);
/* 26.3 之前：shade:false 直接写 */
const javaOld = toJavaBlockModel({ ...jdoc, java_block_version: '1.21.4' });
assert.equal(javaOld.format_version, '1.21.4');
assert.equal(javaOld.elements[3].shade, false);
assert.equal(javaOld.elements.length, 4);
/* 1.21.4：多轴旋转被压成单轴（Blockbench rotation_limit） */
assert.deepEqual(javaOld.elements[1].rotation, { angle: 22.5, axis: 'x', origin: [8, 8, 8] });
/* 26.4：shade_direction_override 透传 */
const sdDoc = createModel({ textures: [{ uuid: TEX0, id: '0', name: 't.png', path: 'block/t' }],
  elements: [{ uuid: 'sd1', from: [0, 0, 0], to: [1, 1, 1], shade: false, shade_direction_override: 'up',
    faces: { north: { uv: [0, 0, 16, 16], texture: TEX0 } } }] });
sdDoc.outliner = ['sd1'];
const sdJava = toJavaBlockModel(sdDoc);
assert.equal(sdJava.elements[0].shade_direction_override, 'up');
assert.equal('shade' in sdJava.elements[0], false);
/* 一个带贴图的面都没有的立方体整个不导出 */
const blank = createModel({ elements: [{ uuid: 'blank', from: [0, 0, 0], to: [1, 1, 1], faces: { north: { texture: null } } }] });
blank.outliner = ['blank'];
assert.equal(toJavaBlockModel(blank).elements, undefined);
assert.equal('textures' in toJavaBlockModel(blank), false, '没贴图没立方体：不写空的 textures');

/* enabled:false 的面不写 uv（Blockbench compile：只写 texture/rotation/cullface/tintindex） */
const disDoc = createModel({ textures: [{ uuid: TEX0, id: '0', name: 't.png', path: 'block/t' }],
  elements: [{ uuid: 'd1', from: [0, 0, 0], to: [1, 1, 1], faces: { up: { uv: [0, 0, 8, 8], texture: TEX0, enabled: false } } }] });
disDoc.outliner = ['d1'];
assert.deepEqual(toJavaBlockModel(disDoc).elements[0].faces.up, { texture: '#0' });

/* Java → doc */
const jd = fromJavaBlockModel(JSON.parse(JSON.stringify(java)));
assert.equal(jd.java_block_version, '26.4');
assert.equal(jd.resolution.width, 32);
assert.deepEqual(jd.textures.map((t) => t.id), ['0', 'glow']);
assert.equal(jd.elements.length, 4);
const jde1 = jd.elements[0];
assert.deepEqual(jde1.faces.north.uv, [0, 0, 16, 16], 'uv ×32/16 还原成像素');
assert.equal(jde1.faces.north.texture, jd.textures[0].uuid);
assert.equal(jde1.faces.north.cullface, 'north');
assert.equal(jde1.faces.north.tint, 1);
assert.equal(jde1.faces.north.rotation, 90);
assert.deepEqual(jde1.from, [0, -1, 0], '导入不拆 inflate');
assert.equal(jde1.light_emission, 9);
assert.deepEqual(jd.elements[1].rotation, [22.5, 30, 0]);
assert.deepEqual(jd.elements[1].origin, [8, 8, 8]);
assert.deepEqual(jd.outliner, jd.elements.map((e) => e.uuid));
/* doc → Java 再导一次应逐字段一致 */
assert.deepStrictEqual(toJavaBlockModel(jd), java, 'java_block 26.4 往返');
/* 老格式：shade:false 导入 → shade_direction_override:up（26.3+ 语义） */
const jdOld = fromJavaBlockModel(JSON.parse(JSON.stringify(javaOld)));
assert.equal(jdOld.elements[3].shade_direction_override, 'up');
assert.equal(toJavaBlockModel(jdOld, { formatVersion: '26.4' }).elements[3].shade_direction_override, 'up');
assert.equal(toJavaBlockModel(jdOld).elements[3].shade, false, '按 1.21.4 导出时仍写 shade:false');

/* `#missing` / 缺贴图引用：建占位贴图不丢引用 */
const jm = fromJavaBlockModel({
  format_version: '26.4', textures: { base: 'block/base' },
  elements: [{ from: [0, 0, 0], to: [16, 16, 16], faces: {
    north: { uv: [0, 0, 16, 16], texture: '#base' },
    east: { uv: [0, 0, 16, 16], texture: '#other' },
    south: { uv: [0, 0, 16, 16], texture: '#missing' },
  } }],
});
assert.deepEqual(jm.textures.map((t) => t.id), ['base', 'other']);
assert.equal(jm.elements[0].faces.east.texture, jm.textures[1].uuid);
assert.equal(jm.elements[0].faces.south.texture, null);
/* 没写 uv 的面（autouv）→ 零矩形 */
const jm2 = fromJavaBlockModel({ format_version: '26.4', textures: { base: 'block/base' }, elements: [{ from: [0, 0, 0], to: [1, 1, 1], faces: { north: { texture: '#base' } } }] });
assert.deepEqual(jm2.elements[0].faces.north.uv, [0, 0, 0, 0]);
/* parent / display / credit 透传 */
const jp = fromJavaBlockModel({ format_version: '26.4', parent: 'minecraft:block/block', credit: 'x', ambientocclusion: false,
  display: { gui: { rotation: [30, 45, 0], translation: [0, 0, 0], scale: [0.625, 0.625, 0.625] } }, textures: { particle: 'block/stone' } });
const jpo = toJavaBlockModel(jp);
assert.equal(jpo.parent, 'minecraft:block/block');
assert.equal(jpo.credit, 'x');
assert.equal(jpo.ambientocclusion, false);
assert.deepEqual(jpo.display, { gui: { rotation: [30, 45, 0], scale: [0.625, 0.625, 0.625] } });
assert.deepEqual(jp.display, { gui: { rotation: [30, 45, 0], translation: [0, 0, 0], scale: [0.625, 0.625, 0.625] } }, '读入时原样保留');
assert.deepEqual(jpo.textures, { particle: 'block/stone' }, '无立方体 + 有 parent：粒子贴图保留');

/* face uv 换算带分辨率：32×16 时 u 减半 v 不变；resolution 非 16×16 必须写 texture_size */
const resDoc = createModel({ resolution: { width: 32, height: 16 }, textures: [{ uuid: TEX0, id: '0', name: 't.png', path: 'block/t' }],
  elements: [{ uuid: 'r1', from: [0, 0, 0], to: [16, 16, 16], faces: { north: { uv: [0, 0, 32, 16], texture: TEX0 } } }] });
resDoc.outliner = ['r1'];
const resJava = toJavaBlockModel(resDoc);
assert.deepEqual(resJava.elements[0].faces.north.uv, [0, 0, 16, 16]);
assert.deepEqual(resJava.texture_size, [32, 16]);
/* 16×16 的模型不写 texture_size */
assert.deepEqual(java.texture_size, [32, 32]);
const smallJava = toJavaBlockModel(createModel({ textures: jdoc.textures, elements: [jdoc.elements[0]], outliner: ['el1'] }));
assert.equal('texture_size' in smallJava, false);

console.log('model doc: defaults / box UV / ZYX 旋转 / rescale / bbmodel 5.0+4.x / java_block 26.4 往返 通过');