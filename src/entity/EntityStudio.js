/* EntityStudio · 最小可用版：一张贴图 + 骨架 + 片段，拖动时间看姿势
 * 贴图放在 public/entity/zombie.png（从 client.jar 解出来，不进仓库）
 */
//    GitHub@StarsailsClover
import { rigFor } from './parts.js';
import { buildRig, RIG_ROOT } from './rig.js';
import { poseAt } from './anim.js';
import { CLIPS } from './clips.js';
import { simulate, MOBS } from './ai.js';

const cv = document.getElementById('cv');
const ctx = cv.getContext('2d');
const sel = document.getElementById('clip');
const slider = document.getElementById('time');
const hud = document.getElementById('hud');
const aiBox = document.getElementById('ai');
const mobSel = document.getElementById('mob');
const S = 150;

let tex = null, cur = CLIPS.walk;

for (const [k, m] of Object.entries(MOBS)) {
  const o = document.createElement('option');
  o.value = k; o.textContent = m.name || k;
  mobSel.appendChild(o);
}

for (const k of Object.keys(CLIPS)) {
  const o = document.createElement('option');
  o.value = k; o.textContent = k;
  sel.appendChild(o);
}

function draw(time) {
  ctx.fillStyle = '#12151c';
  ctx.fillRect(0, 0, cv.width, cv.height);
  const s = RIG_ROOT.scale, [, ty] = RIG_ROOT.translate;
  const pose = poseAt(cur, time);
  const faces = buildRig(rigFor(mobSel.value === 'skeleton' ? 'skeleton' : 'zombie'), pose).filter((f) => f.dir === 'north')
    .sort((a, b) => b.corners[0][2] - a.corners[0][2]);
  const px = (c) => (c[0] * s + 0.5) * S + cv.width / 2;
  const py = (c) => cv.height - 40 - (ty - c[1] * s) * S;

  for (const f of faces) {
    const xs = f.corners.map(px), ys = f.corners.map(py);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    const [u0, v0, u1, v1] = f.uv;
    if (!tex) { ctx.fillStyle = '#556'; ctx.fillRect(x0, y0, x1 - x0, y1 - y0); continue; }
    const col = document.createElement('canvas');
    col.width = Math.max(1, Math.round(x1 - x0)); col.height = Math.max(1, Math.round(y1 - y0));
    col.getContext('2d').drawImage(tex, u0, v0, u1 - u0, v1 - v0, 0, 0, col.width, col.height);
    ctx.drawImage(col, x0, y0);
  }
  hud.textContent = `${cur.length}s · t=${time.toFixed(2)} · ${faces.length} 面`;
}

const img = new Image();
img.onload = () => { tex = img; draw(0); };
img.onerror = () => { hud.textContent = '缺 public/entity/zombie.png'; draw(0); };
function loadTex(kind) {
  const i = new Image();
  i.onload = () => { tex = i; draw(0); };
  i.onerror = () => { tex = null; hud.textContent = `缺 public/entity/${kind}.png`; draw(0); };
  i.src = `/entity/${kind}.png`;
}
loadTex('zombie');
mobSel.onchange = () => loadTex(mobSel.value === 'skeleton' ? 'skeleton' : 'zombie');
draw(0);

sel.onchange = () => { cur = CLIPS[sel.value]; slider.max = cur.length; slider.value = 0; draw(0); };

/* AI 演示：每帧推进 simulate()，片段与时间都跟着行为机走 */
let aiT = 0, last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (aiBox.checked) {
    aiT += dt;
    const r = simulate(MOBS[mobSel.value] || MOBS.zombie, aiT % 24);
    cur = CLIPS[r.clip] || CLIPS.idle;
    sel.value = r.clip;
    const t = r.time % cur.length;
    slider.max = cur.length; slider.value = t;
    hud.dataset.ai = `${r.state} · ${r.dist.toFixed(1)}格`;
    draw(t);
    hud.textContent = `${(MOBS[mobSel.value] || MOBS.zombie).name} · ${r.clip} · ${r.state} · 距离 ${r.dist.toFixed(1)} 格`;
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
slider.oninput = () => draw(+slider.value);
