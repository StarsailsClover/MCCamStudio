/* 眼位回归：Dissociate 的 y=12 是睫毛/眼线，虹膜在 y=13..14
 *
 * 这一条是踩坑记录：曾经把「脸区最暗的行」当虹膜行，结果把睫毛当成虹膜擦掉，
 * 屏幕上只剩两根本该是睫毛的黑条——看着像把眉毛换成了手画的眼睛。
 * 这里逐像素钉死：睫毛行必须原样保留，虹膜只擦 u10/u13 两列。
 */
import fs from 'node:fs';
import { PNG } from 'pngjs';
import { createFaceRig, paintFace } from '../src/lib/face.js';
import { buildEyePair } from '../src/lib/eyePair.js';
import { buildFaceLayers } from '../src/lib/faceLayers.js';

let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => {
  if (cond) { pass++; console.log('  ok  ', name); }
  else { fail++; console.log('  FAIL', name, extra); }
};
const at = (b, x, y) => { const i = (y * 64 + x) * 4; return [b[i], b[i + 1], b[i + 2]]; };
const same = (a, b) => a[0] === b[0] && a[1] === b[1] && a[2] === b[2];
const lum = (c) => (c[0] + c[1] + c[2]) / 3;

const readSkin = (f) => new Uint8Array(PNG.sync.read(fs.readFileSync(f)).data);

const base = readSkin('public/skins/character.png');
const rig = createFaceRig(base);
ok('Dissociate 虹膜行是 13（不是睫毛行 12）', rig.row === 13, String(rig.row));
ok('Dissociate 眼带是 13..14 两行', rig.eye.y === 13 && rig.eye.h === 2, JSON.stringify(rig.eye));
ok('Dissociate 虹膜是 u10、两行高', rig.iris.x === 10 && rig.iris.y === 13 && rig.iris.h === 2, JSON.stringify(rig.iris));
ok('Dissociate 虹膜列在 u10 / u13', rig.irises.every((c) => c.x === 10 || c.x === 13), JSON.stringify(rig.irises.map((c) => c.x)));

/* 睫毛/眼线行必须一格都不动 */
let lashMoved = 0;
for (const x of [9, 10, 13, 14]) if (!same(at(base, x, 12), at(rig.blank, x, 12))) lashMoved++;
ok('睫毛/眼线行 y=12 原样保留（没被当虹膜擦掉）', lashMoved === 0, String(lashMoved));

/* 虹膜两列被擦成眼白 */
let irisLeft = 0;
for (const x of [10, 13]) for (const y of [13, 14]) {
  if (lum(at(rig.blank, x, y)) < 235) irisLeft++;
}
ok('虹膜两列 y=13..14 已擦成眼白', irisLeft === 0, String(irisLeft));
ok('虹膜颜色不是睫毛色（不能是一对黑条）', lum(rig.irises.reduce((a, c) => [a[0] + c.r, a[1] + c.g, a[2] + c.b], [0, 0, 0]).map((v) => v / rig.irises.length)) > lum([138, 93, 112]) + 20);

