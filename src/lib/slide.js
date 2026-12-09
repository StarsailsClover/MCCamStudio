/* 1280×960 幻灯片合成：三次 GL 渲染（角色 / 解剖 / 双眼）+ 排版
   GL 画布无绘制缓存，每个场景必须渲染后立刻贴图。 */
import { glCanvas, beginFrame, drawTexMesh, projectPoint, CANVAS_SIZE } from './gl.js';
import { charCamera, charBBox } from './character.js';
// GitHub@StarsailsClover
import { anatomyCamera, drawAnatomy, anatomyExtent } from './anatomy.js';
import { eyeCamera, drawEyePair, eyeExtent } from './eyescene.js';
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
  return {
    roll: (p.roll * Math.PI / 180) * e + Math.sin(t * 1.3) * 0.006,
    pitch: (p.pitch * Math.PI / 180) * e,
    yaw: p.yaw * Math.PI / 180,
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

export function drawSlide(ctx, S) {
  const { t, p, meshes, texFor, anchors } = S;
  const e = env(t);
  const pose = poseAt(p, t);
  const step = e > 0.4 ? p.eye : 0;

  ctx.clearRect(0, 0, SLIDE.W, SLIDE.H);
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, SLIDE.W, SLIDE.H);

  // ── 角色
  const head = charCamera(pose);
  beginFrame();
  drawTexMesh(meshes.char, head, texFor(step));
  const charMap = mapper(head, charBBox(head), 800, 150, 468, 730, 'cover', head.head);
  charMap.draw(ctx);

  // ── 解剖图
  const ac = anatomyCamera();
  beginFrame();
  drawAnatomy(meshes.anatomy, ac);
  const anatMap = mapper(ac, anatomyExtent(ac), 292, 150, 470, 360);
  anatMap.draw(ctx);

  // ── 双眼面板
  ctx.fillStyle = '#e9e7e3';
  ctx.fillRect(65, 623, 420, 237);
  const ec = eyeCamera();
  const offL = e * 1.55, offR = 0;
  beginFrame();
  drawEyePair(meshes.eyes, ec, offL, offR);
  const eyeMap = mapper(ec, eyeExtent(ec), 78, 632, 394, 219);
// GitHub@StarsailsClover
  eyeMap.draw(ctx);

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
  const nvTip = anatMap.map([-19.2, 7.0, 15.1]);
  const pulley = anatMap.map([11.8, 9.4, 13.6]);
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

  // 虹膜十字：位置由投影得到
  ctx.save();
  ctx.setLineDash([7, 6]); ctx.lineWidth = 2; ctx.strokeStyle = RED;
  const pL = eyeMap.map([-5.4, offL, 1.5]);
  const pR = eyeMap.map([5.4, offR, 1.5]);
  const mid = eyeMap.map([0, 0, 1.5]);
  const tilt = e * 0.05;
  ctx.beginPath();
  ctx.moveTo(78, mid[1] + (78 - mid[0]) * tilt);
  ctx.lineTo(472, mid[1] + (472 - mid[0]) * tilt);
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
