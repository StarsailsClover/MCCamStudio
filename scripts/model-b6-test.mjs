/* ModelStudio B6 纯逻辑回归（node）：
 *   - display.js：fit_to_frame 归一化/导出（Java 口径不写，includeFitToFrame 保留）、resetDisplayChannel、
 *     on_shelf 默认忽略 translation.y、displayAreaPoint；
 *   - displayPresets.js：五套 Blockbench v5.2.4 原版预设值、单槽/全部槽应用、缺槽报错、枢轴重置、保留 mirror/fit；
 *   - displayScene.js：10 槽相机换算、GUI 正交与 ±3.2001 裁切、player/armor_stand/monitor/block/frame/flower_pot/shelf 的 display_area、
 *     场景网格与参考物构建、fitMeshToFrame 等比居中到 GUI 框；
 *   - mesh.js：buildModelMesh 传 displayArea 与不传的旧行为兼容、缓存 key 区分 area。 */
//    GitHub@StarsailsClover
import assert from 'node:assert/strict';
import { createModel, createCube } from '../src/model/doc.js';
import {
  DISPLAY_SLOTS, normalizeDisplaySlot, exportDisplaySlot, exportDisplay, patchDisplay, getDisplaySlot,
  isDefaultDisplaySlot, resetDisplayChannel, displayTransform, displayAreaPoint,
} from '../src/model/display.js';
import {
  DISPLAY_PRESETS, getDisplayPreset, displayPresetSlots, displayPresetHasSlot, applyDisplayPreset,
} from '../src/model/displayPresets.js';
import {
  DISPLAY_SCENE_DEFS, getDisplayScene, displayAreaFor, displayCameraFromScene, defaultDisplayRef,
  isDisplayCameraLocked, buildDisplayReference, buildDisplaySceneMeshes, fitMeshToFrame, GUI_CLIP_RECT,
  displayFovFromFocalLength, DISPLAY_DEFAULT_FOV, optimalFirstpersonFocalLength, optimalFirstpersonFov,
} from '../src/model/displayScene.js';
import { buildModelMesh, buildModelMeshCached } from '../src/model/mesh.js';
import { modelCamera, projectPoint } from '../src/model/render.js';

let count = 0;
const ok = (c, msg) => { assert.ok(c, msg); count++; };
const eq = (a, b, msg) => { assert.deepEqual(a, b, msg); count++; };
const near = (a, b, eps = 1e-5, msg = '') => { assert.ok(Math.abs(a - b) <= eps, `${msg} ${a} ≉ ${b}`); count++; };
const nearAll = (a, b, eps = 1e-5, msg = '') => { assert.equal(a.length, b.length); a.forEach((v, i) => near(v, b[i], eps, msg)); };

function cubeDoc(display = {}) {
  const c = createCube({ uuid: 'c1', name: 'cube', from: [4, 4, 4], to: [12, 12, 12], faces: {} });
  return createModel({ name: 'b6', resolution: { width: 16, height: 16 }, elements: [c], outliner: ['c1'], display });
}