/* 贴图路线：静帧必须和原皮肤逐像素一致；眨眼不能留下虹膜 */
const still = Uint8Array.from(paintFace(rig, { x: 0, y: 0 }, 0, 0));
let stillDiff = 0;
for (let y = 12; y <= 14; y++) for (let x = 8; x <= 15; x++) {
  if (!same(at(base, x, y), at(still, x, y))) stillDiff++;
}
ok('静帧贴图与原皮肤逐像素一致（不放大、不重画）', stillDiff === 0, String(stillDiff));
const blink = Uint8Array.from(paintFace(rig, { x: 0, y: 0 }, 1, 1));
let blinkIris = 0;
for (const x of [10, 13]) for (const y of [13, 14]) {
  const c = at(blink, x, y);
  if (Math.abs(c[0] - rig.lid[0]) > 2 || Math.abs(c[1] - rig.lid[1]) > 2 || Math.abs(c[2] - rig.lid[2]) > 2) blinkIris++;
}
ok('闭眼后虹膜被眼皮色完全盖住（没有手画眼残留）', blinkIris === 0, String(blinkIris));
const mir = Uint8Array.from(paintFace(rig, { x: 0, y: 0 }, 0, 0, 0, 0, 0, 0, { irisMode: 'mirror' }));
ok('镜像模式右眼虹膜取左眼颜色', same(at(mir, 13, 13), at(base, 10, 13)), JSON.stringify([at(mir, 13, 13), at(base, 10, 13)]));
const dark = Uint8Array.from(paintFace(rig, { x: 0, y: 0 }, 0, 0, 0, 0, 0, 0, { irisDark: 1 }));
ok('加深模式虹膜比原皮肤更暗', lum(at(dark, 10, 13)) < lum(at(base, 10, 13)) - 20, JSON.stringify([at(dark, 10, 13), at(base, 10, 13)]));
const gr = Uint8Array.from(paintFace(rig, { x: 1, y: 0 }, 0, 0));
const gl = Uint8Array.from(paintFace(rig, { x: -1, y: 0 }, 0, 0));
ok('右看时左眼虹膜不越进鼻梁 u11', same(at(gr, 11, 13), at(base, 11, 13)), JSON.stringify(at(gr, 11, 13)));
ok('左看时右眼虹膜不越进鼻梁 u12', same(at(gl, 12, 13), at(base, 12, 13)), JSON.stringify(at(gl, 12, 13)));
ok('右看时右眼虹膜能到 u14（外眼角）', !same(at(gr, 14, 13), at(rig.blank, 14, 13)), JSON.stringify(at(gr, 14, 13)));
ok('左看时左眼虹膜能到 u9（外眼角）', !same(at(gl, 9, 13), at(rig.blank, 9, 13)), JSON.stringify(at(gl, 9, 13)));

/* decal 眼层：几何由 TNPmeme lidQuads/irisQuads 生成，顶点 8 float。
 * 默认只叠两只虹膜（睁眼），半闭才加眼皮/睫毛。 */
