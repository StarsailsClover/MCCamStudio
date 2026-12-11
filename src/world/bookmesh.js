/* L4 附魔台几何动画：书 + 环绕符文。
 * 书参考 26.4 BookModel 的 7 个盒子，当前实现是平摊的 5 个盒子；符文用 spell_0..7 的 billboard，
 * 几何都写进地形顶点格式（11 float），走同一个图集和后端，不另开管线。
 */
//    GitHub@StarsailsClover
import { faceUV } from '../entity/boxUV.js';
import { mat } from '../lib/mat4.js';

const BOOK_TEX = 'entity/enchantment/enchanting_table_book';

/* 说明：26.4 的 BookModel 是竖着摆的 7 个盒子，再用 Z 轴 80° 倾斜；
 * 我们把它改写成「平摊在桌面上的书」——两片封面 + 两叠书页 + 书脊，
 * 仍然用原版 enchanting_table_book 贴图的 cover/page 区域。 */
const CUBE_FACES = {
  up: (x0, y0, z0, x1, y1, z1) => [[x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0]],
  down: (x0, y0, z0, x1, y1, z1) => [[x0, y0, z1], [x0, y0, z0], [x1, y0, z0], [x1, y0, z1]],
  north: (x0, y0, z0, x1, y1, z1) => [[x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [x0, y0, z0]],
  south: (x0, y0, z0, x1, y1, z1) => [[x0, y0, z1], [x0, y1, z1], [x1, y1, z1], [x1, y0, z1]],
  west: (x0, y0, z0, x1, y1, z1) => [[x0, y0, z0], [x0, y1, z0], [x0, y1, z1], [x0, y0, z1]],
  east: (x0, y0, z0, x1, y1, z1) => [[x1, y0, z1], [x1, y1, z1], [x1, y1, z0], [x1, y0, z0]],
};

const COVER_L = { up: [0, 0, 14, 10], down: [0, 0, 14, 10], north: [0, 0, 14, 1], south: [0, 0, 14, 1], west: [0, 0, 1, 10], east: [0, 0, 1, 10] };
const COVER_R = { up: [14, 0, 28, 10], down: [14, 0, 28, 10], north: [14, 0, 28, 1], south: [14, 0, 28, 1], west: [27, 0, 28, 10], east: [27, 0, 28, 10] };
/* 书页贴图 y18-20 是黑色留白，采样进去会变成书页上的黑带；只取 y11-18 的纸面 */
const PAGE_L = { up: [1, 11, 15, 18], down: [1, 11, 15, 18], north: [1, 11, 15, 12], south: [1, 11, 15, 12], west: [1, 11, 2, 18], east: [14, 11, 15, 18] };
const PAGE_R = { up: [17, 11, 31, 18], down: [17, 11, 31, 18], north: [17, 11, 31, 12], south: [17, 11, 31, 12], west: [17, 11, 18, 18], east: [30, 11, 31, 18] };
/* 暴露给回归测试：页面 UV 不能采到 y18 以下的黑色留白 */
export const BOOK_PAGE_RECTS = { PAGE_L, PAGE_R };
const SPINE = { up: [12, 0, 16, 10], down: [12, 0, 16, 10], north: [12, 0, 16, 1], south: [12, 0, 16, 1], west: [12, 0, 13, 10], east: [15, 0, 16, 10] };

/* 一个平放盒子：中心 + 尺寸（方块单位），面 UV 从 64×32 书贴图取 */
function box(out, cx, cy, cz, sx, sy, sz, rects, atlas, m, light) {
  const x0 = cx - sx / 2, x1 = cx + sx / 2;
  const y0 = cy - sy / 2, y1 = cy + sy / 2;
  const z0 = cz - sz / 2, z1 = cz + sz / 2;
  for (const dir of Object.keys(CUBE_FACES)) {
    const corners = CUBE_FACES[dir](x0, y0, z0, x1, y1, z1);
    const uvs = faceUV(dir, corners, rects[dir]);
    for (const k of [0, 1, 2, 0, 2, 3]) {
      const c = corners[k];
      const q = [
        m[0] * c[0] + m[4] * c[1] + m[8] * c[2] + m[12],
        m[1] * c[0] + m[5] * c[1] + m[9] * c[2] + m[13],
        m[2] * c[0] + m[6] * c[1] + m[10] * c[2] + m[14],
      ];
      out.push(q[0], q[1], q[2],
        atlas[0] + (uvs[k][0] / 64) * (atlas[2] - atlas[0]),
        atlas[1] + (uvs[k][1] / 32) * (atlas[3] - atlas[1]),
        1, 1, 1, 1, 1, light);
    }
  }
}

export function buildBookData(tables, time, uvOf, lightOf) {
  const out = [];
  if (!tables.length) return new Float32Array(0);
  const atlas = uvOf(BOOK_TEX);
  if (!atlas) return new Float32Array(0);
  const yRot = time * 0.18;
  const bob = Math.sin(time * 0.1) * 0.01;
  for (const tb of tables) {
    const m = mat.trs([tb.x + 0.5, tb.y + 0.82 + bob, tb.z + 0.5], yRot, 1);
    /* 分层要留真实间隙：封面顶 0.02、书页底 0.035、翻页纸底 0.073。
     * 之前页面压进封面、翻页纸又贴着页顶，深度接近时会出现“材质重合”的暗纹。 */
    const light = lightOf ? lightOf(tb) : 15 * 16;
    box(out, -0.245, 0.0, 0, 0.43, 0.04, 0.62, COVER_L, atlas, m, light);
    box(out, 0.245, 0.0, 0, 0.43, 0.04, 0.62, COVER_R, atlas, m, light);
    box(out, 0, 0.01, 0, 0.05, 0.04, 0.64, SPINE, atlas, m, light);
    box(out, -0.225, 0.05, 0, 0.38, 0.03, 0.54, PAGE_L, atlas, m, light);
    box(out, 0.225, 0.05, 0, 0.38, 0.03, 0.54, PAGE_R, atlas, m, light);
    /* 翻页纸：单独抬高，不再和左右页共面 */
    const flip = (time * 0.18) % 1;
    const fy = 0.075 + Math.sin(flip * Math.PI) * 0.045;
    box(out, -0.06 + flip * 0.12, fy, 0, 0.32, 0.004, 0.46, PAGE_L, atlas, m, light);
  }
  return new Float32Array(out);
}

export function buildGlyphData(tables, time, uvOf, eye) {
  const out = [];
  if (!tables.length) return new Float32Array(0);
  const spell = [];
  for (let i = 0; i < 8; i++) {
    const r = uvOf(`particle/spell_${i}`);
    if (r) spell.push(r);
  }
  if (!spell.length) return new Float32Array(0);
  for (const tb of tables) {
    const cx = tb.x + 0.5, cy = tb.y + 0.75, cz = tb.z + 0.5;
    for (let i = 0; i < 20; i++) {
      const life = 2.4;
      const ph = ((time + i * 0.37) % life) / life;
      const ang = i * 2.399 + time * 0.25;
      const r = 0.45 + ((i * 13) % 7) / 7 * 0.45;
      const x = cx + Math.cos(ang) * r;
      const z = cz + Math.sin(ang) * r;
      const y = cy + 0.25 + ph * 0.95;
      const size = 0.045 + 0.012 * Math.sin(i * 1.7 + time);
      const n = [eye[0] - x, 0, eye[2] - z];
      const nl = Math.hypot(n[0], n[2]) || 1;
      n[0] /= nl; n[2] /= nl;
      const right = [n[2], 0, -n[0]];
      const rect = spell[i % spell.length];
      const alpha = Math.sin(Math.PI * ph) * 0.85;
      const corners = [
        [x - right[0] * size, y - size, z - right[2] * size],
        [x + right[0] * size, y - size, z + right[2] * size],
        [x + right[0] * size, y + size, z + right[2] * size],
        [x - right[0] * size, y + size, z - right[2] * size],
      ];
      const uvs = [[rect[0], rect[3]], [rect[2], rect[3]], [rect[2], rect[1]], [rect[0], rect[1]]];
      for (const k of [0, 1, 2, 0, 2, 3]) {
        const c = corners[k];
        out.push(c[0], c[1], c[2], uvs[k][0], uvs[k][1], 1, alpha, 0.62, 0.42, 1, 1000);
      }
    }
  }
  return new Float32Array(out);
}