/* ── 1. fit_to_frame / 通道重置 / on_shelf 顶对齐 ── */
{
  const s = normalizeDisplaySlot({ fit_to_frame: true });
  eq(s.fit_to_frame, true);
  ok(isDefaultDisplaySlot({ fit_to_frame: true }) === false, 'fit_to_frame=true 不是默认槽');
  eq(exportDisplaySlot({ rotation: [10, 0, 0], fit_to_frame: true }), { rotation: [10, 0, 0] }, 'Java/bbmodel 口径不写 fit_to_frame');
  eq(exportDisplaySlot({ rotation: [10, 0, 0], fit_to_frame: true }, { includeFitToFrame: true }), { rotation: [10, 0, 0], fit_to_frame: true });
  eq(exportDisplay({ gui: { rotation: [30, 225, 0], scale: [0.625, 0.625, 0.625], fit_to_frame: true } }, { includeFitToFrame: true }).gui.fit_to_frame, true);

  let d = patchDisplay({}, 'gui', { rotation: [30, 225, 0], scale: [0.625, 0.625, 0.625], fit_to_frame: true });
  eq(getDisplaySlot(d, 'gui').fit_to_frame, true, 'patchDisplay 内部保留 fit_to_frame');
  eq(getDisplaySlot(d, 'gui').rotation, [30, 225, 0]);
  d = resetDisplayChannel(d, 'gui', 'fit_to_frame');
  eq(getDisplaySlot(d, 'gui').fit_to_frame, false);
  ok(!d.gui || d.gui.fit_to_frame === undefined, '重置后 fit 字段不再写出');

  d = patchDisplay({}, 'ground', { rotation: [1, 2, 3], translation: [4, 5, 6], scale: [-2, 3, 4], rotation_pivot: [1, 0, 0], scale_pivot: [0, 2, 0] });
  ok(getDisplaySlot(d, 'ground').mirror[0] === true && getDisplaySlot(d, 'ground').scale[0] === 2, '负 scale→mirror');
  d = resetDisplayChannel(d, 'ground', 'rotation');
  eq(getDisplaySlot(d, 'ground').rotation, [0, 0, 0]);
  eq(getDisplaySlot(d, 'ground').translation, [4, 5, 6], '重置单通道不影响其他通道');
  d = resetDisplayChannel(d, 'ground', 'scale');
  eq(getDisplaySlot(d, 'ground').scale, [1, 1, 1]);
  eq(getDisplaySlot(d, 'ground').mirror, [false, false, false], '重置 scale 清 mirror');
  d = resetDisplayChannel(d, 'ground', 'rotation_pivot');
  eq(getDisplaySlot(d, 'ground').rotation_pivot, [0, 0, 0]);
  d = resetDisplayChannel(d, 'ground', 'scale_pivot');
  eq(getDisplaySlot(d, 'ground').scale_pivot, [0, 0, 0]);

  /* on_shelf 默认忽略 translation.y；shelfAlignBottom=true 时生效 */
  const tr = displayTransform('on_shelf', { rotation: [0, 180, 0], translation: [0, 9, 0], scale: [1, 1, 1] });
  const p0 = tr.apply([8, 0, 8]);
  nearAll(p0, [8, 0, 8], 1e-5, 'on_shelf 顶对齐忽略 y 平移');
  const tr2 = displayTransform('on_shelf', { rotation: [0, 180, 0], translation: [0, 9, 0], scale: [1, 1, 1] }, [8, 8, 8], { shelfAlignBottom: true });
  near(tr2.apply([8, 0, 8])[1], 9, 1e-5, 'shelfAlignBottom 时 y 平移生效');
}

/* ── 2. displayAreaPoint 基础数学 ── */
{
  const area = { pos: [8, 4, 8], rot: [0, 0, 0], scale: [1, 1, 1] };
  nearAll(displayAreaPoint([8, 8, 8], area), [8, 4, 8], 1e-5, '中心点映射到 area.pos');
  nearAll(displayAreaPoint([16, 8, 8], area), [16, 4, 8], 1e-5, 'x+8 → pos.x+8');
  const sc = { pos: [8, 7.75, 12], rot: [0, 180, 0], scale: [0.25, 0.25, 0.25] };
  nearAll(displayAreaPoint([16, 8, 8], sc), [6, 7.75, 12], 1e-5, 'scale .25 + rotY 180');
  nearAll(displayAreaPoint([8, 8, 16], sc), [8, 7.75, 10], 1e-5, 'z+8 旋转 180 后在后面');
  const rotX = { pos: [6, 12, -2], rot: [-90, 0, 0], scale: [1, 1, 1] };
  /* Rx(-90): (x, y, z) → (x, z, -y) */
  nearAll(displayAreaPoint([8, 8, 10], rotX), [6, 14, -2], 1e-5, 'armor stand third R Rx(-90)');
}

