/* E0 · boxUV 的黄金对照：不碰浏览器，纯算术
 * 1) 六面矩形都在 64×64 内、互不重叠、面积和 = 2(wh + wd + hd)
 * 2) 同一盒子换位置（u,v 平移）时，六面相对布局不变
 * 3) mirror 只在水平方向翻，v 不变
 */
//    GitHub@StarsailsClover
import { boxUV, boxCorners } from '../src/entity/boxUV.js';

let fail = 0;
const ok = (c, m) => { if (c) console.log('  ok ', m); else { console.log('  FAIL', m); fail++; } };

const boxes = [
  { u: 0, v: 0, w: 4, h: 12, d: 4, name: 'zombie 手臂' },
  { u: 16, v: 16, w: 8, h: 12, d: 4, name: 'zombie 头' },
  { u: 0, v: 16, w: 8, h: 12, d: 4, name: 'zombie 身体' },
  { u: 0, v: 16, w: 4, h: 12, d: 4, name: 'zombie 腿' },
];

for (const b of boxes) {
  const r = boxUV(b);
  let area = 0, inside = true;
  for (const [u0, v0, u1, v1] of Object.values(r)) {
    area += (u1 - u0) * (v1 - v0);
    if (u0 < 0 || v0 < 0 || u1 > 64 || v1 > 64 || u1 <= u0 || v1 <= v0) inside = false;
  }
  ok(inside, `${b.name}: 六面都在 64×64 内`);
  ok(area === 2 * (b.w * b.h + b.w * b.d + b.h * b.d), `${b.name}: 面积和 = 表面积（${area}）`);

  /* 不重叠：按像素格点检查 */
  const seen = new Set();
  let overlap = false;
  for (const [u0, v0, u1, v1] of Object.values(r)) {
    for (let x = u0; x < u1; x++) for (let y = v0; y < v1; y++) {
      const k = `${x},${y}`;
      if (seen.has(k)) overlap = true;
      seen.add(k);
    }
  }
  ok(!overlap, `${b.name}: 六面不重叠`);
}

/* 原版僵尸的已知锚点：north 面必须落在脸上/胸口上（贴图里就是眼睛和衣服的位置） */
{
  const head = boxUV({ u: 0, v: 0, w: 8, h: 8, d: 8 });
  const body = boxUV({ u: 16, v: 16, w: 8, h: 12, d: 4 });
  const arm = boxUV({ u: 40, v: 16, w: 4, h: 12, d: 4 });
  ok(String(head.north) === '8,8,16,16', 'zombie 头 north = (8,8)-(16,16)（脸）');
  ok(String(body.north) === '20,20,28,32', 'zombie 身 north = (20,20)-(28,32)（胸）');
  ok(String(arm.north) === '44,20,48,32', 'zombie 臂 north = (44,20)-(48,32)');
}

/* 平移不变 */
{
  const a = boxUV({ u: 0, v: 0, w: 8, h: 12, d: 4 });
  const b = boxUV({ u: 10, v: 6, w: 8, h: 12, d: 4 });
  const same = Object.keys(a).every((k) => a[k][0] + 10 === b[k][0] && a[k][1] + 6 === b[k][1]);
  ok(same, '同尺寸盒子平移后相对布局不变');
}

/* mirror */
{
  const n = boxUV({ u: 16, v: 16, w: 8, h: 12, d: 4 });
  const m = boxUV({ u: 16, v: 16, w: 8, h: 12, d: 4, mirror: true });
  const vSame = Object.keys(n).every((k) => n[k][1] === m[k][1] && n[k][3] === m[k][3]);
  const axis = 2 * 16 + 2 * (8 + 4);
  const uFlipped = Object.keys(n).every((k) => axis - n[k][2] === m[k][0] && axis - n[k][0] === m[k][2]);
  ok(vSame && uFlipped, 'mirror 只翻这个盒子的 u 展开带，v 不变');
  /* 原版左右腿共用 0,22 一段贴图，镜像后不能跳到 48..64 那块空图 */
  const leg = boxUV({ u: 0, v: 22, w: 4, h: 12, d: 4, mirror: true });
  ok(leg.north[0] >= 0 && leg.north[2] <= 16, '共用贴图的镜像腿仍落在 0..16');
}

/* 角点 */
{
  const c = boxCorners({ x: -2, y: 0, z: -2, w: 4, h: 12, d: 4 });
  ok(c.length === 8 && c[6][1] === 12, '盒子的 8 个角，y 向下为正');
}

console.log(fail ? `\n${fail} 项失败` : '\n全部通过');
process.exit(fail ? 1 : 0);
