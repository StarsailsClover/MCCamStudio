/* 眉毛：像素级验收（不开浏览器）
 * 用法：node scripts/brow-test.mjs
 *
 * 8×8 的脸上「生气」和「难过」是同一条嘴角弧线，区别只在眉毛。
 * 这里钉四件事：默认一格不动、平眉不许出斜边、生气/担心的斜坡方向相反、
 * 以及眉毛永远不许踩到眼睛那一行。
 */
import { createFaceRig, paintFace, paintBrowsInto } from '../src/lib/face.js';

let pass = 0, fail = 0;
const ok = (n, c, extra = '') => {
  if (c) { pass++; console.log('  ok   ' + n); } else { fail++; console.log('  FAIL ' + n + (extra ? '  ' + extra : '')); }
};

const S = 64;
const at = (buf, x, y) => {
  const i = (y * S + x) * 4;
  return [buf[i], buf[i + 1], buf[i + 2], buf[i + 3]];
};
const eq = (a, b) => a[0] === b[0] && a[1] === b[1] && a[2] === b[2];

/* 合成皮肤：脸 8×8 肤色，眼在 row 12（x9,10 / x13,14） */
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
const ROW = rig.browRow;

ok('眉毛和眼睛之间留了一行皮（贴着眼球画会看成眼窝）', ROW === rig.row - rig.iris.h - 1, `${ROW} / row ${rig.row} / iris.h ${rig.iris.h}`);
ok('眉色是算出来的，不是抄皮肤色', !eq([...rig.browColor, 255], SKIN), JSON.stringify(rig.browColor));
ok('眉色也不equals描边色（纯黑会像贴胶布）', !eq([...rig.browColor, 255], [120, 70, 92]), JSON.stringify(rig.browColor));
ok('眉色比肤色明显深（不是「看不见」的眉毛）', rig.browColor[0] < SKIN[0] - 40, `${rig.browColor[0]} vs ${SKIN[0]}`);

/* 默认：整张脸一格不动 */
{
  const buf = paintBrowsInto(new Uint8Array(base), rig, 0, 0);
  let touched = 0;
  for (let y = 8; y <= 15; y++) for (let x = 8; x <= 15; x++) {
    const a = at(buf, x, y), b = at(base, x, y);
    if (a[0] !== b[0] || a[1] !== b[1] || a[2] !== b[2]) touched++;
  }
  ok('默认（0/0）不动原版皮肤一格', touched === 0, String(touched));
}

/* 抬眉：一条平的横线，落在上一行 */
{
  const buf = paintBrowsInto(new Uint8Array(base), rig, 0, 1);
  ok('抬眉：眉毛整条抬到 ROW-1', eq(at(buf, 9, ROW - 1), rig.browColor) && eq(at(buf, 10, ROW - 1), rig.browColor));
  ok('抬眉：ROW 上不再有眉毛（是斜边就是 bug）', !eq(at(buf, 9, ROW), rig.browColor) && !eq(at(buf, 10, ROW), rig.browColor));
}

/* 生气：内端低（靠眼睛）、外端高 */
{
  const buf = paintBrowsInto(new Uint8Array(base), rig, -1, 0);
  ok('生气：左眉外端在 ROW-1', eq(at(buf, 9, ROW - 1), rig.browColor));
  ok('生气：左眉内端留在 ROW', eq(at(buf, 10, ROW), rig.browColor));
  ok('生气：右眉对称（内端 x13 在 ROW、外端 x14 在 ROW-1）',
    eq(at(buf, 13, ROW), rig.browColor) && eq(at(buf, 14, ROW - 1), rig.browColor));
}

/* 担心：和生气正好相反 */
{
  const buf = paintBrowsInto(new Uint8Array(base), rig, 1, 0);
  ok('担心：左眉内端抬到 ROW-1', eq(at(buf, 10, ROW - 1), rig.browColor));
  ok('担心：左眉外端留在 ROW', eq(at(buf, 9, ROW), rig.browColor));
  ok('担心和生气的像素图不一样', (() => {
    const a = paintBrowsInto(new Uint8Array(base), rig, -1, 0);
    const b = paintBrowsInto(new Uint8Array(base), rig, 1, 0);
    for (let y = 8; y <= 15; y++) for (let x = 8; x <= 15; x++) if (!eq(at(a, x, y), at(b, x, y))) return true;
    return false;
  })());
}

/* 永远不许踩到眼睛那一行 */
{
  for (const [b, h] of [[-1, 1], [1, 1], [-0.3, 0.3], [1, 0]]) {
    const buf = paintBrowsInto(new Uint8Array(base), rig, b, h);
    let eyeTouched = 0;
    for (let x = 9; x <= 14; x++) if (!eq(at(buf, x, rig.row), at(base, x, rig.row))) eyeTouched++;
    ok(`不踩眼睛（brow ${b} / 抬眉 ${h}）`, eyeTouched === 0, String(eyeTouched));
  }
}

/* 夹值与兜底 */
{
  const a = paintBrowsInto(new Uint8Array(base), rig, -9, 9);
  const b = paintBrowsInto(new Uint8Array(base), rig, -1, 1);
  let same = true;
  for (let y = 8; y <= 15; y++) for (let x = 8; x <= 15; x++) if (!eq(at(a, x, y), at(b, x, y))) same = false;
  ok('-9 / 9 被夹到 -1 / 1', same);
  const c = paintBrowsInto(new Uint8Array(base), rig, NaN, undefined);
  let touched = 0;
  for (let y = 8; y <= 15; y++) for (let x = 8; x <= 15; x++) if (!eq(at(c, x, y), at(base, x, y))) touched++;
  ok('NaN / undefined 当 0 处理（不炸、不画）', touched === 0, String(touched));
  const neg = paintBrowsInto(new Uint8Array(base), rig, 0, -2);
  ok('负的抬眉当 0', !eq(at(neg, 9, ROW - 1), rig.browColor));
}

/* 和整张脸的管线合起来：paintFace 传了新参数就真的画上去 */
{
  const withBrow = paintFace(rig, null, 0, 0, 0, 0, -1, 0);
  ok('paintFace 的第 7/8 个参数生效（生气）', eq(at(withBrow, 10, ROW), rig.browColor), JSON.stringify(at(withBrow, 10, ROW)));
  const old = paintFace(rig, null, 0, 0, 0, 0);
  ok('不带新参数时行为和以前一致（静止脸）', eq(at(old, 9, ROW - 1), SKIN) && eq(at(old, 10, ROW), SKIN));
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