/* ── 3. 五套原版预设数值与 apply 语义 ── */
{
  eq(DISPLAY_PRESETS.map((p) => p.id), ['item', 'block', 'handheld', 'rod', 'armor_stand']);
  eq(displayPresetSlots('item'), ['thirdperson_righthand', 'thirdperson_lefthand', 'firstperson_righthand', 'firstperson_lefthand', 'ground', 'head', 'fixed', 'on_shelf']);
  eq(displayPresetSlots('block').length, 9);
  eq(displayPresetSlots('handheld'), ['thirdperson_righthand', 'thirdperson_lefthand', 'firstperson_righthand', 'firstperson_lefthand']);
  eq(displayPresetSlots('rod'), ['thirdperson_righthand', 'thirdperson_lefthand', 'firstperson_righthand', 'firstperson_lefthand']);
  eq(displayPresetSlots('armor_stand'), ['thirdperson_righthand', 'thirdperson_lefthand', 'head']);
  ok(displayPresetHasSlot('block', 'gui') && !displayPresetHasSlot('rod', 'gui'));
  eq(getDisplayPreset('nope'), null);

  /* item → fixed / ground / head / firstperson */
  let r = applyDisplayPreset({}, 'item', { slotId: 'fixed' });
  eq(r.error, null); eq(r.applied, 1);
  eq(getDisplaySlot(r.display, 'fixed').rotation, [0, 180, 0]);
  r = applyDisplayPreset(r.display, 'item', { slotId: 'ground' });
  eq(getDisplaySlot(r.display, 'ground').translation, [0, 2, 0]);
  eq(getDisplaySlot(r.display, 'ground').scale, [0.5, 0.5, 0.5]);
  r = applyDisplayPreset(r.display, 'item', { slotId: 'head' });
  eq(getDisplaySlot(r.display, 'head').translation, [0, 13, 7]);
  eq(getDisplaySlot(r.display, 'head').rotation, [0, 180, 0]);
  r = applyDisplayPreset(r.display, 'item', { slotId: 'firstperson_righthand' });
  eq(getDisplaySlot(r.display, 'firstperson_righthand').rotation, [0, -90, 25]);
  eq(getDisplaySlot(r.display, 'firstperson_righthand').translation, [1.13, 3.2, 1.13]);
  eq(getDisplaySlot(r.display, 'firstperson_righthand').scale, [0.68, 0.68, 0.68]);
  ok(r.display.ground && r.display.fixed && r.display.head, '逐槽应用保留其他槽');

  /* block → gui / ground / third / first */
  r = applyDisplayPreset({}, 'block', { slotId: 'gui' });
  eq(getDisplaySlot(r.display, 'gui').rotation, [30, 225, 0]);
  eq(getDisplaySlot(r.display, 'gui').scale, [0.625, 0.625, 0.625]);
  r = applyDisplayPreset(r.display, 'block', { slotId: 'thirdperson_righthand' });
  eq(getDisplaySlot(r.display, 'thirdperson_righthand').rotation, [75, 45, 0]);
  eq(getDisplaySlot(r.display, 'thirdperson_righthand').translation, [0, 2.5, 0]);
  eq(getDisplaySlot(r.display, 'thirdperson_righthand').scale, [0.375, 0.375, 0.375]);
  r = applyDisplayPreset(r.display, 'block', { slotId: 'firstperson_lefthand' });
  eq(getDisplaySlot(r.display, 'firstperson_lefthand').rotation, [0, 225, 0]);

  /* handheld / rod 左右手与数值 */
  r = applyDisplayPreset({}, 'handheld', { slotId: 'thirdperson_righthand' });
  eq(getDisplaySlot(r.display, 'thirdperson_righthand').rotation, [0, -90, 55]);
  eq(getDisplaySlot(r.display, 'thirdperson_righthand').translation, [0, 4, 0.5]);
  eq(getDisplaySlot(r.display, 'thirdperson_righthand').scale, [0.85, 0.85, 0.85]);
  r = applyDisplayPreset(r.display, 'handheld', { slotId: 'thirdperson_lefthand' });
  eq(getDisplaySlot(r.display, 'thirdperson_lefthand').rotation, [0, 90, -55]);
  r = applyDisplayPreset(r.display, 'rod', { slotId: 'thirdperson_righthand' });
  eq(getDisplaySlot(r.display, 'thirdperson_righthand').rotation, [0, 90, 55]);
  eq(getDisplaySlot(r.display, 'thirdperson_righthand').translation, [0, 4, 2.5]);
  r = applyDisplayPreset(r.display, 'rod', { slotId: 'firstperson_righthand' });
  eq(getDisplaySlot(r.display, 'firstperson_righthand').rotation, [0, 90, 25]);
  eq(getDisplaySlot(r.display, 'firstperson_righthand').translation, [0, 1.6, 0.8]);

  /* armor_stand */
  r = applyDisplayPreset({}, 'armor_stand', { slotId: 'thirdperson_righthand' });
  eq(getDisplaySlot(r.display, 'thirdperson_righthand').rotation, [90, 0, 0]);
  eq(getDisplaySlot(r.display, 'thirdperson_righthand').translation, [-6, -2, -4]);
  r = applyDisplayPreset(r.display, 'armor_stand', { slotId: 'head' });
  eq(getDisplaySlot(r.display, 'head').translation, [0, -30.4, 0]);
  eq(getDisplaySlot(r.display, 'head').scale, [1.6, 1.6, 1.6]);

  /* 无该槽位：报 preset_no_info / no_slot，且返回原 display 引用不变 */
  const base = patchDisplay({}, 'gui', { rotation: [1, 2, 3] });
  const bad = applyDisplayPreset(base, 'rod', { slotId: 'gui' });
  eq(bad.error, 'no_slot'); eq(bad.applied, 0); ok(bad.display === base, '缺槽不修改文档');
  eq(applyDisplayPreset(base, 'nope', { slotId: 'gui' }).error, 'unknown_preset');

  /* pivots：预设未给枢轴时重置 */
  const piv = patchDisplay({}, 'fixed', { rotation_pivot: [3, 4, 5], scale_pivot: [1, 2, 3], mirror: [true, false, false], fit_to_frame: true });
  const applied = applyDisplayPreset(piv, 'item', { slotId: 'fixed' });
  const fs = getDisplaySlot(applied.display, 'fixed');
  eq(fs.rotation_pivot, [0, 0, 0], '预设无 rotation_pivot → 重置');
  eq(fs.scale_pivot, [0, 0, 0], '预设无 scale_pivot → 重置');
  eq(fs.mirror, [true, false, false], 'mirror 保留（同 extend 行为）');
  eq(fs.fit_to_frame, true, 'fit_to_frame 保留');
  eq(fs.rotation, [0, 180, 0]);

  /* all=true：应用到预设覆盖到的所有槽位，其他槽不动 */
  const mixed = patchDisplay({}, 'embedded', { translation: [1, 2, 3] });
  const all = applyDisplayPreset(mixed, 'block', { all: true });
  eq(all.error, null);
  eq(all.applied, 9);
  eq(all.slots.length, 9);
  for (const sl of all.slots) ok(getDisplaySlot(all.display, sl).scale[0] !== 1 || sl === 'head' || sl === 'on_shelf', `${sl} 被应用`);
  eq(getDisplaySlot(all.display, 'embedded').translation, [1, 2, 3], 'all 不碰未覆盖槽');
  ok(getDisplaySlot(all.display, 'gui').rotation[0] === 30);
  ok(getDisplaySlot(all.display, 'firstperson_lefthand').rotation[1] === 225);
  /* 对没有 gui 的 rod 做 all 不会报错，只应用 4 个槽 */
  const allRod = applyDisplayPreset({}, 'rod', { all: true });
  eq(allRod.error, null); eq(allRod.applied, 4);
  eq(allRod.slots, ['thirdperson_righthand', 'thirdperson_lefthand', 'firstperson_righthand', 'firstperson_lefthand']);

  /* 不可变：不修改原 display */
  const orig = Object.freeze({ gui: Object.freeze({ rotation: Object.freeze([1, 1, 1]) }) });
  const ap = applyDisplayPreset(orig, 'block', { slotId: 'gui' });
  ok(ap.display !== orig && orig.gui.rotation[0] === 1, 'applyDisplayPreset 不可变');
}

