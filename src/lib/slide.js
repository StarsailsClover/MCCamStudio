/* 1280×960 幻灯片合成：三次 GL 渲染（角色 / 解剖 / 双眼）+ 排版
   GL 画布无绘制缓存，每个场景必须渲染后立刻贴图。 */
import { glCanvas, beginFrame, drawTexMesh, projectPoint, CANVAS_SIZE } from './gl.js';
import { charCamera, charBBox, pivotRot } from './character.js';
import { irisOffsets } from './lid.js';
// GitHub@StarsailsClover
import { drawEyeScene, eyeMap } from './eyeScene.js';

import { anchorToWorld } from './skin.js';

export const SLIDE = { W: 1280, H: 960 };
const INK = '#141418';
const RED = '#c0392b';

export function env(t) {
  const a = 0.6, b = 1.5, c = 6.3, d = 7.3;
  if (t <= a) return 0;
  if (t < b) { const k = (t - a) / (b - a); return k * k * (3 - 2 * k); }
  if (t <= c) return 1;
  if (t < d) { const k = 1 - (t - c) / (d - c); return k * k * (3 - 2 * k); }
  return 0;
}

export function poseAt(p, t) {
  const e = env(t);
  const trem = Math.sin(t * 17.3) * 0.0032 + Math.sin(t * 23.7 + 2.1) * 0.0016; // 畏惧般的细颤
  const breath = Math.sin(t * 0.85) * 0.0055;
  const sw = Math.sin(t * 1.75 * Math.PI / 2);            // 双臂循环（约 3.6s 一圈）
  const sw2 = Math.sin(t * 1.75 * Math.PI / 2 - 0.9);
  return {
    roll: (p.roll * Math.PI / 180) - 0.105 + breath * 0.5 + trem * 0.8,
    pitch: (p.pitch * Math.PI / 180) - 0.265 + breath * 0.7 + trem * 0.55,
    yaw: p.yaw * Math.PI / 180,
    arms: {
      r: pivotRot([-6, 24, 0], sw * 0.048, sw * 0.030),
      l: pivotRot([6, 24, 0], -sw2 * 0.044, -sw2 * 0.028),
    },
  };
}

/* 由投影包围盒定位：mode='cover' 时按宽度铺满、纵向溢出（角色下半身出画） */
function mapper(cam, bbox, x, y, w, h, mode = 'contain', model) {
  const MM = model || cam.model;
  const bw = Math.max(1, bbox[2] - bbox[0]);
  const bh = Math.max(1, bbox[3] - bbox[1]);
  const sc = mode === 'cover' ? w / bw : Math.min(w / bw, h / bh);
  const dx = x + (w - bw * sc) / 2;
  const dy = mode === 'cover' ? y : y + (h - bh * sc) / 2;
  return {
    sc,
    draw(ctx) {
      ctx.drawImage(glCanvas, bbox[0], bbox[1], bw, bh, dx, dy, bw * sc, bh * sc);
    },
    map(q) {
      const r = projectPoint(cam.proj, cam.view, MM, q);
      return [dx + (r[0] - bbox[0]) * sc, dy + (r[1] - bbox[1]) * sc];
    },
  };
}

const setFont = (ctx, w, size) => { ctx.font = `${w} ${size}px Inter, sans-serif`; };

/* 面部纹理放大的版面：按 texel 保持方形，两格并排居中 */
export function loupeLayout(face, box) {
  const half = Math.max(4, Math.floor(face.w / 2));
  const srcY = Math.max(8, face.y - 1);
  const srcH = Math.min(8 - (srcY - 8), face.h + 2);
  const gap = 12;
  const cell = (box.w - gap) / 2;
  const cellH = Math.min(box.h, cell * (srcH / half));
  const y = box.y + (box.h - cellH) / 2;
  return { half, srcY, srcH, gap, cell, cellH, x: box.x, y };
}