const skinLayers = buildFaceLayers(rig, { x: 0, y: 0 }, 0, 0);
const mirrorLayers = buildFaceLayers(rig, { x: 0, y: 0 }, 0, 0, { irisMode: 'mirror' });
const darkLayers = buildFaceLayers(rig, { x: 0, y: 0 }, 0, 0, { irisDark: 1 });
const vAt = (arr, i) => Array.from(arr.slice(i * 8, i * 8 + 8));
const vCount = (arr) => arr.length / 8;
ok('睁眼只叠两只虹膜（6 顶点/眼，不含眼皮）', vCount(skinLayers) === 12, String(vCount(skinLayers)));
ok('虹膜层落在脸面后、头发壳前（z=4.44）', vAt(skinLayers, 0)[2] > 4.3 && vAt(skinLayers, 0)[2] < 4.52, String(vAt(skinLayers, 0)[2]));
ok('decal 默认右眼虹膜采 x=5 的像素块', Math.abs(vAt(skinLayers, 6)[3] - (5.06 / 64)) < 1e-6, String(vAt(skinLayers, 6)[3]));
ok('decal 镜像后右眼虹膜采样翻到左眼块', vAt(mirrorLayers, 6)[3] < vAt(skinLayers, 6)[3] - 1e-4, `${vAt(mirrorLayers, 6)[3]} < ${vAt(skinLayers, 6)[3]}`);
const halfLayers = buildFaceLayers(rig, { x: 0, y: 0 }, 0.5, 0.5);
ok('半闭时加眼皮与睫毛（虹膜 12 + 眼皮 12 + 睫毛 12 顶点）', vCount(halfLayers) === 36, String(vCount(halfLayers)));
const lidFirst = Array.from({ length: vCount(halfLayers) }, (_, i) => vAt(halfLayers, i)).find((v) => Math.abs(v[2] - 4.45) < 1e-6);
ok('半闭眼皮从原睫毛行 12 起压（盖住旧眉）', lidFirst && Math.abs(lidFirst[1] - 28) < 1e-6, String(lidFirst && lidFirst[1]));
const gazeL = buildFaceLayers(rig, { x: -1, y: 0 }, 0, 0);
const gazeM = buildFaceLayers(rig, { x: -1, y: 0 }, 0, 0, { irisMode: 'mirror' });
ok('左右眼同向：左看时两只虹膜都向左', vAt(gazeL, 0)[0] < vAt(skinLayers, 0)[0] && vAt(gazeL, 6)[0] < vAt(skinLayers, 6)[0], `${vAt(gazeL, 0)[0]} / ${vAt(gazeL, 6)[0]}`);
ok('镜像只翻 UV，不反转眼动方向', Math.abs(vAt(gazeM, 0)[0] - vAt(gazeL, 0)[0]) < 1e-6 && Math.abs(vAt(gazeM, 6)[0] - vAt(gazeL, 6)[0]) < 1e-6);
ok('decal 加深后 iris shade 变小', vAt(darkLayers, 0)[5] < vAt(skinLayers, 0)[5] - 0.1, `${vAt(darkLayers, 0)[5]} / ${vAt(skinLayers, 0)[5]}`);
/* 间距锁定：默认同向；解锁后左眼往左、右眼往右各让 gap/2，不能改变眼窝孔 */
const gapLayers = buildFaceLayers(rig, { x: 0, y: 0 }, 0, 0, { irisLock: false, irisGap: 1 });
ok('解锁虹膜间距后左眼外移', vAt(gapLayers, 0)[0] < vAt(skinLayers, 0)[0] - 0.4, `${vAt(gapLayers, 0)[0]} / ${vAt(skinLayers, 0)[0]}`);
ok('解锁虹膜间距后右眼外移', vAt(gapLayers, 6)[0] > vAt(skinLayers, 6)[0] + 0.4, `${vAt(gapLayers, 6)[0]} / ${vAt(skinLayers, 6)[0]}`);
ok('间距锁定默认不改变虹膜位置', Math.abs(vAt(buildFaceLayers(rig, { x: 0, y: 0 }, 0, 0, { irisLock: true, irisGap: 1 }), 0)[0] - vAt(skinLayers, 0)[0]) < 1e-6);
/* AtlasPicker 把虹膜拖成 2 宽时，眼窝自动变成 3 宽，不能只画 2 宽 */
const wide = { ...rig, iris: { ...rig.iris, w: 2 } };
const wideLayers = buildFaceLayers(wide, { x: 0, y: 0 }, 0, 0);
ok('虹膜 2 texel 时眼层仍是两只虹膜 quad', vCount(wideLayers) === 12, String(vCount(wideLayers)));

/* 3D 眼屏是可选实验，不再进主脸；这里只钉住它的落点，防止以后误接 */
const pair = buildEyePair({ sclera: rig.sclera, lid: rig.lid, iris: [181, 133, 152], eyeRect: rig.eye, irisRect: rig.iris });
ok('眼屏中心对齐两只眼窝 9.5 / 13.5', pair.centers[0] === -2.5 && pair.centers[1] === 1.5, JSON.stringify(pair.centers));
ok('虹膜静止位对齐 u10 / u13', pair.irisCenters[0] === -1.5 && pair.irisCenters[1] === 1.5, JSON.stringify(pair.irisCenters));
ok('眼屏落在眼带 y=26（不是睫毛行 28）', pair.eyeY === 26, String(pair.eyeY));
ok('眼屏不再铺纯色眼白（socket 0 顶点）', pair.socket.length === 0, String(pair.socket.length));

/* Steve：单行眼、没有睫毛行，仍应识别为眼带而不是把上一行当睫毛 */
const steve = readSkin('public/skins/default.png');
const sr = createFaceRig(steve);
ok('Steve 单行眼仍落在 y=12', sr.row === 12 && sr.eye.h === 1, `${sr.row}/${sr.eye.h}`);
ok('Steve 两只眼的深色列都擦掉', same(at(sr.blank, 9, 12), sr.sclera) && same(at(sr.blank, 10, 12), sr.sclera) && same(at(sr.blank, 13, 12), sr.sclera) && same(at(sr.blank, 14, 12), sr.sclera), JSON.stringify([at(sr.blank, 9, 12), at(sr.blank, 10, 12)]));
ok('Steve 眼睛上一行（额头）没动', same(at(steve, 9, 11), at(sr.blank, 9, 11)));

console.log(`\n${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);