/* ── 4. 场景定义 / 相机 / display_area ── */
{
  eq(Object.keys(DISPLAY_SCENE_DEFS).sort(), [...DISPLAY_SLOTS].sort(), '10 槽全部有场景');
  for (const sl of DISPLAY_SLOTS) {
    const sc = getDisplayScene(sl);
    ok(sc && sc.refId === defaultDisplayRef(sl), `${sl} 默认参考物`);
    ok(sc.camera && Number.isFinite(sc.camera.dist) && sc.camera.dist > 0, `${sl} 相机有效`);
  }
  eq(getDisplayScene('bogus'), null);

  /* GUI：正交、锁相机、±3.2001 裁切、area scale .4 */
  const gui = getDisplayScene('gui');
  eq(gui.locked, true);
  eq(gui.camera.ortho, true);
  eq(gui.camera.span, 8);
  near(gui.camera.dist, 32);
  eq(gui.clip, GUI_CLIP_RECT);
  eq(gui.clip, [-3.2001, -3.2001, 3.2001, 3.2001]);
  eq(gui.area.scale, [0.4, 0.4, 0.4]);
  eq(gui.overlay, 'inventory_nine');
  eq(isDisplayCameraLocked('firstperson_righthand'), true);
  eq(isDisplayCameraLocked('thirdperson_righthand'), false);
  const fp = getDisplayScene('firstperson_righthand');
  eq(fp.overlay, 'crosshair');
  nearAll(fp.camera.target, [0, 24, 0]);
  near(fp.camera.dist, 32.4);
  nearAll(fp.area.pos, [9.039, 15.682, 20.8]);
  eq(fp.area.pos, [9.039, 15.682, 20.8]);
  eq(getDisplayScene('firstperson_lefthand').area.pos, [-9.039, 15.682, 20.8], '第一人称左手镜像');

  /* 相机换算：third right eye [-44,40,-44] target [0,14,0] 反推应还原 */
  const third = getDisplayScene('thirdperson_righthand');
  const cam3 = modelCamera(third.camera, 1);
  nearAll(cam3.eye, [-44, 40, -44], 1e-4, 'third 相机还原 eye');
  nearAll(cam3.target, [0, 14, 0], 1e-4);

  /* player display_area */
  const p3 = displayAreaFor('thirdperson_righthand', 'player');
  const ang = 22.5 * Math.PI / 180;
  const ex = 6, ey = 22 - Math.cos(ang) * 10 + Math.sin(ang) * 2, ez = -(Math.sin(ang) * 10 + Math.cos(ang) * 2);
  near(p3.pos[0], ex, 1e-4); near(p3.pos[1], ey, 1e-4); near(p3.pos[2], ez, 1e-4);
  eq(p3.rot, [-67.5, 0, 0]);
  const p3l = displayAreaFor('thirdperson_lefthand', 'player');
  near(p3l.pos[0], -ex, 1e-4); near(p3l.pos[1], ey, 1e-4); near(p3l.pos[2], ez, 1e-4);
  eq(p3l.rot, [-67.5, 0, 0]);
  eq(displayAreaFor('head', 'player'), { pos: [0, 28, 0], rot: [0, 0, 0], scale: [0.625, 0.625, 0.625] });

  /* armor_stand */
  eq(displayAreaFor('thirdperson_righthand', 'armor_stand'), { pos: [6, 12, -2], rot: [-90, 0, 0], scale: [1, 1, 1] });
  eq(displayAreaFor('thirdperson_lefthand', 'armor_stand'), { pos: [-6, 12, -2], rot: [-90, 0, 0], scale: [1, 1, 1] });
  eq(displayAreaFor('head', 'armor_stand'), { pos: [0, 27, 0], rot: [0, 0, 0], scale: [0.625, 0.625, 0.625] });

  /* 其他参考物 area */
  eq(displayAreaFor('ground'), { pos: [8, 4, 8], rot: [0, 0, 0], scale: [1, 1, 1] });
  eq(displayAreaFor('fixed'), { pos: [8, 8, -1], rot: [0, 0, 0], scale: [0.5, 0.5, 0.5] });
  eq(displayAreaFor('fixed', 'frame_invisible'), { pos: [8, 8, 0], rot: [0, 0, 0], scale: [0.5, 0.5, 0.5] });
  eq(displayAreaFor('embedded'), { pos: [0, 12, 0], rot: [0, 0, 0], scale: [1, 1, 1] });
  eq(displayAreaFor('on_shelf'), { pos: [8, 7.75, 12], rot: [0, 180, 0], scale: [0.25, 0.25, 0.25] });
  eq(displayAreaFor('on_shelf', 'shelf_left').pos[0], 13);
  eq(displayAreaFor('on_shelf', 'shelf_right').pos[0], 3);
  eq(displayAreaFor('on_shelf', 'shelf_center').pos[0], 8);

  /* FOV：普通槽焦距 45（35mm gauge）；第一人称随 aspect 使用 getOptimalFocalLength */
  near(DISPLAY_DEFAULT_FOV, 2 * Math.atan(17.5 / 45), 1e-9);
  near(displayFovFromFocalLength(45), DISPLAY_DEFAULT_FOV, 1e-9);
  near(optimalFirstpersonFocalLength(2.0), 9, 1e-9, 'aspect>1.7: 18/aspect');
  near(optimalFirstpersonFocalLength(1.4), 16.57 - 3.57 * 1.4, 1e-9, '1<aspect<=1.7');
  near(optimalFirstpersonFocalLength(0.8), 13 * 0.8, 1e-9, 'aspect<=1: 13*aspect');
  near(fp.camera.fov, optimalFirstpersonFov(1.6), 1e-9, '第一人称场景相机用最优焦距 FOV');
  ok(fp.camera.fov > 1.7, '第一人称 FOV 明显宽于普通槽焦距 45');
  near(third.camera.fov, DISPLAY_DEFAULT_FOV, 1e-9, '普通展示槽默认焦距 45');
}

