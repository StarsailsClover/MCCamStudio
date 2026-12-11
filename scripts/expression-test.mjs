/* 表情：嘴形的像素级验收（不开浏览器）
 * 用法：node scripts/expression-test.mjs
 *
 * 表情不是「换几张贴图」，而是两个连续通道（mouth -1..1 / open 0..1）画出来的。
 * 所以能在这里逐像素钉：哪一格该是线色、哪一格该是口腔色、哪一格必须**不动**
 * （默认平嘴时不能凭空多出一条黑线 —— 那是把原版皮肤的脸改掉了）。
 */
import { createFaceRig, paintFace, paintMouthInto } from '../src/lib/face.js';

let pass = 0, fail = 0;
const ok = (n, c, extra = '') => {
  if (c) { pass++; console.log('  ok   ' + n); } else { fail++; console.log('  FAIL ' + n + (extra ? '  ' + extra : '')); }
};

const S = 64;
const at = (buf, x, y) => {
  const i = (y * S + x) * 4;
  return [buf[i], buf[i + 1], buf[i + 2], buf[i + 3]];
};
const same = (a, b) => a[0] === b[0] && a[1] === b[1] && a[2] === b[2];

/* 造一张合成皮肤：脸 8×8 填肤色，眼在 row 12（x9,10 / x13,14），眼白在 row 12 中间 */
const SKIN = [209, 142, 166, 255];
const IRIS = [120, 70, 92, 255];
const base = new Uint8Array(S * S * 4);
for (let y = 8; y <= 15; y++) for (let x = 8; x <= 15; x++) {
  const i = (y * S + x) * 4;
  base[i] = SKIN[0]; base[i + 1] = SKIN[1]; base[i + 2] = SKIN[2]; base[i + 3] = 255;
}
for (const x of [9, 10, 13, 14]) {
  const i = (12 * S + x) * 4;
  base[i] = IRIS[0]; base[i + 1] = IRIS[1]; base[i + 2] = IRIS[2]; base[i + 3] = 255;
}
const rig = createFaceRig(base);

ok('嘴线色取自脸区最暗的像素（不是硬编码）', same(rig.mouthLine, [120, 70, 92]), JSON.stringify(rig.mouthLine));
ok('口腔色是嘴线色压暗的', rig.mouthFill.every((v, i) => v === Math.round(rig.mouthLine[i] * 0.45)), JSON.stringify(rig.mouthFill));

const line = rig.mouthLine;
const fill = rig.mouthFill;

/* 默认（mouth 0 / open 0）：一行都不能画 */
const neutral = paintFace(rig, null, 0, 0, 0, 0);
let touched = 0;
for (let y = 13; y <= 15; y++) for (let x = 8; x <= 15; x++) if (!same(at(neutral, x, y), SKIN)) touched++;
ok('自然表情不会凭空多一条嘴（不动原版皮肤）', touched === 0, String(touched));

/* 微笑：嘴角上抬，中间在下 */
const smile = paintFace(rig, null, 0, 0, 1, 0);
ok('微笑：两个嘴角在上行', same(at(smile, 10, 13), line) && same(at(smile, 13, 13), line));
ok('微笑：中间在下行', same(at(smile, 11, 14), line) && same(at(smile, 12, 14), line));
ok('微笑：中间那格上行没被画（不然就是一张实心嘴）', same(at(smile, 11, 13), SKIN), JSON.stringify(at(smile, 11, 13)));
ok('嘴没画到脖子那一行（会被衣领盖掉）', same(at(smile, 11, 15), SKIN) && same(at(smile, 12, 15), SKIN));

/* 难过：反过来 */
const sad = paintFace(rig, null, 0, 0, -1, 0);
ok('难过：中间抬起来', same(at(sad, 11, 13), line) && same(at(sad, 12, 13), line));
ok('难过：嘴角垂下去', same(at(sad, 10, 14), line) && same(at(sad, 13, 14), line));
ok('难过：嘴角上行没被画', same(at(sad, 10, 13), SKIN));

/* 张嘴：中间两列挖成口腔 */
const open = paintFace(rig, null, 0, 0, 0, 1);
ok('张嘴：中间两列变成口腔色', same(at(open, 11, 13), fill) && same(at(open, 12, 14), fill));
ok('张嘴：嘴角还是肤色', same(at(open, 10, 14), SKIN) && same(at(open, 13, 13), SKIN));

/* 笑着张嘴：口腔 + 两个嘴角 */
const laugh = paintFace(rig, null, 0, 0, 1, 0.8);
ok('大笑：口腔还在', same(at(laugh, 11, 14), fill));
ok('大笑：加了嘴角', same(at(laugh, 10, 13), line) && same(at(laugh, 13, 13), line));

/* 阈值：0.2 不该触发（插值经过时会顺带闪一下） */
const weak = paintFace(rig, null, 0, 0, 0.2, 0.2);
ok('弱到 0.2 时不画嘴（插值路过也不闪）', same(at(weak, 10, 13), SKIN) && same(at(weak, 11, 14), SKIN));

/* 边界：不越出脸框 */
const big = paintFace(rig, null, 0, 0, 1, 1);
let outside = 0;
for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
  if (y >= 8 && y <= 15 && x >= 8 && x <= 15) continue;
  if (!same(at(big, x, y), [0, 0, 0])) outside++;
}
ok('嘴不会画到脸框外面', outside === 0, String(outside));

/* 和眨眼/虹膜互不干扰：眼睛那行不被嘴改 */
const both = paintFace(rig, { x: 0, y: 0 }, 1, 1, 1, 0);
ok('闭眼 + 微笑时眼睛那行仍是眼皮色（不是嘴色）', !same(at(both, 9, 12), line) && !same(at(both, 9, 12), fill),
  JSON.stringify(at(both, 9, 12)));

/* 眼屏模式：只画嘴，不碰眼白 */
const blankBuf = new Uint8Array(rig.blank);
const mouthOnly = paintMouthInto(blankBuf, rig, 1, 0);
ok('paintMouthInto 原地改同一个 buf（场景里靠它省一次分配）', mouthOnly === blankBuf);
ok('眼屏模式也画了嘴', same(at(mouthOnly, 10, 13), line));
ok('眼屏模式没把虹膜画回脸上', same(at(mouthOnly, 9, 12), [SKIN[0], SKIN[1], SKIN[2]]));

/* 数值容错 */
const junk = paintFace(rig, null, 0, 0, NaN, undefined);
ok('NaN / undefined 当 0 处理（不炸、不画）', same(at(junk, 10, 13), SKIN));
const clamped = paintFace(rig, null, 0, 0, 5, 9);
ok('越界值被夹住（5 → 1，9 → 1）', same(at(clamped, 10, 13), line) && same(at(clamped, 11, 13), fill));

console.log(`\n${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