/* 面部纹理放大：左右两格各取 4 texel 宽，最近邻放大（和参考片一样是硬像素） */
export function drawFaceLoupe(ctx, canvas, L, face) {
  const prev = ctx.imageSmoothingEnabled;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(canvas, face.x, L.srcY, L.half, L.srcH, L.x, L.y, L.cell, L.cellH);
  ctx.drawImage(canvas, face.x + L.half, L.srcY, L.half, L.srcH, L.x + L.cell + L.gap, L.y, L.cell, L.cellH);
  ctx.imageSmoothingEnabled = prev;
}

export function drawSlide(ctx, S) {
  const { t, p, meshes, texFor, anchors, blink = { L: 0, R: 0 } } = S;
  const e = env(t);
  const pose = poseAt(p, t);
  const step = 0;   // 迷因版：双眼正常，不做患侧位移

  ctx.clearRect(0, 0, SLIDE.W, SLIDE.H);
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, SLIDE.W, SLIDE.H);

  // ── 角色
  const head = charCamera(pose);
  beginFrame();
  drawTexMesh(meshes.char, head, texFor(step));
  if (meshes.arms) {
    if (meshes.arms.r) drawTexMesh(meshes.arms.r, { ...head, head: pose.arms.r }, texFor(step));
    if (meshes.arms.l) drawTexMesh(meshes.arms.l, { ...head, head: pose.arms.l }, texFor(step));
  }
  // 眼睑 + 睫毛：3D 平面叠在脸前，位移是连续量
  if (meshes.lid && meshes.lid.count) drawTexMesh(meshes.lid, head, S.texLid);
  if (meshes.lash && meshes.lash.count) drawTexMesh(meshes.lash, head, S.texLash);
  if (meshes.iris && meshes.iris.count && S.texIris) drawTexMesh(meshes.iris, head, S.texIris);
  // 取景框用「基准姿态」算，idle（低头/颤抖/摆臂）不改变人物在画面里的位置和大小
  const cam0 = charCamera({ roll: (p.roll * Math.PI / 180), pitch: (p.pitch * Math.PI / 180), yaw: p.yaw * Math.PI / 180 });
  const charMap = mapper(head, charBBox(cam0), 800, 150, 468, 730, 'cover', head.head);
  charMap.draw(ctx);

  // ── 解剖图
  // ── 眼珠 / 肌肉：用户提供的 Minecraft 眼珠模型，逐帧驱动
  const scene = drawEyeScene({
    t,
    gaze: S.gaze ? (S.gaze.R.p - 0.5) * 1.5 : 0,
    gazeY: S.gaze ? (0.5 - S.gaze.R.q) * 0.6 : 0,
    stretch: 0.55,
    iris: S.eye ? S.eye.iris : null,
    halves: S.eye ? S.eye.halves : null,
    sclera: S.eye ? [S.eye.sclera, S.eye.sclera] : null,
  });
  ctx.drawImage(scene.canvas, 292, 150, 470, 360);
  const anatMap = eyeMap(scene, 292, 150, 470, 360);

  // ── 眼部面板：直接把面部纹理放大（左右各 4 texel），与参考片同构
  ctx.fillStyle = '#e9e7e3';
  ctx.fillRect(65, 623, 420, 237);
  const L = loupeLayout(S.face, { x: 78, y: 632, w: 394, h: 219 });
  if (S.skin) drawFaceLoupe(ctx, S.skin, L, S.face);
  // 虹膜层：皮肤自带的眼白作底，虹膜作为独立一层，按逐帧轨迹在眼窝里滑动
  // 目的坐标取整像素，宽度恒为 1 texel —— 否则最近邻放大会「抽搐扩散」
  if (S.skin && S.lid && S.lid.eyes && S.gaze) {
    const { eyes, iris } = S.lid;
    const px = (u) => L.x + (u - S.face.x) / L.half * L.cell + ((u - S.face.x) >= L.half ? L.gap : 0);
    const py = (v) => L.y + (v - L.srcY) / L.srcH * L.cellH;
    const tw = Math.round(L.cell / L.half), th = Math.round(L.cellH / L.srcH);
    const room = Math.max(0, eyes[0].w - iris.w);
    const D = irisOffsets(eyes, iris, S.gaze.L.p, S.irisLock !== 0, S.irisGap);
    const V = S.vRange ?? 0.55;
    const offL = iris.x - eyes[0].x;
    const offR = eyes[1].w - iris.w - offL;
    const prev = ctx.imageSmoothingEnabled;
    ctx.imageSmoothingEnabled = false;
    [S.gaze.L, S.gaze.R].forEach((g, i) => {
      const e = eyes[i];
      const srcX = i === 0 ? iris.x : e.x + offR;
      const off = i === 0 ? D.L : D.R;
      const dx = Math.round(px(e.x) + off * (L.cell / L.half)) + Math.round(off * 0) ; // 面板 x 取整
      const destX = px(e.x) + off * (L.cell / L.half);
      const destY = py(e.y) + (g.q - 0.5) * V * th;
      ctx.save();
      ctx.beginPath();
      ctx.rect(Math.round(px(e.x)), Math.round(py(e.y)), Math.round(e.w * (L.cell / L.half)), Math.round(e.h * th));
      ctx.clip();
      ctx.drawImage(S.skinRaw || S.skin, srcX, iris.y, iris.w, iris.h, destX, destY, tw + 0.5, Math.round(iris.h * th));
      ctx.restore();
    });
    ctx.imageSmoothingEnabled = prev;
  }
  if (S.skin && S.lid && S.lid.eyes) {
    const { eyes, lash, pL, pR } = S.lid;
    const px = (u) => L.x + (u - S.face.x) / L.half * L.cell + ((u - S.face.x) >= L.half ? L.gap : 0);
    const py = (v) => L.y + (v - L.srcY) / L.srcH * L.cellH;
    const tx = L.cell / L.half;                 // 一个 texel 在面板上的宽度
    const ty = L.cellH / L.srcH;
    const prev = ctx.imageSmoothingEnabled;
    ctx.imageSmoothingEnabled = false;
    [pL, pR].forEach((p, i) => {
      const e = eyes[i];
      const home = S.lid.mode === 'merged' ? e.y : lash.y;
      const lashTop = home + (e.y + e.h - lash.h - home) * p;
      // 让出来的地方补皮肤（brow 模式会连眉毛原位一起补）
      ctx.fillStyle = `rgb(${(S.lid.lidColor || [232, 205, 186]).map((v) => Math.round(v)).join(',')})`;
      const top = home;
      if (lashTop > top) ctx.fillRect(px(e.x), py(top), e.w * tx, (lashTop - top) * ty);
      // 睫毛：直接搬皮肤上的那 2×1 像素
      ctx.drawImage(S.skin, e.x, lash.y, e.w, lash.h, px(e.x), py(lashTop), e.w * tx, lash.h * ty);
    });
    ctx.imageSmoothingEnabled = prev;
  }

  // ── 文字
  ctx.textBaseline = 'alphabetic';
  setFont(ctx, 400, 62); ctx.fillStyle = INK; ctx.textAlign = 'center';
  ctx.fillText('Trochlear nerve palsy', SLIDE.W / 2, 70);

  ctx.textAlign = 'left';
  setFont(ctx, 400, 46); ctx.fillText('•', 40, 125);
  setFont(ctx, 300, 46); ctx.fillText('Normal function', 80, 125);

  setFont(ctx, 300, 34);
  ctx.fillText('Trochlear nerve', 51, 178);
  ctx.fillText('(CN IV)', 112, 214);

  // 标线
  const nvTip = anatMap([0, 0, -2.2]);          // 后方公共起点（滑车神经支配的上斜肌起点）
  const pulley = anatMap([0, 1.55, -1.05]);     // 上直肌/上斜肌的折点
  ctx.strokeStyle = INK; ctx.lineWidth = 1.2;
  ctx.beginPath(); ctx.moveTo(246, 226); ctx.lineTo(nvTip[0] - 6, nvTip[1] + 6); ctx.stroke();
  ctx.fillStyle = INK;
  ctx.beginPath(); ctx.arc(nvTip[0] - 6, nvTip[1] + 6, 2.1, 0, 7); ctx.fill();
  ctx.beginPath(); ctx.moveTo(pulley[0] + 6, pulley[1] - 4); ctx.lineTo(pulley[0] + 54, pulley[1] - 34); ctx.stroke();
  ctx.beginPath(); ctx.arc(pulley[0] + 6, pulley[1] - 4, 2.1, 0, 7); ctx.fill();
  setFont(ctx, 300, 34);
  ctx.fillText('Superior oblique', pulley[0] + 62, pulley[1] - 30);

  setFont(ctx, 300, 42);
  ctx.fillText('Right trochlear nerve palsy', 61, 575);

  setFont(ctx, 300, 40);
  ctx.fillText('Hypertropia & extorsion', 61, 928);

  // 虹膜十字：由纹理坐标换算到放大面板（同一套 UV，左右各一格）
  ctx.save();
  ctx.setLineDash([7, 6]); ctx.lineWidth = 2; ctx.strokeStyle = RED;
  const toPanel = ([u, v], left) => {
    const x0 = left ? L.x : L.x + L.cell + L.gap;
    const u0 = left ? S.face.x : S.face.x + L.half;
    return [x0 + (u - u0) / L.half * L.cell, L.y + (v - L.srcY) / L.srcH * L.cellH];
  };
  // 竖线落在两颗虹膜中心 x 上，水平线取同一高度严格水平；交点即虹膜正中
  const e2 = null;
  const xL = anchors.L[0];
  const xR = anchors.R[0];
  const pL = toPanel([xL, anchors.L[1]], true);
  const pR = toPanel([xR, anchors.R[1]], false);
  const yMid = (pL[1] + pR[1]) / 2;
  ctx.beginPath();
  ctx.moveTo(78, yMid);
  ctx.lineTo(472, yMid);
  ctx.stroke();
  for (const pt of [pL, pR]) {
    ctx.beginPath(); ctx.moveTo(pt[0], pt[1] - 74); ctx.lineTo(pt[0], pt[1] + 46); ctx.stroke();
  }
  ctx.restore();

  // ── 角色标注
  setFont(ctx, 300, 40); ctx.textAlign = 'center';
  const cap = 'Chin tuck and head tilt to compensate';
  const cw = ctx.measureText(cap).width;
  ctx.fillStyle = '#fff';
  ctx.fillRect(950 - cw / 2 - 14, 928 - 38, cw + 28, 52);
  ctx.fillStyle = INK;
  ctx.fillText(cap, 950, 928);
  ctx.textAlign = 'left';

  const sL = charMap.map(anchorToWorld(anchors.L));
  const sR = charMap.map(anchorToWorld(anchors.R));
  ctx.save();
  ctx.setLineDash([8, 7]); ctx.lineWidth = 2.2; ctx.strokeStyle = RED;
  const cyE = (sL[1] + sR[1]) / 2;
  const mx = (sL[0] + sR[0]) / 2;
  ctx.beginPath();
  ctx.moveTo(sL[0] - 96, cyE + (sL[0] - 96 - mx) * 0.045);
  ctx.lineTo(sR[0] + 96, cyE + (sR[0] + 96 - mx) * 0.045);
  ctx.stroke();
  for (const s of [sL, sR]) {
    ctx.beginPath(); ctx.moveTo(s[0], s[1] - 70); ctx.lineTo(s[0], s[1] + 48); ctx.stroke();
  }
// GitHub@StarsailsClover
  ctx.restore();
}
