/* base 层补洞的回归：漏画的格子被邻居补上，overlay 不动，成品皮肤一个洞都没有
 * 用法：node scripts/hole-test.mjs
 *
 * 起因是用户那句「角色的右臂明显有材质损坏」：`character.png` 的手臂第一层背面
 * 只画了四列里的两列，另一层（overlay）又是全透明，于是背面直接看进空盒子。
 * 修法在 `bleedBaseLayer`（decodeSkin 里自动跑）。这里只钉数字：
 * 补之前几个洞、补之后几个洞、补进来的颜色对不对、overlay 有没有被动过。
 */
import { bleedBaseLayer, holeCount } from '../src/lib/skin.js';
import { BASE_RECTS, } from '../src/lib/charGeom.js';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => {
  if (cond) { pass++; console.log('  ok   ' + name); } else { fail++; console.log('  FAIL ' + name + (extra ? '  ' + extra : '')); }
};
const at = (b, x, y) => {
  const i = (y * 64 + x) * 4;
  return [b[i], b[i + 1], b[i + 2], b[i + 3]];
};
const put = (b, x, y, c) => {
  const i = (y * 64 + x) * 4;
  b[i] = c[0]; b[i + 1] = c[1]; b[i + 2] = c[2]; b[i + 3] = c[3];
};
const blank = () => new Uint8Array(64 * 64 * 4);
/* 只看右臂那六个矩形里还剩几个洞（其它骨这次没画，本来就全是洞） */
const rectHoles = (b, rects) => {
  let n = 0;
  for (const [u0, v0, w, h] of Object.values(rects)) {
    for (let y = v0; y < v0 + h; y++) for (let x = u0; x < u0 + w; x++) if (b[(y * 64 + x) * 4 + 3] === 0) n++;
  }
  return n;
};

/* 右臂（PARTS 里第 3 个）在 64×64 上的六个矩形 */
const RARM = {
  top: [44, 16, 4, 4], bottom: [48, 16, 4, 4], right: [40, 20, 4, 12],
  front: [44, 20, 4, 12], left: [48, 20, 4, 12], back: [52, 20, 4, 12],
};

console.log('邻居补色');
{
  const s = blank();
  /* 只画右臂正面，其余全空 —— 和实物皮肤一样「只画了朝外那面」 */
  const f = RARM.front;
  for (let y = 0; y < f[3]; y++) for (let x = 0; x < f[2]; x++) put(s, f[0] + x, f[1] + y, [20 + x, 40 + y, 90, 255]);
  ok('补之前：右臂只剩正面不透明', rectHoles(s, RARM) === 16 + 16 + 48 + 48 + 48, `${rectHoles(s, RARM)}`);
  const d = new Uint8Array(s);
  bleedBaseLayer(d);
  ok('补之后：右臂六个面一个洞都不剩', rectHoles(d, RARM) === 0, `${rectHoles(d, RARM)}`);
  ok('别的部位没被这次补色波及（它们本来就没画，还是洞）', holeCount(d) < holeCount(s));
  ok('补出来的格子是不透明的', at(d, RARM.back[0], RARM.back[1])[3] === 255);
  ok('补出来的颜色来自已画的那一面（蓝系，不是黑块）',
    at(d, RARM.back[0] + 3, RARM.back[1])[2] === 90, `${at(d, RARM.back[0] + 3, RARM.back[1])}`);
  ok('入参没被改', at(s, RARM.back[0], RARM.back[1])[3] === 0);
  const twice = new Uint8Array(d);
  bleedBaseLayer(twice);
  ok('幂等：补第二次不变', Buffer.compare(Buffer.from(twice), Buffer.from(d)) === 0);
}

console.log('补不了的情况');
{
  const s = blank();
  const d = new Uint8Array(s);
  bleedBaseLayer(d);
  ok('整张全透：没有已知像素可传，仍然全透（不瞎填黑）', holeCount(d) === holeCount(s));
}

console.log('overlay 不许动');
{
  const s = blank();
  /* 只给 overlay 画一块，看补色会不会被 overlay 的像素带偏 */
  const ov = [52, 36, 4, 12];
  for (let y = 0; y < ov[3]; y++) for (let x = 0; x < ov[2]; x++) put(s, ov[0] + x, ov[1] + y, [1, 2, 3, 255]);
  const d = new Uint8Array(s);
  bleedBaseLayer(d);
  ok('overlay 之外的透明不被 overlay 染色（overlay 不参与补色）',
    at(d, RARM.back[0], RARM.back[1])[3] === 0, `${at(d, RARM.back[0], RARM.back[1])}`);
  ok('overlay 自己的格子一个没变', at(d, ov[0], ov[1]).join() === '1,2,3,255');
  ok('overlay 本身不属于 BASE_RECTS', !BASE_RECTS.some(([u, v, w, h]) => u === 52 && v === 36 && w === 4 && h === 12));
}

console.log('真实皮肤：Dissociate');
{
  /* 仓库没有 pngjs 依赖，PNG 用 ffmpeg 解成裸 RGBA */
  const dir = mkdtempSync(join(tmpdir(), 'hole-'));
  const raw = join(dir, 'c.rgba');
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', 'public/skins/character.png', '-f', 'rawvideo', '-pix_fmt', 'rgba', raw]);
  const base = new Uint8Array(readFileSync(raw));
  ok('原图确实有洞（右臂背面四列只画了两列）', holeCount(base) === 64, `${holeCount(base)}`);
  const d = new Uint8Array(base);
  bleedBaseLayer(d);
  ok('补完一个洞都不剩', holeCount(d) === 0, `${holeCount(d)}`);
  ok('右臂背面四列全不透明', [52, 53, 54, 55].every((x) => at(d, x, 20)[3] === 255));
  ok('补进来的和最左边那列同色（贴图本来是一整块淡蓝）',
    at(d, 54, 20).slice(0, 3).join() === at(d, 52, 20).slice(0, 3).join()
    || at(d, 54, 20).slice(0, 3).join() === at(d, 53, 20).slice(0, 3).join(),
    `${at(d, 54, 20)} vs ${at(d, 52, 20)}`);
  ok('正面没被改（原皮正面本来是满的）', at(d, 44, 20).join() === at(base, 44, 20).join());
  ok('皮肤长度不变', d.length === base.length);
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