/* ── 5. 参考物网格与场景主网格 ── */
{
  const player = buildDisplayReference('player', 'thirdperson_righthand');
  ok(player.mesh && player.mesh.layers.length === 1, 'player 参考网格（单贴图层）');
  eq(player.imageKey, 'ref:player_steve');
  eq(player.texturePath, '/entity/player_steve.png');
  eq(player.textures.map((t) => t.key).join(','), 'ref:player_steve');
  const b = player.mesh.bounds;
  near(b.min[1], -0.287402, 0.01, '玩家参考脚底含 1° 腿摆角（Blockbench 定义）');
  near(b.max[1], 32.5, 0.01, '玩家参考头顶含 9×9 头部外层');
  ok(b.min[0] < -8 && b.max[0] > 8 && b.min[2] <= -6 && b.max[2] >= 4.4, '玩家参考 x/z 包围盒与 Blockbench 参考定义一致');
  ok(b.min[2] < -4.8, '玩家参考双臂绕 X 抬 22.5°（向前伸出 z 超出 -4）');
  eq(player.mesh.layers[0].key, 'ref:player_steve');
  eq(player.mesh.layers[0].texKey, 'ref:player_steve');
  eq(player.mesh.layers[0].tint.join(','), '1,1,1', '玩家参考贴图不染色（Blockbench 白材质）');
  eq(player.mesh.quads, 72, '玩家参考 12 个元素 × 6 面');
  for (let i = 0; i < player.mesh.layers[0].data.length; i += 6) {
    ok(player.mesh.layers[0].data[i + 1] >= -0.31 && player.mesh.layers[0].data[i + 1] <= 32.501, '玩家参考 y 直接是场景坐标（不再翻转）');
  }
  /* UV 回归：贴图 v 小（顶部）必须落在几何顶部；旧实现把 y 向下实体再翻 y 导致除头部外全部上下颠倒 */
  const pdata = player.mesh.layers[0].data;
  const avgYAtUV = (arr, u, v) => {
    let sum = 0, n = 0;
    for (let i = 0; i < arr.length; i += 6) {
      if (Math.abs(arr[i + 3] - u) < 1e-6 && Math.abs(arr[i + 4] - v) < 1e-6) { sum += arr[i + 1]; n++; }
    }
    return n ? sum / n : NaN;
  };
  ok(avgYAtUV(pdata, 44 / 64, 20 / 64) > avgYAtUV(pdata, 44 / 64, 32 / 64),
    '玩家右臂正面：袖口(uv v=20) 在几何上方，皮肤(uv v=32) 在下方');
  ok(avgYAtUV(pdata, 36 / 64, 52 / 64) > avgYAtUV(pdata, 36 / 64, 64 / 64),
    '玩家左臂正面：袖口(uv v=52) 在几何上方，皮肤(uv v=64) 在下方');
  ok(avgYAtUV(pdata, 20 / 64, 20 / 64) > avgYAtUV(pdata, 20 / 64, 32 / 64),
    '玩家躯干正面：领口(v=20) 在上，下摆(v=32) 在下');
  ok(avgYAtUV(pdata, 8 / 64, 8 / 64) > avgYAtUV(pdata, 8 / 64, 16 / 64),
    '玩家头部正面：额头(v=8) 在上，下巴(v=16) 在下');
  let hasHeadTopReversed = false;
  for (let i = 0; i < pdata.length; i += 6) {
    if (Math.abs(pdata[i + 3] - 16 / 64) < 1e-6 && Math.abs(pdata[i + 4] - 8 / 64) < 1e-6) {
      if (pdata[i + 1] > 31.99 && Math.abs(pdata[i + 2] + 4) < 1e-4) hasHeadTopReversed = true;
    }
  }
  ok(hasHeadTopReversed, '头顶反转 UV [16,8,8,0]：顶点 (x=-4,z=-4,y=32) 取 [16,8] 角（Blockbench 原值）');
  const pHead = buildDisplayReference('player', 'head');
  ok(JSON.stringify(pHead.mesh.bounds) === JSON.stringify(b), '玩家参考为 Blockbench 静态姿态：头槽与第三人称槽同一网格（双臂数据本身 22.5°）');

  const stand = buildDisplayReference('armor_stand', 'head');
  eq(stand.imageKey, 'ref:armorstand');
  eq(stand.texturePath, '/entity/armorstand.png');
  eq(stand.mesh.layers[0].key, 'ref:armorstand');
  ok(stand.mesh && stand.mesh.bounds.min[1] === 0 && stand.mesh.bounds.max[1] === 30, '盔甲架参考 0..30（Blockbench 10 个元素）');
  near(stand.mesh.bounds.min[0], -7, 1e-6); near(stand.mesh.bounds.max[0], 7, 1e-6);
  ok(avgYAtUV(stand.mesh.layers[0].data, 2 / 64, 2 / 64) > avgYAtUV(stand.mesh.layers[0].data, 2 / 64, 9 / 64),
    '盔甲架立柱正面 UV v 从上到下（v=2 在 v=9 上方）');
  eq(stand.mesh.quads, 60, '盔甲架参考 10 个元素 × 6 面');

  const monitor = buildDisplayReference('monitor', 'firstperson_righthand');
  ok(monitor.mesh && monitor.mesh.quads === 24, '监视器 4 块实心板');
  eq(monitor.mesh.layers[0].key, 'solid:monitor');
  ok(monitor.mesh.bounds.min[1] === 15.07 && monitor.mesh.bounds.max[1] === 32.93, '监视器参考 y 15.07..32.93（Blockbench 中心点定义）');
  const block = buildDisplayReference('block', 'ground');
  near(block.mesh.bounds.max[1], 0.02, 0.01);
  near(block.mesh.bounds.min[1], -15.98, 0.01, '地面块顶面 y≈0');
  eq(block.mesh.layers[0].key, 'ref:missing');
  eq(block.texturePath, '/entity/ref/missing.png');
  const frame = buildDisplayReference('frame', 'fixed');
  ok(frame.mesh && frame.mesh.quads === 36, '展示框 = missing 方块 6 面 + 边框 30 面');
  eq(frame.mesh.layers.map((l) => l.key).join(','), 'ref:missing,ref:item_frame');
  eq(frame.textures.map((t) => t.path).join(','), '/entity/ref/missing.png,/entity/ref/item_frame.png');
  ok(frame.mesh.bounds.min[0] === 0 && frame.mesh.bounds.max[0] === 16 && frame.mesh.bounds.max[2] === 16, '展示框参考 bounds 0..16');
  const fi = buildDisplayReference('frame_invisible', 'fixed');
  ok(fi.mesh && fi.mesh.quads === 6 && fi.mesh.layers[0].key === 'ref:missing', 'frame_invisible 与 Blockbench 一样只保留 missing 占位方块');
  const pot = buildDisplayReference('flower_pot', 'embedded');
  ok(pot.mesh && pot.mesh.bounds.min[1] === 0 && pot.mesh.bounds.max[1] === 6, '花盆 0..6');
  ok(pot.mesh.bounds.min[0] === -3 && pot.mesh.bounds.max[0] === 3, '花盆宽 6');
  eq(pot.mesh.layers[0].key, 'ref:flower_pot');
  eq(pot.texturePath, '/entity/ref/flower_pot.png');
  const shelf = buildDisplayReference('shelf', 'on_shelf');
  ok(shelf.mesh && shelf.mesh.bounds.max[2] === 16 && shelf.mesh.bounds.min[2] === 11, '货架 z 11..16');
  eq(shelf.mesh.layers[0].key, 'ref:oak_shelf');
  eq(shelf.texturePath, '/entity/ref/oak_shelf.png');
  eq(buildDisplayReference('inventory_nine', 'gui').mesh, null);
  eq(buildDisplayReference('hud', 'gui').mesh, null);
  eq(getDisplayScene('fixed', 'frame_invisible').has3dRef, true, 'frame_invisible 有 3D 占位方块参考');

  /* 主网格带 displayArea：单立方体 [4..12] 中心 [8,8,8]；GUI area scale .4 → 场景 [-1.6,1.6] */
  const doc = cubeDoc({ gui: { rotation: [0, 0, 0], translation: [0, 0, 0], scale: [1, 1, 1] } });
  const plain = buildModelMesh(doc, { displaySlot: 'gui' });
  near(plain.bounds.min[0], 4, 1e-4, '不传 displayArea 保持旧 0..16 空间');
  near(plain.bounds.max[0], 12, 1e-4);
  const scene = buildModelMesh(doc, { displaySlot: 'gui', displayArea: getDisplayScene('gui').area });
  near(scene.bounds.min[0], -1.6, 1e-4, 'GUI area scale .4 把 [4,12] 变成 [-1.6,1.6]');
  near(scene.bounds.max[0], 1.6, 1e-4);
  near(scene.bounds.max[1], 1.6, 1e-4);
  ok(scene.bounds.min[2] >= -1.6 && scene.bounds.max[2] <= 1.6 + 1e-5);

  /* buildDisplaySceneMeshes 旧/新行为 */
  const built = buildDisplaySceneMeshes(doc, 'gui', 'inventory_nine');
  eq(built.scene.refId, 'inventory_nine');
  near(built.mesh.bounds.max[0], 1.6, 1e-4);
  eq(built.reference.mesh, null);
  /* fit_to_frame：小立方体在 GUI 中被放大到 ±3.2001 满框 */
  const docFit = cubeDoc({ gui: { rotation: [0, 0, 0], translation: [0, 0, 0], scale: [1, 1, 1], fit_to_frame: true } });
  const fit = buildDisplaySceneMeshes(docFit, 'gui', 'inventory_nine');
  ok(fit.mesh.fitted === true);
  near(fit.mesh.bounds.max[0], 3.2001, 1e-3, 'fit_to_frame 填满 GUI 宽度');
  near(fit.mesh.bounds.min[0], -3.2001, 1e-3);
  near(fit.mesh.bounds.max[1], 3.2001, 1e-3);
  /* 宽扁模型（x 宽 y 矮）等比：宽度填满，高度按比例，仍居中 */
  const wide = createModel({ name: 'wide', elements: [createCube({ uuid: 'w', from: [0, 6, 6], to: [16, 10, 10], faces: {} })], outliner: ['w'],
    display: { gui: { rotation: [0, 0, 0], translation: [0, 0, 0], scale: [1, 1, 1], fit_to_frame: true } } });
  const wfit = buildDisplaySceneMeshes(wide, 'gui', 'inventory_nine');
  near((wfit.mesh.bounds.max[0] - wfit.mesh.bounds.min[0]), 6.4002, 1e-3, '宽向满框');
  near((wfit.mesh.bounds.max[1] + wfit.mesh.bounds.min[1]) / 2, 0, 1e-3, 'Y 居中');
  ok((wfit.mesh.bounds.max[1] - wfit.mesh.bounds.min[1]) < 6.4, '高度等比缩小');

  /* fitMeshToFrame 不改原网格 */
  const before = Array.from(fit.mesh.layers[0].data.slice(0, 3));
  const fitted2 = fitMeshToFrame(fit.mesh);
  ok(fit.mesh.layers[0].data[0] === before[0], 'fitMeshToFrame 非原地修改');

  /* 地面槽：block 参考 area pos [8,4,8]；立方体 [4,12] 经 ground 预设(.25, y+3) + area 后的场景范围 */
  const groundDoc = cubeDoc({ ground: { rotation: [0, 0, 0], translation: [0, 3, 0], scale: [0.25, 0.25, 0.25] } });
  const gm = buildModelMesh(groundDoc, { displaySlot: 'ground', displayArea: getDisplayScene('ground').area });
  /* display: q[-4,4]*.25=[-1,1] + trans y3 + center → x[7,9] y[10,12]; area: 减 8 + pos[8,4,8] → x[7,9] y[6,8] */
  near(gm.bounds.min[0], 7, 1e-4);
  near(gm.bounds.max[0], 9, 1e-4);
  near(gm.bounds.min[1], 6, 1e-4, '地面模型底 y=6（items 预设 y+3 再落到地面块顶 y0 之上）');
  near(gm.bounds.max[1], 8, 1e-4);

  /* 缓存 key 要区分 displayArea */
  const cacheDoc = cubeDoc({ gui: { rotation: [0, 0, 0], translation: [0, 0, 0], scale: [1, 1, 1] } });
  const c1 = buildModelMeshCached(cacheDoc, { displaySlot: 'gui' });
  const c2 = buildModelMeshCached(cacheDoc, { displaySlot: 'gui', displayArea: getDisplayScene('gui').area });
  ok(c1 !== c2, '缓存命中不同 area 分开');
  near(c1.bounds.max[0], 12, 1e-4);
  near(c2.bounds.max[0], 1.6, 1e-4);

  /* 裁剪框投影合理性：GUI 正交 span 8，3.2001 应落在屏幕内且对称 */
  const info = modelCamera(getDisplayScene('gui').camera, 16 / 9);
  const pmin = projectPoint(info, [-3.2001, -3.2001, 0], 1600, 900);
  const pmax = projectPoint(info, [3.2001, 3.2001, 0], 1600, 900);
  near((pmin[0] + pmax[0]) / 2, 800, 1e-6);
  near((pmin[1] + pmax[1]) / 2, 450, 1e-6);
  ok(pmin[0] < 800 && pmax[0] > 800 && pmax[1] < pmin[1], 'GUI 裁切框在视口内');
  near((pmax[0] - pmin[0]) / 1600, 6.4002 / (8 * 16 / 9), 1e-4, '正交 span 8');
}

console.log(`model-b6-test: ${count} assertions OK`);