/* L4 附魔台几何动画：书 + 环绕符文。
 * 书严格照 26.4 `BookModel`：7 个盒子、原版 texOffs/尺寸/枢轴，再套渲染器的
 * translate(0.5,0.75+bob,0.5) · rotateZ(80°) · rotateY(-yRot) 与 1/16 模型缩放。
 * 早先的“平摊 5 盒”会把 14×7 的页面区域硬贴到桌面，纹路和比例都不对。
 */
//    GitHub@StarsailsClover
import { faceUV } from '../entity/boxUV.js';

const BOOK_TEX = 'entity/enchantment/enchanting_table_book';

/* ModelPart.Cube 的六个面；顺序与 boxUV.faceUV 的方向名一致 */
const CUBE_FACES = {
  up: (x0, y0, z0, x1, y1, z1) => [[x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0]],
  down: (x0, y0, z0, x1, y1, z1) => [[x0, y0, z1], [x0, y0, z0], [x1, y0, z0], [x1, y0, z1]],
  north: (x0, y0, z0, x1, y1, z1) => [[x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [x0, y0, z0]],
  south: (x0, y0, z0, x1, y1, z1) => [[x0, y0, z1], [x0, y1, z1], [x1, y1, z1], [x1, y0, z1]],
  west: (x0, y0, z0, x1, y1, z1) => [[x0, y0, z0], [x0, y1, z0], [x0, y1, z1], [x0, y0, z1]],
  east: (x0, y0, z0, x1, y1, z1) => [[x1, y0, z1], [x1, y1, z1], [x1, y1, z0], [x1, y0, z0]],
};

/* CubeListBuilder.addBox 的 UV 展开（与 Java ModelPart.Cube 相同）：
 *   u1=u+dz, u2=u1+dx, u3=u2+dx, u4=u3+dz, u5=u4+dx
 *   v1=v+dz, v2=v1+dy, v3=v2+dy
 * 面：down(u1,v..u2,v1) up(u2,v..u3,v1) north(u1,v1..u2,v2)
 *     south(u4,v1..u5,v2) west(u,v1..u1,v2) east(u3,v1..u4,v2)
 */
function boxRects(u, v, dx, dy, dz) {
  const u1 = u + dz, u2 = u1 + dx, u3 = u2 + dx, u4 = u3 + dz, u5 = u4 + dx;
  const v1 = v + dz, v2 = v1 + dy, v3 = v2 + dy;
  return {
    down: [u1, v, u2, v1],
    up: [u2, v, u3, v1],
    north: [u1, v1, u2, v2],
    south: [u4, v1, u5, v2],
    west: [u, v1, u1, v2],
    east: [u3, v1, u4, v2],
  };
}

/* 7 个盒子；坐标全部是 26.4 BookModel 的模型单位（1/16 方块） */
const BOXES = [
  { name: 'left_lid', tex: [0, 0], box: [-6, -5, -0.005, 6, 10, 0.005], pose: { x: 0, y: 0, z: -1, yaw: 0 } },
  { name: 'right_lid', tex: [16, 0], box: [0, -5, -0.005, 6, 10, 0.005], pose: { x: 0, y: 0, z: 1, yaw: 0 } },
  { name: 'seam', tex: [12, 0], box: [-1, -5, 0, 2, 10, 0.005], pose: { x: 0, y: 0, z: 0, yaw: Math.PI / 2, fixed: true } },
  { name: 'left_pages', tex: [0, 10], box: [0, -4, -0.99, 5, 8, 0.99], pose: { x: 0, y: 0, z: 0, yaw: 0 } },
  { name: 'right_pages', tex: [12, 10], box: [0, -4, -0.01, 5, 8, 0.99], pose: { x: 0, y: 0, z: 0, yaw: 0 } },
  { name: 'flip_page1', tex: [24, 10], box: [0, -4, 0, 5, 8, 0.005], pose: { x: 0, y: 0, z: 0, yaw: 0 }, flip: true },
  { name: 'flip_page2', tex: [24, 10], box: [0, -4, 0, 5, 8, 0.005], pose: { x: 0, y: 0, z: 0, yaw: 0 }, flip: true },
];

/* 给回归测试导出页面实际 UV：页面盒子的 north/south 是纸面，up/down 是纸叠顶边 */
/* 翻页纸是双面纸片：原版 texOffs(24,10) 的展开会把背面 UV 推到 x34..39 的黑区，
 * 这里两面都锁在 24..29 的纸面，避免翻页时出现整片黑。 */
export const FLIP_RECTS = {
  up: [24, 10, 29, 10.01], down: [24, 10, 29, 10.01],
  north: [24, 10, 29, 18], south: [24, 10, 29, 18],
  west: [24, 10, 24.01, 18], east: [28.99, 10, 29, 18],
};
export const BOOK_PAGE_RECTS = {
  PAGE_L: boxRects(0, 10, 5, 8, 0.99),
  PAGE_R: boxRects(12, 10, 5, 8, 0.99),
  FLIP: FLIP_RECTS,
};

function rotY(x, z, a) {
  const c = Math.cos(a), s = Math.sin(a);
  return [c * x + s * z, -s * x + c * z];
}

/* 把一个模型盒写进地形顶点格式；part 是 BookModel 的 PartPose 运行时值 */
function addBox(out, def, part, base, atlas, light) {
  const [bx, by, bz, dx, dy, dz] = def.box;
  const x0 = bx, x1 = bx + dx, y0 = by, y1 = by + dy, z0 = bz, z1 = bz + dz;
  const rects = def.flip ? FLIP_RECTS : boxRects(def.tex[0], def.tex[1], dx, dy, dz);
  /* 封面外侧（south）在原版 UV 展开里落到 x34..40 的纯黑区；原版靠开合角度把它藏起来，
   * 这里显式锁到封面色块，避免任何角度出现黑面。 */
  if (def.name === 'left_lid' || def.name === 'right_lid') rects.south = rects.north;
  const yaw = part.yaw;
  for (const dir of Object.keys(CUBE_FACES)) {
    const corners = CUBE_FACES[dir](x0, y0, z0, x1, y1, z1);
    const uvs = faceUV(dir, corners, rects[dir]);
    for (const k of [0, 1, 2, 0, 2, 3]) {
      const c = corners[k];
      /* PartPose：先绕 Y 局部旋转，再平移到 (x,y,z) */
      let [rx, rz] = rotY(c[0], c[2], yaw);
      let px = rx + part.x;
      let py = c[1] + part.y;
      let pz = rz + part.z;
      /* 模型单位 → 方块，再套 base = R_y(-yRot) · R_z(80°) · translate */
      px *= 1 / 16; py *= 1 / 16; pz *= 1 / 16;
      let [qx, qy] = base.rotZ(px, py);
      let [wx, wz] = base.rotY(qx, pz);
      out.push(
        wx + base.tx, qy + base.ty, wz + base.tz,
        atlas[0] + (uvs[k][0] / 64) * (atlas[2] - atlas[0]),
        atlas[1] + (uvs[k][1] / 32) * (atlas[3] - atlas[1]),
        1, 1, 1, 1, 1, light,
      );
    }
  }
}

/* 26.4 BookModel.State.forAnimation + setupAnim 的完整口径 */
function bookState(time, open, flip) {
  const openness = (Math.sin(time * 0.02) * 0.1 + 1.25) * open;
  const p1 = Math.min(1, Math.max(0, (((flip + 0.25) % 1 + 1) % 1) * 1.6 - 0.3));
  const p2 = Math.min(1, Math.max(0, (((flip + 0.75) % 1 + 1) % 1) * 1.6 - 0.3));
  return {
    openness,
    pageFlip1: p1,
    pageFlip2: p2,
    leftLid: Math.PI + openness,
    rightLid: -openness,
    leftPages: openness,
    rightPages: -openness,
    page1: openness - 2 * openness * p1,
    page2: openness - 2 * openness * p2,
    slide: Math.sin(openness),
  };
}

export function buildBookData(tables, time, uvOf, lightOf, charPos = null) {
  const out = [];
  if (!tables.length) return new Float32Array(0);
  const atlas = uvOf(BOOK_TEX);
  if (!atlas) return new Float32Array(0);
  const bob = Math.sin(time * 0.1) * 0.01;
  for (const tb of tables) {
    /* 只有玩家角色能让书转过来；charPos 是角色脚底，不是相机，也不是附近的生物。 */
    const dx = charPos ? charPos[0] - (tb.x + 0.5) : 0;
    const dz = charPos ? charPos[2] - (tb.z + 0.5) : 0;
    const near = !!charPos && Math.hypot(dx, dz) < 8;
    const yRot = near ? Math.atan2(dx, dz) : time * 0.18;
    /* 没人时翻页更快，有人时保持原版的慢翻页。 */
    const state = bookState(time, 0.8, (time * (near ? 0.07 : 0.11)) % 1);
    const base = {
      tx: 0.5, ty: 0.78 + bob, tz: 0.5,
      rotZ: (x, y) => {
        const c = Math.cos(80 * Math.PI / 180), s = Math.sin(80 * Math.PI / 180);
        return [c * x - s * y, s * x + c * y];
      },
      rotY: (x, z) => rotY(x, z, -yRot),
    };
    const light = lightOf ? lightOf(tb) : 15 * 16;
    const parts = {
      left_lid: { x: 0, y: 0, z: -1, yaw: state.leftLid },
      right_lid: { x: 0, y: 0, z: 1, yaw: state.rightLid },
      seam: { x: 0, y: 0, z: 0, yaw: Math.PI / 2 },
      left_pages: { x: state.slide, y: 0, z: 0, yaw: state.leftPages },
      right_pages: { x: state.slide, y: 0, z: 0, yaw: state.rightPages },
      flip_page1: { x: state.slide, y: 0, z: 0, yaw: state.page1 },
      flip_page2: { x: state.slide, y: 0, z: 0, yaw: state.page2 },
    };
    for (const def of BOXES) {
      const p = parts[def.name];
      addBox(out, def, p, { ...base, tx: base.tx + tb.x, ty: base.ty + tb.y, tz: base.tz + tb.z }, atlas, light);
    }
  }
  return new Float32Array(out);
}

/* 原版银河文字是 SGA 字体，不是 spell 粒子。ascii_sga.png 是 16×16 的 8×8 字格：
 * 第 4 行 col1..15 = A..O，第 5 行 col0..10 = P..Z。 */
function sgaGlyphRect(uvOf, index) {
  const base = uvOf('font/ascii_sga');
  if (!base) return null;
  const i = ((index % 26) + 26) % 26;
  const col = i < 15 ? i + 1 : i - 15;
  const row = i < 15 ? 4 : 5;
  const sx = (base[2] - base[0]) / 16;
  const sy = (base[3] - base[1]) / 16;
  return [base[0] + col * sx, base[1] + row * sy, base[0] + (col + 1) * sx, base[1] + (row + 1) * sy];
}

export function buildGlyphData(tables, time, uvOf, eye) {
  const out = [];
  if (!tables.length) return new Float32Array(0);
  const sga = sgaGlyphRect(uvOf, 0);
  const spell = [];
  if (!sga) {
    for (let i = 0; i < 8; i++) {
      const r = uvOf(`particle/spell_${i}`);
      if (r) spell.push(r);
    }
  }
  if (!sga && !spell.length) return new Float32Array(0);
  /* 银河文字：每条符文从外圈生成，一边绕轴加速旋转，一边沿螺旋线被吸进书里；
   * 每条再拖 2 个残影，形成向内收束的星流，而不是原地向上飘。 */
  /* 原版附魔台同一时刻没有满屏字；28 条主字 + 每条 3 段残影太密，
   * 压到 9 条主字（总片数约为原来的 1/3），保留向内吸收的星流。 */
  const COUNT = 9;
  const LIFE = 2.8;
  const TRAIL = 3;
  for (const tb of tables) {
    const cx = tb.x + 0.5, cz = tb.z + 0.5;
    const bookY = tb.y + 0.78;
    for (let i = 0; i < COUNT; i++) {
      const base = i / COUNT;
      for (let k = 0; k < TRAIL; k++) {
        const ph = ((time / LIFE + base - k * 0.035) % 1 + 1) % 1;
        if (ph < 0.015 && k === 0) continue;
        const ang = i * 2.399 + time * 0.38 + ph * 7.5;
        const r = 1.15 * Math.pow(1 - ph, 1.25);
        const x = cx + Math.cos(ang) * r;
        const z = cz + Math.sin(ang) * r;
        const y = bookY + 0.2 + (1 - ph) * 0.62 + Math.sin(Math.PI * ph) * 0.1;
        const size = (0.135 - 0.06 * ph) * (1 - k * 0.2);
        const n = [eye[0] - x, 0, eye[2] - z];
        const nl = Math.hypot(n[0], n[2]) || 1;
        n[0] /= nl; n[2] /= nl;
        const right = [n[2], 0, -n[0]];
        const rect = sga ? sgaGlyphRect(uvOf, i * 7 + 3) : spell[i % spell.length];
        const alpha = Math.pow(Math.sin(Math.PI * ph), 0.65) * (1 - ph * 0.55) * (k === 0 ? 0.9 : 0.3 / k);
        if (alpha <= 0.005) continue;
        const corners = [
          [x - right[0] * size, y - size, z - right[2] * size],
          [x + right[0] * size, y - size, z + right[2] * size],
          [x + right[0] * size, y + size, z + right[2] * size],
          [x - right[0] * size, y + size, z - right[2] * size],
        ];
        const uvs = [[rect[0], rect[3]], [rect[2], rect[3]], [rect[2], rect[1]], [rect[0], rect[1]]];
        for (const q of [0, 1, 2, 0, 2, 3]) {
          const c = corners[q];
          out.push(c[0], c[1], c[2], uvs[q][0], uvs[q][1], 1, alpha, 0.72, 0.46, 1, 1000);
        }
      }
    }
  }
  return new Float32Array(out);
}
