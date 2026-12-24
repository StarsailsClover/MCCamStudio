/* ModelStudio B4 纯逻辑回归（node）：
 *   - png.js：纯 JS PNG 编码器（签名/IHDR/stored zlib）；
 *   - samples.js：4 个内置样本（门/灯/栅栏/盔甲架）与结构特征；
 *   - texAnim.js：帧数推导、loop/backwards/back_and_forth/custom 时间线、interpolate、mcmeta 读写与推断；
 *   - display.js：默认值、负 scale↔mirror、export 清洗、Euler XYZ、左手取反、pivot 修正、mesh 展示变换；
 *   - tint.js + mesh.js：tintindex 预览图层 key/tint、关闭调色板、stride 仍为 6；
 *   - mirror.js：flipNameOnAxis、Cube.flip（几何/旋转/UV/mirror_uv）、镜像新建/更新/居中、UV 保持；
 *   - exportPack / javaModel / bbmodel：display 清洗、贴图 .mcmeta、bbmodel 帧字段往返；
 *   - deepLink.js：?model= 样本/URL/格式识别。 */
//    GitHub@StarsailsClover
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { createModel, createCube, createFace, FACE_NAMES, normalizeModel, MODEL_FORMAT } from '../src/model/doc.js';
import { makePngBytes, makePngDataUrl, encodePngRGBA } from '../src/model/png.js';
import { listSamples, sampleModel } from '../src/model/samples.js';
import {
  textureFrameInfo, animationFrameSequence, animationTimeline, frameAtTime, textureMcmeta, textureMcmetaText,
  parseTextureMcmeta, exportFrameIndices, isAnimatedTexture, frameSourceRect,
} from '../src/model/texAnim.js';
import {
  DISPLAY_SLOTS, normalizeDisplaySlot, exportDisplaySlot, exportDisplay, patchDisplay, getDisplaySlot,
  rotationMatrixXYZ, displayTransform, displayPoint,
} from '../src/model/display.js';
import { TINT_PRESETS, tintColor, normalizeTintIndex } from '../src/model/tint.js';
import { buildModelMesh, cubeOutline, modelBounds, VERTEX_STRIDE } from '../src/model/mesh.js';
import { flipNameOnAxis, flipCube, findMirrorCube, mirrorModelCube, isCubeMirrorCentered } from '../src/model/mirror.js';
import { patchCube, insertCube, emptyModelDoc } from '../src/model/edit.js';
import { buildModelPack, exportBBModelText } from '../src/model/exportPack.js';
import { toJavaBlockModel } from '../src/model/javaModel.js';
import { parseBBModel, toBBModel } from '../src/model/bbmodel.js';
import { readModelQuery, parseModelText, loadModelFromQuery } from '../src/model/deepLink.js';

let count = 0;
const ok = (c, msg) => { assert.ok(c, msg); count++; };
const eq = (a, b, msg) => { assert.deepEqual(a, b, msg); count++; };
const near = (a, b, eps = 1e-6, msg = '') => { assert.ok(Math.abs(a - b) <= eps, `${msg} ${a} ≉ ${b}`); count++; };
const nearAll = (a, b, eps = 1e-6, msg = '') => { assert.equal(a.length, b.length); a.forEach((v, i) => near(v, b[i], eps, msg)); };

/* ── 1. png.js ── */
{
  const bytes = makePngBytes(4, 2, (x, y) => [x * 50, y * 100, 20, x === 0 && y === 0 ? 0 : 255]);
  eq(Array.from(bytes.slice(0, 8)), [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const dv = new DataView(bytes.buffer);
  eq(dv.getUint32(8), 13, 'IHDR length'); eq(dv.getUint32(16), 4); eq(dv.getUint32(20), 2);
  eq(bytes[24], 8, 'bit depth'); eq(bytes[25], 6, 'RGBA');
  eq(Array.from(bytes.slice(-8)).map((b) => b.toString(16).padStart(2, '0')).join(''), '49454e44ae426082', 'IEND + CRC');
  const url = makePngDataUrl(2, 2, () => [255, 0, 0, 255]);
  ok(url.startsWith('data:image/png;base64,'));
  ok(atob(url.split(',')[1]).startsWith('\x89PNG'));
  const big = encodePngRGBA(160, 160, new Uint8Array(160 * 160 * 4)); /* > 65535 字节走多块 stored deflate */
  ok(big.length > 65535);
}

/* ── 2. samples.js ── */
{
  const list = listSamples();
  eq(list.map((s) => s.id), ['door', 'lamp', 'fence_post', 'armor_stand']);
  for (const s of list) {
    const doc = sampleModel(s.id);
    ok(doc && doc.format === MODEL_FORMAT, `${s.id} doc`);
    eq(doc.name, s.name);
    ok(doc.textures.length === 1 && /^data:image\/png;base64,/.test(doc.textures[0].source), `${s.id} png`);
    ok(doc.elements.length >= (s.id === 'door' ? 2 : 3) && doc.outliner.length === doc.elements.length, `${s.id} 元素/大纲`);
    const back = normalizeModel(JSON.parse(JSON.stringify(doc)));
    eq(back.elements.length, doc.elements.length);
  }
  eq(sampleModel('DOOR').name, 'oak_door');
  eq(sampleModel('fence_post').elements.length, 3);
  eq(sampleModel('nope'), null);
  const door = sampleModel('door');
  eq(door.elements.length, 2, '26.4 原版门 = 上下两块 3px 厚半板（门框/窗格/把手全在贴图）');
  eq(door.resolution, { width: 16, height: 32 });
  eq(door.display.gui.rotation, [30, 45, 0]);
  eq(door.display.gui.fit_to_frame, true, '32 高门样本在 GUI 槽开启 fit_to_frame 以完整入框');
  const dl = door.elements.find((e) => e.name === 'door_lower');
  const du = door.elements.find((e) => e.name === 'door_upper');
  eq(dl.from, [0, 0, 0]); eq(dl.to, [3, 16, 16]);
  eq(du.from, [0, 16, 0]); eq(du.to, [3, 32, 16]);
  eq(dl.faces.up.enabled, false); eq(dl.faces.down.enabled, true);
  eq(du.faces.down.enabled, false); eq(du.faces.up.enabled, true);
  eq(dl.faces.north.uv, [3, 16, 0, 32]);
  eq(du.faces.north.uv, [3, 0, 0, 16]);
  eq(dl.faces.south.uv, [0, 16, 3, 32]);
  eq(du.faces.south.uv, [0, 0, 3, 16]);
  eq(du.faces.up.uv, [0, 3, 16, 0]);
  eq(dl.faces.down.uv, [16, 29, 0, 32]);
  for (const el of [dl, du]) for (const dir of ['north', 'south', 'west', 'east']) eq(el.faces[dir].texture, 'sample-door-tex', '门侧面包围同一贴图');
  /* 原版贴图：16×32，上部 oak_door_top 含 48 个透明像素（窗格 alpha 镂空），底部全不透明 */
  {
    const bytes = Buffer.from(door.textures[0].source.split(',')[1], 'base64');
    let p = 8, idat = [], w = 0, h = 0;
    while (p < bytes.length) {
      const len = bytes.readUInt32BE(p); const type = bytes.toString('ascii', p + 4, p + 8); const dat = bytes.subarray(p + 8, p + 8 + len);
      if (type === 'IHDR') { w = dat.readUInt32BE(0); h = dat.readUInt32BE(4); }
      if (type === 'IDAT') idat.push(dat);
      p += 12 + len;
    }
    eq([w, h], [16, 32], '门贴图 16×32');
    const raw = zlib.inflateSync(Buffer.concat(idat));
    const stride = w * 4, pix = Buffer.alloc(h * stride);
    for (let y = 0; y < h; y++) {
      const ft = raw[y * (stride + 1)]; const src = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
      for (let x = 0; x < stride; x++) {
        const a = x >= 4 ? pix[y * stride + x - 4] : 0;
        const b = y > 0 ? pix[(y - 1) * stride + x] : 0;
        const c = x >= 4 && y > 0 ? pix[(y - 1) * stride + x - 4] : 0;
        let v = src[x];
        if (ft === 1) v += a; else if (ft === 2) v += b; else if (ft === 3) v += (a + b) >> 1;
        else if (ft === 4) { const pa = Math.abs(b - c), pb = Math.abs(a - c), pc = Math.abs(a + b - 2 * c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
        pix[y * stride + x] = v & 255;
      }
    }
    let alpha0Top = 0, alpha0Bottom = 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (pix[y * stride + x * 4 + 3] === 0) { if (y < 16) alpha0Top++; else alpha0Bottom++; }
    eq(alpha0Top, 48, 'oak_door_top（上半）48 个透明窗格像素');
    eq(alpha0Bottom, 0, 'oak_door_bottom（下半）全不透明');
  }
  const lamp = sampleModel('lamp');
  const shade = lamp.elements.find((e) => e.name === 'lamp_shade');
  eq(shade.shade, false); eq(shade.light_emission, 15);
  const fence = sampleModel('fence_post');
  eq(fence.elements[0].faces.north.tint, 1);
  const armor = sampleModel('armor_stand');
  ok(armor.elements.length >= 10, '盔甲架 10+ 盒');
}

/* ── 3. texAnim.js ── */
{
  const res1616 = { width: 16, height: 16 };
  const info = (w, h, extra = {}, res = res1616) => textureFrameInfo({ width: w, height: h, ...extra }, res);
  eq(info(16, 16).frameCount, 1);
  eq(info(16, 64).frameCount, 4, '16×64 / 16×16 → 4 帧');
  eq(info(16, 64).frameHeight, 16);
  eq(info(64, 128).frameCount, 2, '64×128 / 16×16 → 2 帧（64×64）');
  eq(info(64, 128).frameHeight, 64);
  eq(info(16, 32, {}, { width: 16, height: 32 }).frameCount, 1, '16×32 配 16×32 工程 → 静态');
  eq(info(64, 16, {}, { width: 16, height: 16 }).frameCount, 1, '横图 n<1 → 1（夹紧）');
  eq(info(64, 64, { frame_width: 16, frame_height: 16 }).frameCount, 4, '显式帧尺寸');
  ok(info(64, 64, { frame_width: 16, frame_height: 16 }).explicit);
  eq(info(32, 64, { frame_width: 32, frame_height: 16 }).frameCount, 4);
  ok(isAnimatedTexture({ width: 16, height: 64 }, res1616));
  ok(!isAnimatedTexture({ width: 16, height: 16 }, res1616));

  const tex = { width: 16, height: 64, frame_time: 1, frame_order_type: 'loop', frame_interpolate: false };
  eq(animationFrameSequence(tex, 4), null);
  const st0 = frameAtTime(tex, 0, res1616);
  eq(st0.frame, 0); eq(st0.frameCount, 4);
  eq(frameAtTime(tex, 0.049, res1616).frame, 0);
  eq(frameAtTime(tex, 0.05, res1616).frame, 1);
  eq(frameAtTime(tex, 0.15, res1616).frame, 3);
  eq(frameAtTime(tex, 0.2, res1616).frame, 0, '循环回 0');
  /* frametime=2 → 每帧 2 tick = 0.1s */
  const t2 = { ...tex, frame_time: 2 };
  eq(frameAtTime(t2, 0.09, res1616).frame, 0);
  eq(frameAtTime(t2, 0.1, res1616).frame, 1);
  eq(textureMcmeta(t2, res1616).animation.frametime, 2);
  /* backwards */
  const tb = { ...tex, frame_order_type: 'backwards' };
  eq(animationFrameSequence(tb, 4), [3, 2, 1, 0]);
  eq(frameAtTime(tb, 0, res1616).frame, 3);
  eq(frameAtTime(tb, 0.05, res1616).frame, 2);
  eq(frameAtTime(tb, 0.2, res1616).frame, 3);
  /* back_and_forth */
  const tbf = { ...tex, frame_order_type: 'back_and_forth' };
  eq(animationFrameSequence(tbf, 4), [0, 1, 2, 3, 2, 1]);
  eq(animationTimeline(tbf, res1616).total, 6);
  eq(frameAtTime(tbf, 0.15, res1616).frame, 3);
  eq(frameAtTime(tbf, 0.2, res1616).frame, 2);
  eq(frameAtTime(tbf, 0.25, res1616).frame, 1);
  eq(frameAtTime(tbf, 0.3, res1616).frame, 0);
  /* custom 逐帧 time：0:2 2 3:3 → 总 6 tick（2+1+3） */
  const tc = { ...tex, frame_order_type: 'custom', frame_order: '0:2 2 3:3' };
  const tl = animationTimeline(tc, res1616);
  eq(tl.total, 6);
  eq(tl.steps, [{ frame: 0, ticks: 2 }, { frame: 2, ticks: 1 }, { frame: 3, ticks: 3 }]);
  eq(frameAtTime(tc, 0.05, res1616).frame, 0);
  eq(frameAtTime(tc, 0.1, res1616).frame, 2);
  eq(frameAtTime(tc, 0.15, res1616).frame, 3);
  eq(frameAtTime(tc, 0.3, res1616).frame, 0, 'custom 周期回绕');
  eq(frameAtTime(tc, 0.25, res1616).nextFrame, 0);
  /* interpolate：blend 随帧内进度；不 interpolate 为 0 */
  const ti = { ...tex, frame_order_type: 'custom', frame_order: '0:2 2:2', frame_interpolate: true };
  const si = frameAtTime(ti, 0.05, res1616);
  eq(si.frame, 0); eq(si.nextFrame, 2); near(si.blend, 0.5);
  eq(frameAtTime(ti, 0.05, res1616).blend, 0.5);
  const sn = frameAtTime(ti, 0.05, res1616);
  eq(sn.blend, 0.5);
  eq(frameAtTime({ ...ti, frame_interpolate: false }, 0.05, res1616).blend, 0);
  /* 源矩形 */
  const rect = frameSourceRect({ ...tex, frame_order_type: 'backwards' }, 0.05, res1616);
  eq(rect.frame, 2); eq(rect.sy, 32); eq(rect.sh, 16);

  /* mcmeta 写 */
  eq(textureMcmeta({ width: 16, height: 16 }, res1616), null, '静态不写 mcmeta');
  eq(textureMcmeta({ width: 16, height: 32 }, { width: 16, height: 32 }), null);
  eq(textureMcmeta(t2, res1616), { animation: { frametime: 2 } });
  eq(textureMcmeta({ ...t2, frame_interpolate: true }, res1616), { animation: { frametime: 2, interpolate: true } });
  eq(textureMcmeta(tb, res1616), { animation: { frametime: 1, frames: [3, 2, 1, 0] } });
  eq(textureMcmeta(tbf, res1616), { animation: { frametime: 1, frames: [0, 1, 2, 3, 2, 1] } });
  eq(textureMcmeta(tc, res1616), { animation: { frametime: 1, frames: [{ index: 0, time: 2 }, 2, { index: 3, time: 3 }] } });
  eq(textureMcmeta({ width: 64, height: 64, frame_width: 16, frame_height: 16 }, res1616),
    { animation: { frametime: 1, width: 16, height: 16 } });
  const text = textureMcmetaText(tbf, res1616);
  ok(JSON.parse(text).animation.frames.length === 6);

  /* mcmeta 读：Blockbench loadTexture 推断 */
  eq(parseTextureMcmeta('not json'), null);
  eq(parseTextureMcmeta({}), null);
  eq(parseTextureMcmeta({ animation: {} }), {
    frame_time: 1, frame_interpolate: false, frame_order_type: 'loop', frame_order: '', frame_width: 0, frame_height: 0,
  });
  eq(parseTextureMcmeta({ animation: { frametime: 3, interpolate: true, frames: [0, 1, 2, 3] } }).frame_order_type, 'loop');
  eq(parseTextureMcmeta({ animation: { frames: [3, 2, 1, 0] } }).frame_order_type, 'backwards');
  eq(parseTextureMcmeta({ animation: { frames: [0, 1, 2, 3, 2, 1] } }).frame_order_type, 'back_and_forth');
  eq(parseTextureMcmeta({ animation: { frames: [0, 1, 2, 1] } }).frame_order_type, 'back_and_forth');
  const pc = parseTextureMcmeta({ animation: { frames: [{ index: 0, time: 2 }, 2, { index: 3, time: 3 }] } });
  eq(pc.frame_order_type, 'custom'); eq(pc.frame_order, '0:2 2 3:3');
  eq(parseTextureMcmeta({ animation: { frames: ['0:2', '2', '3:3'] } }).frame_order, '0:2 2 3:3');
  eq(parseTextureMcmeta({ animation: { width: 16, height: 32, frametime: 2 } }), {
    frame_time: 2, frame_interpolate: false, frame_order_type: 'loop', frame_order: '', frame_width: 16, frame_height: 32,
  });
  /* mcmeta 文本往返 */
  const round = parseTextureMcmeta(textureMcmetaText(tbf, res1616));
  eq(round.frame_order_type, 'back_and_forth');
  eq(round.frame_time, 1);
  eq(parseTextureMcmeta(textureMcmetaText(tc, res1616)).frame_order, '0:2 2 3:3');
  eq(parseTextureMcmeta(textureMcmetaText(t2, res1616)).frame_time, 2);
  /* exportFrameIndices */
  eq(exportFrameIndices(tex, 4), undefined);
  eq(exportFrameIndices(tb, 4), [3, 2, 1, 0]);
  eq(exportFrameIndices(tbf, 4), [0, 1, 2, 3, 2, 1]);
  eq(exportFrameIndices({ ...tc, frame_order: '' }, 4), [0, 1, 2, 3]);
}

/* ── 4. display.js ── */
{
  eq(DISPLAY_SLOTS.length, 10);
  eq(DISPLAY_SLOTS[0], 'thirdperson_righthand');
  eq(DISPLAY_SLOTS[8], 'fixed'); eq(DISPLAY_SLOTS[9], 'on_shelf');
  const def = normalizeDisplaySlot(null);
  eq(def.rotation, [0, 0, 0]); eq(def.scale, [1, 1, 1]); eq(def.mirror, [false, false, false]);
  const neg = normalizeDisplaySlot({ scale: [-0.5, 2, -3], translation: [1, 2, 3] });
  eq(neg.scale, [0.5, 2, 3]); eq(neg.mirror, [true, false, true]);
  eq(exportDisplaySlot(def), null);
  eq(exportDisplaySlot({ rotation: [0, 0, 0], translation: [0, 0, 0], scale: [1, 1, 1] }), null);
  eq(exportDisplaySlot({ rotation: [30, 45, 0], scale: [0.625, 0.625, 0.625] }), { rotation: [30, 45, 0], scale: [0.625, 0.625, 0.625] });
  eq(exportDisplaySlot({ scale: [-1, 1, -0.5] }), { scale: [-1, 1, -0.5] });
  eq(exportDisplaySlot({ rotation_pivot: [1, 0, 0] }), { rotation_pivot: [1, 0, 0] });
  eq(exportDisplaySlot({ scale_pivot: [0, 0.5, 0] }), { scale_pivot: [0, 0.5, 0] });
  /* 顺序按标准槽；未知槽不输出 */
  eq(Object.keys(exportDisplay({ fixed: { scale: [0.4, 0.4, 0.4] }, foo: { scale: [2, 2, 2] }, gui: { rotation: [30, 45, 0] }, ground: { translation: [0, 1, 0] }, head: { scale: [1, 1, 1] } })),
    ['ground', 'gui', 'fixed'], '标准槽顺序、未知槽/默认槽省略');
  eq(exportDisplay({ gui: { translation: [0, 0, 0] } }), {});
  /* patchDisplay 不可变、合并、清空删除 */
  const d0 = { gui: { rotation: [30, 45, 0] } };
  const d1 = patchDisplay(d0, 'gui', { scale: [0.5, 0.5, 0.5] });
  ok(d0.gui.scale === undefined, 'd0 未变');
  eq(d1.gui, { rotation: [30, 45, 0], scale: [0.5, 0.5, 0.5] });
  const d2 = patchDisplay(d1, 'gui', { rotation: [0, 0, 0], scale: [1, 1, 1] });
  ok(!d2.gui, '全默认删除槽');
  eq(patchDisplay(normalizeModel({}), 'head', { translation: [0, 1, 0] }).head.translation, [0, 1, 0]);
  eq(getDisplaySlot({ display: d1 }, 'gui').scale, [0.5, 0.5, 0.5]);

  /* Euler XYZ */
  const Rz = rotationMatrixXYZ([0, 0, 90]);
  nearAll([Rz[0][0] * 1 + Rz[0][1] * 0, Rz[1][0], Rz[2][0]], [0, 1, 0]);
  const Ry = rotationMatrixXYZ([0, 90, 0]);
  nearAll([Ry[0][0], Ry[1][0], Ry[2][0]], [0, 0, -1]);
  const Rx = rotationMatrixXYZ([90, 0, 0]);
  nearAll([Rx[0][0], Rx[1][0], Rx[2][0]], [1, 0, 0]);
  nearAll([Rx[0][1], Rx[1][1], Rx[2][1]], [0, 0, 1], 1e-6, 'Ry(90) 把 y 轴转到 z');
  /* three.js Euler 'XYZ' 公式即 R = Rx·Ry·Rz（局部轴依次 X→Y→Z，列向量等价于先作用 Rz 再 Ry 再 Rx） */
  const Rxyz = rotationMatrixXYZ([90, 90, 0]);
  nearAll([Rxyz[0][1], Rxyz[1][1], Rxyz[2][1]], [0, 0, 1], 1e-6, 'Ry(90) 再 Rx(90)：y → z');
  nearAll([Rxyz[0][0], Rxyz[1][0], Rxyz[2][0]], [0, 1, 0], 1e-6, 'Ry(90) 再 Rx(90)：x → y');

  /* 左手预览取反 rotation.y/z、translation.x */
  const tl = displayTransform('thirdperson_lefthand', { rotation: [10, 20, 30], translation: [1, 2, 3] });
  eq(tl.rotation, [10, -20, -30]);
  eq(tl.position, [-1, 2, 3]);
  const tr = displayTransform('thirdperson_righthand', { rotation: [10, 20, 30], translation: [1, 2, 3] });
  eq(tr.rotation, [10, 20, 30]); eq(tr.position, [1, 2, 3]);

  /* 绕中心缩放 + 旋转：cube 顶点 [12,8,8]（中心 +x 4）gui Ry90 S0.5 → 中心 + [0,0,-2] */
  nearAll(displayPoint({ display: { gui: { rotation: [0, 90, 0], scale: [0.5, 0.5, 0.5] } } }, 'gui', [12, 8, 8]), [8, 8, 6]);
  nearAll(displayPoint({ display: {} }, 'gui', [12, 8, 8]), [12, 8, 8]);
  /* rotation_pivot [1,0,0]（1/16*16=1 texel? 注意 Blockbench pivot 单位是 1/16 格 → *16 = 像素；rp=[1,0,0]→[16,0,0]）
   * Ry90：R*(16,0,0)=(0,0,-16)，position -= (0,0,-16)-(16,0,0) = (16,0,16) */
  const tp = displayTransform('gui', { rotation: [0, 90, 0], rotation_pivot: [1, 0, 0] });
  nearAll(tp.position, [16, 0, 16], 1e-6, 'rotation_pivot 修正');
  /* scale_pivot [1,0,0] 无旋转 scale 0.5 → position += (16,0,0)*0.5 = (8,0,0) */
  const ts = displayTransform('gui', { scale: [0.5, 0.5, 0.5], scale_pivot: [1, 0, 0] });
  nearAll(ts.position, [8, 0, 0]);
  nearAll(ts.apply([8, 8, 8]), [16, 8, 8]);

  /* mesh 套 display：整盒 [4,0,4]→[12,8,12]，gui Ry90 S0.5 → bounds x/z 6..10, y 4..8 */
  const ddoc = createModel({ resolution: { width: 16, height: 16 },
    display: { gui: { rotation: [0, 90, 0], scale: [0.5, 0.5, 0.5] } },
    elements: [{ uuid: 'c', from: [4, 0, 4], to: [12, 8, 12], faces: {} }] });
  ddoc.outliner = ['c'];
  const plain = buildModelMesh(ddoc);
  eq(plain.bounds.min, [4, 0, 4]); eq(plain.bounds.max, [12, 8, 12]);
  const disp = buildModelMesh(ddoc, { displaySlot: 'gui' });
  nearAll(disp.bounds.min, [6, 4, 6]); nearAll(disp.bounds.max, [10, 8, 10]);
  eq(disp.displaySlot, 'gui');
  ok(VERTEX_STRIDE === 6 && disp.layers[0].data.length % 6 === 0, 'stride 保持 6');
  const noSlot = buildModelMesh(ddoc, { displaySlot: 'head' });
  eq(noSlot.bounds.min, [4, 0, 4], '无该槽不变换');
  nearAll(modelBounds(ddoc, { displaySlot: 'gui' }).max, [10, 8, 10]);
  /* 线框也套 display */
  const ol = cubeOutline(ddoc, 'c', { displaySlot: 'gui' });
  ok(ol && ol[0] >= 6 && ol[0] <= 10);
}

/* ── 5. tint.js + mesh.js ── */
{
  eq(normalizeTintIndex(-1), -1); eq(normalizeTintIndex(2.9), 2); eq(normalizeTintIndex('x'), -1);
  eq(tintColor(-1), [1, 1, 1]);
  nearAll(tintColor(0), TINT_PRESETS[0].color);
  ok(TINT_PRESETS.length >= 8);
  const doc = createModel({ resolution: { width: 16, height: 16 }, textures: [{ uuid: 't0', name: 'a.png', width: 16, height: 16 }],
    elements: [{ uuid: 'c', from: [0, 0, 0], to: [8, 8, 8], faces: {
      north: { uv: [0, 0, 16, 16], texture: 't0', tint: 0 },
      east: { uv: [0, 0, 16, 16], texture: 't0' },
      south: { uv: [0, 0, 16, 16], texture: 't0', tint: 2 },
    } }] });
  doc.outliner = ['c'];
  for (const d of ['west', 'up', 'down']) doc.elements[0].faces[d].enabled = false;
  const mesh = buildModelMesh(doc);
  eq(mesh.layers.map((l) => l.key).sort(), ['t0', 't0|tint:0', 't0|tint:2']);
  const l0 = mesh.layers.find((l) => l.key === 't0|tint:0');
  eq(l0.texKey, 't0'); nearAll(l0.tint, TINT_PRESETS[0].color);
  const l2 = mesh.layers.find((l) => l.key === 't0|tint:2');
  nearAll(l2.tint, TINT_PRESETS[2].color);
  eq(mesh.layers.find((l) => l.key === 't0').tint, null);
  eq(mesh.quads, 3, '只计启用/存在的面（north/east/south）');
  ok(mesh.layers.every((l) => l.data.length % (VERTEX_STRIDE * 6) === 0));
  const noTint = buildModelMesh(doc, { tintPalette: false });
  eq(noTint.layers.map((l) => l.key), ['t0']);
  eq(noTint.quads, 3);
  const hidden = buildModelMesh(doc, { hideUnbound: true });
  eq(hidden.layers.length, 3, '自定色板仍能挂贴图');
}

/* ── 6. mirror.js ── */
{
  /* flipNameOnAxis（Blockbench 169-218） */
  eq(flipNameOnAxis('right_arm'), 'left_arm');
  eq(flipNameOnAxis('left_arm'), 'right_arm');
  eq(flipNameOnAxis('RightLeg'), 'LeftLeg');
  eq(flipNameOnAxis('RIGHT'), 'LEFT');
  eq(flipNameOnAxis('arm_R', 0), 'arm_L');
  eq(flipNameOnAxis('arm_r', 0), 'arm_l');
  eq(flipNameOnAxis('right_arm2'), 'left_arm');
  eq(flipNameOnAxis('RightHand2'), 'LeftHand');
  eq(flipNameOnAxis('armor'), 'armor');
  eq(flipNameOnAxis('arm'), 'arm');
  eq(flipNameOnAxis('arm2'), 'arm2');
  eq(flipNameOnAxis('right_arm', 1), 'right_arm', '非 X 轴不翻名');

  /* Cube.flip：几何/旋转/名字/面交换/UV/flip 规则 */
  const faces = {};
  let n = 0;
  for (const dir of FACE_NAMES) {
    faces[dir] = createFace({ uv: [n, n + 1, n + 2, n + 3], rotation: dir === 'east' ? 90 : 0, texture: 't0' });
    n += 10;
  }
  const cube = createCube({ uuid: 'r', name: 'right_arm', from: [2, 1, 4], to: [6, 4, 6], origin: [4, 1, 4], rotation: [10, 30, -20], faces, mirror_uv: false });
  const fl = flipCube(cube, 0, 8);
  eq(fl.from, [10, 1, 4]); eq(fl.to, [14, 4, 6]); eq(fl.origin, [12, 1, 4]);
  eq(fl.rotation, [10, -30, 20]);
  eq(fl.name, 'left_arm');
  eq(fl.mirror_uv, false, 'box_uv=false → mirror_uv 不翻转（仅 box_uv 时取反）');
  eq(cube.from, [2, 1, 4], '不修改入参');
  /* 面交换：west 拿到 east 的 UV（east 原 rotation=90 → mirrorUVX 特判 = [u0,v3,u2,v1]） */
  const eastUV = faces.east.uv; /* [10,11,12,13] */
  eq(fl.faces.west.uv, [eastUV[0], eastUV[3], eastUV[2], eastUV[1]]);
  eq(fl.faces.west.rotation, 90);
  ok(fl.faces.west.texture === 't0');
  /* east 拿到 west 的 UV（rotation 0 → [u2,v1,u0,v3]） */
  const westUV = faces.west.uv; /* [20,21,22,23] */
  eq(fl.faces.east.uv, [westUV[2], westUV[1], westUV[0], westUV[3]]);
  /* up/down 也 mirrorUVX；north/south 同样（rotation 0 → [u2,v1,u0,v3]） */
  const northUV = faces.north.uv; /* [0,1,2,3] */
  eq(fl.faces.north.uv, [2, 1, 0, 3]);
  const upUV = faces.up.uv; /* [40,41,42,43] */
  eq(fl.faces.up.uv, [42, 41, 40, 43]);
  /* box_uv 时 mirror_uv 取反 */
  const fbox = flipCube({ ...cube, box_uv: true, mirror_uv: false }, 0, 8);
  eq(fbox.mirror_uv, true);
  eq(flipCube(fbox, 0, 8).mirror_uv, false);
  /* skipUV 不换面 */
  const fskip = flipCube(cube, 0, 8, true);
  eq(fskip.faces.north.uv, faces.north.uv);

  /* 镜像新建 */
  const doc = createModel({ resolution: { width: 16, height: 16 }, textures: [{ uuid: 't0', name: 'a.png', width: 16, height: 16 }],
    elements: [cube], outliner: ['r'] });
  const r1 = mirrorModelCube(doc, 'r');
  ok(r1.changed && r1.created);
  eq(r1.doc.elements.length, 2);
  eq(r1.doc.outliner, ['r', r1.uuid], '插在原 cube 后（同父级）');
  const twin = r1.doc.elements.find((e) => e.uuid === r1.uuid);
  eq(twin.name, 'left_arm'); eq(twin.from, [10, 1, 4]); eq(twin.to, [14, 4, 6]); eq(twin.rotation, [10, -30, 20]);
  eq(r1.doc.elements[0].uuid, 'r', '原 cube 不动');
  ok(findMirrorCube(r1.doc, r1.doc.elements[0], 8).uuid === r1.uuid, '能找到 counterpart');
  ok(isCubeMirrorCentered(createCube({ from: [4, 0, 4], to: [12, 8, 12] }), 8));
  ok(!isCubeMirrorCentered(cube, 8));

  /* 镜像更新：移动原 cube → counterpart 跟随；默认沿用对方名字/颜色/UV */
  const moved = patchCube(r1.doc, 'r', { from: [3, 1, 4], to: [7, 4, 6], rotation: [10, 40, -20] });
  const r2 = mirrorModelCube(moved, 'r');
  ok(r2.changed && r2.updated && r2.uuid === r1.uuid);
  const t2 = r2.doc.elements.find((e) => e.uuid === r1.uuid);
  eq(t2.from, [9, 1, 4]); eq(t2.to, [13, 4, 6]); eq(t2.rotation, [10, -40, 20]);
  eq(t2.faces.north.uv, twin.faces.north.uv, '默认保持 counterpart UV');
  /* mirrorUV:true → UV 随镜像翻转 */
  const r3 = mirrorModelCube(moved, 'r', { mirrorUV: true });
  const t3 = r3.doc.elements.find((e) => e.uuid === r1.uuid);
  eq(t3.faces.north.uv, flipCube(createCube(moved.elements[0]), 0, 8).faces.north.uv);
  /* 不同父级/深度？—— 深度不同不配对（根 vs 组内） */
  /* 居中 cube 的镜像操作：无 counterpart 不动；有则删除 */
  const centered = createCube({ uuid: 'c', name: 'body', from: [4, 0, 4], to: [12, 8, 12], faces: {} });
  const cdoc = createModel({ elements: [centered], outliner: ['c'] });
  const cr = mirrorModelCube(cdoc, 'c');
  ok(!cr.changed && cr.centered);
  eq(cr.doc.elements.length, 1);
  /* 手动加一个 counterpart 再居中镜像 → 被移除 */
  const ghost = insertCube(cdoc, createCube({ uuid: 'g', name: 'body2', from: [4, 0, 4], to: [12, 8, 12], rotation: [0, 0, 0] }), { afterUuid: 'c' });
  /* 注：同位置同形状的 cube 会被认成 counterpart，但居中操作应移除它 */
  const crm = mirrorModelCube(ghost.doc, 'c');
  eq(crm.doc.elements.length, 1);
  eq(crm.doc.elements[0].uuid, 'c');
  eq(crm.removed, 'g');
  /* 锁定/不存在 */
  eq(mirrorModelCube(doc, 'missing').changed, false);
}

/* ── 7. 导出：display 清洗 / mcmeta / bbmodel 帧字段 ── */
{
  const texSrc = makePngDataUrl(16, 64, (x, y) => [y * 4, 80, 200, 255]);
  const doc = createModel({ name: 'anim_lamp', resolution: { width: 16, height: 16 },
    textures: [{ uuid: 't0', name: 'lamp.png', source: texSrc, width: 16, height: 64, frame_time: 2, frame_interpolate: true, frame_order_type: 'backwards' }],
    elements: [{ uuid: 'c', from: [4, 0, 4], to: [12, 12, 12],
      faces: Object.fromEntries(FACE_NAMES.map((d) => [d, { uv: [0, 0, 16, 16], texture: 't0', tint: d === 'north' ? 0 : -1 }])) }],
    display: { gui: { rotation: [30, 45, 0], translation: [0, 0, 0], scale: [0.625, 0.625, 0.625] },
      ground: { rotation: [0, 0, 0], translation: [0, 0, 0], scale: [1, 1, 1] },
      fixed: { scale: [-0.4, 0.4, 0.4] }, unknown_slot: { scale: [2, 2, 2] } } });
  doc.outliner = ['c'];
  const jm = toJavaBlockModel(doc);
  eq(Object.keys(jm.display), ['gui', 'fixed'], '未知槽丢弃、默认槽 ground 省略');
  eq(jm.display.gui, { rotation: [30, 45, 0], scale: [0.625, 0.625, 0.625] });
  eq(jm.display.fixed, { scale: [-0.4, 0.4, 0.4] });
  eq(jm.elements[0].faces.north.tintindex, 0);
  ok(!('tintindex' in jm.elements[0].faces.south));
  /* bbmodel：帧属性与清洗后的 display；往返 */
  const bb = toBBModel(doc);
  eq(bb.textures[0].frame_time, 2); eq(bb.textures[0].frame_interpolate, true);
  eq(bb.textures[0].frame_order_type, 'backwards');
  eq(Object.keys(bb.display), ['gui', 'fixed']);
  const rt = parseBBModel(JSON.parse(exportBBModelText(doc)));
  eq(rt.textures[0].frame_time, 2); eq(rt.textures[0].frame_interpolate, true);
  eq(rt.textures[0].frame_order_type, 'backwards');
  eq(rt.display.gui.rotation, [30, 45, 0]);
  ok(!rt.display.ground);
  eq(rt.elements[0].faces.north.tint, 0);
  /* 资源包：写 .png.mcmeta */
  const pack = buildModelPack(doc, { namespace: 'mccs', kind: 'block', name: 'anim_lamp' });
  ok(pack.files.includes('assets/mccs/textures/block/lamp.png'));
  ok(pack.files.includes('assets/mccs/textures/block/lamp.png.mcmeta'));
  const mcEntry = pack.entries.find((e) => e.path.endsWith('lamp.png.mcmeta'));
  const mc = JSON.parse(new TextDecoder().decode(mcEntry.data));
  eq(mc, { animation: { frametime: 2, interpolate: true, frames: [3, 2, 1, 0] } });
  ok(pack.entries.some((e) => e.path === 'patch-lines.txt') === false, '非 mcse 不写 patch');
  const packMcse = buildModelPack(doc, { mcse: true, namespace: 'sails', kind: 'block', name: 'anim_lamp' });
  ok(packMcse.patchLines.includes('assets/sails/textures/block/lamp.png.mcmeta'), 'mcse patch 含 mcmeta');
  /* 静态贴图不写 mcmeta */
  const still = createModel({ textures: [{ uuid: 't0', name: 'still.png', source: makePngDataUrl(16, 16, () => [1, 2, 3, 255]), width: 16, height: 16 }] });
  const sp = buildModelPack(still, { name: 'still' });
  ok(!sp.files.some((f) => f.endsWith('.png.mcmeta')), '静态贴图无 .png.mcmeta（pack.mcmeta 除外）');
  /* 样本资源包（armor_stand）无警告、贴图可解码 */
  const ap = buildModelPack(sampleModel('armor_stand'), { namespace: 'mccs', kind: 'block', name: 'armor_stand' });
  eq(ap.warnings, []);
  ok(ap.files.includes('assets/mccs/textures/block/armor_stand.png'));
}

/* ── 8. deepLink.js ── */
{
  eq(readModelQuery('?model=door'), { model: 'door', sample: '' });
  eq(readModelQuery('?sample=lamp'), { model: '', sample: 'lamp' });
  eq(readModelQuery(''), { model: '', sample: '' });
  const door = await loadModelFromQuery('?model=door');
  eq(door.source.type, 'sample'); eq(door.source.id, 'door'); eq(door.doc.name, 'oak_door');
  const lamp = await loadModelFromQuery('?sample=street_lamp');
  eq(lamp.doc.name, 'street_lamp');
  let threw = false;
  try { await loadModelFromQuery('?sample=unknown'); } catch { threw = true; }
  ok(threw, '未知样本抛错');
  /* URL：bbmodel / Java / mccs */
  const bbText = JSON.stringify(toBBModel(sampleModel('fence_post')));
  const javaText = JSON.stringify(toJavaBlockModel(sampleModel('lamp')));
  const mccsText = JSON.stringify(sampleModel('armor_stand'));
  const fakeFetch = (body, okFlag = true) => async (url) => { ok(typeof url === 'string' && url.startsWith('/')); return { ok: okFlag, status: okFlag ? 200 : 404, text: async () => body }; };
  const f1 = await loadModelFromQuery('?model=/models/fence.bbmodel', { fetchImpl: fakeFetch(bbText) });
  eq(f1.source.type, 'url'); eq(f1.doc.name, 'fence_post'); eq(f1.doc.elements.length, 3);
  const f2 = await loadModelFromQuery('?model=/models/lamp.json', { fetchImpl: fakeFetch(javaText) });
  eq(f2.doc.name, 'model', 'Java 模型 JSON 不带工程名，回落默认 model'); ok(f2.doc.elements.length >= 4);
  const f3 = await loadModelFromQuery('?model=/models/as.json', { fetchImpl: fakeFetch(mccsText) });
  eq(f3.doc.name, 'armor_stand'); eq(f3.doc.elements.length, 11);
  let throw404 = false;
  try { await loadModelFromQuery('?model=/missing.json', { fetchImpl: fakeFetch('', false) }); } catch (e) { throw404 = /HTTP 404/.test(e.message); }
  ok(throw404);
  let throwBad = false;
  try { parseModelText('{"foo":1}'); } catch { throwBad = true; }
  ok(throwBad);
  eq(parseModelText(mccsText).format, MODEL_FORMAT);
}

console.log(`model-b4-test: ${count} assertions OK`);
