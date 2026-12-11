/* 世界里的生物（人类的僵尸 / 骷髅 / 尸壳 / 溺尸）
 *
 * 顶点格式与角色完全一致（pos3 uv2 shade bone overlay），所以后端不用新管线，
 * 只是换一份几何、换一张图集、按骨矩阵摆一次。
 *
 * 模型空间是原版 ModelPart 的坐标系：y 向下、单位 1/16 格、脚在 y=24。
 * 因此骨矩阵里带着「翻转 + 0.9375 缩放 + 抬高 1.5」，顶点直接存原版角点，
 * 和 src/entity/rig.js 的角点一一对应，列主序与 src/lib/mat4.js 相同。
 */
//    GitHub@StarsailsClover
import { buildRig } from '../entity/rig.js';
import { faceUV } from '../entity/boxUV.js';
import { rigFor } from '../entity/parts.js';
import { BONE_INDEX } from '../lib/charGeom.js';
import { ANIMAL_PARTS, SHEEP_WOOL_PARTS } from '../entity/animalParts.js';
import { mat } from '../lib/mat4.js';

/* 每种生物：骨架表、手臂静止角（26.4 原版：僵尸 -π/2.25 = -80°，骷髅垂手 0°）。
 * 贴图格子由 public/entity/atlas.json 给出，几何 UV 在这里加上格子偏移。 */
export const MOB_KINDS = {
  zombie: { rig: 'zombie', arms: -80 },
  husk: { rig: 'zombie', arms: -80 },
  drowned: { rig: 'zombie', arms: -80 },
  skeleton: { rig: 'skeleton', arms: 0 },
  /* 苦力怕：四条腿各有自己的枢轴，正好借用 rarm/larm/rleg/lleg 四个骨槽
   * （骨索引本来就没有语义，只要枢轴对得上）。 */
  /* 存档里的四足动物：盒子全在 animalParts.js，骨架就是根骨一层（没有可动骨），
   * 所以它们只会站着——原版的四腿摆动是 setupAnim 的动画，不该由「读存档」这一段伪造。 */
  pig: { parts: ANIMAL_PARTS.pig, arms: 0 },
  cow: { parts: ANIMAL_PARTS.cow, arms: 0 },
  /* 羊的毛层：Sheared=0 时是同一只羊的第二层几何，图集在另一格 */
  sheep: { parts: [...ANIMAL_PARTS.sheep, ...SHEEP_WOOL_PARTS], arms: 0 },
  chicken: { parts: ANIMAL_PARTS.chicken, arms: 0 },
  armor_stand: { parts: rigFor('armor_stand'), arms: 0 },
  creeper: {
    rig: 'creeper', arms: 0, fourLegs: true,
    pivot: {
      head: [0, 6, 0], body: [0, 6, 0],
      rarm: [-2, 18, 4], larm: [2, 18, 4], rleg: [-2, 18, -4], lleg: [2, 18, -4],
    },
  },
};

/* 苦力怕的骨架：头 8³、身 8×12×4、四条 4×6×4 的腿。
 * 贴图是 64×32 的老材质，UV 照旧按 64 归一。 */
export const CREEPER_PARTS = [
  { name: 'head', tex: [0, 0], box: [-4, -8, -4, 8, 8, 8], pose: [0, 6, 0], parent: null },
  { name: 'body', tex: [16, 16], box: [-4, 0, -2, 8, 12, 4], pose: [0, 6, 0], parent: null },
  { name: 'leg_fl', tex: [0, 16], box: [-2, 0, -2, 4, 6, 4], pose: [-2, 18, -4], parent: null },
  { name: 'leg_fr', tex: [0, 16], box: [-2, 0, -2, 4, 6, 4], pose: [2, 18, -4], parent: null },
  { name: 'leg_bl', tex: [0, 16], box: [-2, 0, -2, 4, 6, 4], pose: [-2, 18, 4], parent: null },
  { name: 'leg_br', tex: [0, 16], box: [-2, 0, -2, 4, 6, 4], pose: [2, 18, 4], parent: null },
];

const BONE_OF = {
  head: BONE_INDEX.head, hat: BONE_INDEX.head,
  body: BONE_INDEX.body,
  right_arm: BONE_INDEX.rarm, left_arm: BONE_INDEX.larm,
  right_leg: BONE_INDEX.rleg, left_leg: BONE_INDEX.lleg,
  /* 苦力怕：键必须绑到「枢轴就在这条腿上」的那根骨（骨索引无语义，枢轴才是语义）。
     前左 / 后右一对，前右 / 后左一对——原版就是对角的腿一起摆。 */
  leg_fl: BONE_INDEX.rleg, leg_br: BONE_INDEX.larm,
  leg_fr: BONE_INDEX.lleg, leg_bl: BONE_INDEX.rarm,
};

/* 面朝向 → 明暗：和角色几何用同一组常数（顶 1、底 0.5、前后 0.8、左右 0.62） */
const SHADE = { up: 1.0, down: 0.5, north: 0.8, south: 0.8, east: 0.62, west: 0.62 };

/* rig.js 的 buildRig 已经把 pivot 加进角点了，这里只把「面」拆成三角形 */
export function buildMobGeometry(kind, meta) {
  const spec = MOB_KINDS[kind];
  if (!spec) throw new Error(`未知生物：${kind}`);
  const cell0 = meta?.kinds?.[kind]?.cell || [0, 0];
  const AW = meta?.width || 64, AH = meta?.height || 64;
  const rig = buildRig(spec.parts || (spec.rig === 'creeper' ? CREEPER_PARTS : rigFor(spec.rig)));
  /* 手臂的静止角（僵尸平举）直接烘进角点：绕肩枢轴转一次，骨矩阵里就不再带这个角。
   * 这样手臂的朝向完全由这里的 CPU 数学决定，不再依赖骨矩阵在 GPU 上的解释。 */
  const armA = spec.arms * Math.PI / 180;
  const ca = Math.cos(armA), sa = Math.sin(armA);
  const swing = (c, pv) => {
    const dy = c[1] - pv[1], dz = c[2] - pv[2];
    return [c[0], pv[1] + dy * ca - dz * sa, pv[2] + dy * sa + dz * ca];
  };
  const out = new Float32Array(rig.length * 6 * 8);
  let o = 0;
  for (const f of rig) {
    /* 一个部位可以指到另一格图集（羊毛层），没有就落在本生物自己的格子 */
    const cell = f.cellKind ? (meta?.kinds?.[f.cellKind]?.cell || cell0) : cell0;
    const [u0, v0, u1, v1] = f.uv;
    /* 六个面各自「贴图往哪边走」——统一走 faceUV，别按角点顺序硬套 */
    const uv = faceUV(f.dir, f.corners, [u0, v0, u1, v1])
      .map(([u, v]) => [(u + cell[0]) / AW, (v + cell[1]) / AH]);
    const bone = BONE_OF[f.part] ?? BONE_INDEX.body;
    const sh = SHADE[f.dir] ?? 0.8;
    for (const k of [0, 1, 2, 0, 2, 3]) {
      let c = f.corners[k];
      if (f.part === 'right_arm') c = swing(c, ARM_PIVOT.rarm);
      else if (f.part === 'left_arm') c = swing(c, ARM_PIVOT.larm);
      out[o++] = c[0]; out[o++] = c[1]; out[o++] = c[2];
      out[o++] = uv[k][0]; out[o++] = uv[k][1];
      out[o++] = sh; out[o++] = bone; out[o++] = 0;
    }
  }
  return out.subarray(0, o);
}

/* 骨矩阵：六根骨各 16 float。piv 用原版 pivot，角用「度」。
 * A 在模型空间（y 向下）里绕枢轴转；B 再把它翻成世界方向：T(0,1.5,0)·P·A。 */
/* 26.4：只有玩家有 0.9375（AvatarRenderer.scale），怪物一律 1/16。
 * LIFT 的 1.5 正好等于脚底 24/16，改回 1/16 后脚才真正贴地。 */
const S = 1 / 16;
const P = new Float32Array([S, 0, 0, 0, 0, -S, 0, 0, 0, 0, S, 0, 0, 0, 0, 1]);
const LIFT = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 1.5, 0, 1]);

export const ARM_PIVOT = { rarm: [-5, 2, 0], larm: [5, 2, 0] };

const PIVOT = {
  head: [0, 0, 0], body: [0, 0, 0],
  rarm: [-5, 2, 0], larm: [5, 2, 0],
  rleg: [-1.9, 12, 0], lleg: [1.9, 12, 0],
};

const D = Math.PI / 180;

/* pose: { head:[rx,ry,rz], rarm:[...], ... }，单位度；缺省用该生物的手臂静止角 */
export function mobBones(kind, pose = {}) {
  const spec = MOB_KINDS[kind] || MOB_KINDS.zombie;
  /* 角度统一用「度」：pose 里传进来的也是度，最后一步才乘 D */
  const ang = {
    head: pose.head || [0, 0, 0],
    body: pose.body || [0, 0, 0],
    /* 手臂静止角已经烘进几何了，这里默认给 0，pose 里的角度就是相对静止姿态的增量 */
    rarm: pose.rarm || [0, 0, 0],
    larm: pose.larm || [0, 0, 0],
    rleg: pose.rleg || [0, 0, 0],
    lleg: pose.lleg || [0, 0, 0],
  };
  const out = new Float32Array(6 * 16);
  for (const [name, idx] of Object.entries(BONE_INDEX)) {
    const [rx, ry, rz] = ang[name] || [0, 0, 0];
    const pv = (spec.pivot && spec.pivot[name]) || PIVOT[name] || [0, 0, 0];
    const A = mat.pivotTrs(pv, rx * D, ry * D, rz * D);
    out.set(mat.mul(mat.mul(LIFT, P), A), idx * 16);
  }
  return out;
}

/* 走路循环 —— 照 26.4 的公式，不额外加戏：
 *   LivingEntity.updateWalkAnimation: targetSpeed = min(distance_per_tick * 4, 1)
 *                                    walkAnimation.update(targetSpeed, 0.4, 1) → position += speed
 *   HumanoidModel: 腿 = cos(pos * 0.6662) * 1.4 * speed，臂 = cos(pos * 0.6662 + π) * 2.0 * speed * 0.5
 * speed 对距离是线性的，饱和于 0.25 格/tick（= 5 格/秒），所以慢走时腿摆很小。
 * 相位：每 tick 前进 min(4d,1)，乘 0.6662 后 = 2.665 rad/格（不到饱和区）。
 * 原版没有 body/head 的左右摆，这里也不加。
 * anim = { walk: 每秒走多少格, phase: 起始相位 }；返回的角是「相对静止姿态的增量」（度）。 */
export function mobAnimPose(kind, anim, t) {
  if (!anim || !anim.walk) return null;
  const speed = Math.min(anim.walk / 5, 1);          /* min(4·d, 1)，d = walk/20 */
  const p = (anim.phase || 0) + t * anim.walk * 2.665;
  const s = Math.sin(p), c = Math.cos(p);
  const leg = 1.4 * speed / D;                        /* 1.4 rad → 度 */
  const arm = 1.0 * speed / D;                        /* 2.0 * speed * 0.5 */
  const pose = {
    rleg: [s * leg, 0, 0],
    lleg: [-s * leg, 0, 0],
  };
  if (kind === 'creeper') {
    /* 四腿：对角同相（CreeperModel 同样是 1.4·speed，没有加粗） */
    pose.rleg = [s * leg, 0, 0];
    pose.larm = [s * leg, 0, 0];
    pose.lleg = [-s * leg, 0, 0];
    pose.rarm = [-s * leg, 0, 0];
  } else if (kind === 'skeleton') {
    /* 骷髅用 HumanoidModel 的臂，和腿反相 */
    pose.rarm = [-s * arm, 0, 0];
    pose.larm = [s * arm, 0, 0];
  } else {
    /* 僵尸：animateZombieArms 覆盖了走路臂，只剩 bobModelPart ±0.05 rad 的呼吸 */
    pose.rarm = [c * 2.9, 0, 0];
    pose.larm = [c * 2.9, 0, 0];
  }
  return pose;
}

/* 折线路径：累积长度只算一次，缓存在 motion 上 */
function prepPath(mt) {
  if (mt._cum) return mt;
  const p = mt.path || [];
  const cum = [0];
  for (let i = 1; i < p.length; i++) cum.push(cum[i - 1] + Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]));
  mt._cum = cum;
  mt._len = cum[cum.length - 1] || 0;
  return mt;
}

function samplePath(mt, d) {
  const p = mt.path, cum = mt._cum, n = p.length;
  if (!n) return [0, 0];
  if (n === 1 || !mt._len) return [p[0][0], p[0][1]];
  let i = 1;
  while (i < n - 1 && cum[i] < d) i++;
  const t0 = cum[i - 1], t1 = cum[i];
  const k = t1 > t0 ? (d - t0) / (t1 - t0) : 0;
  const a = p[i - 1], b = p[i];
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
}

/* 这一帧每只生物站在哪、朝哪：位置只由时间决定，同一时刻导两次一定同帧。
   yaw 用「再往前 0.35 格」的方向算，转角处自然有一点平滑，不用另存状态。
   snap 时把 y 贴到该列最高实心方块上，上下台阶跟着地形走。 */
export function MOBS_SAMPLE(mobs, t, world) {
  return mobs.map((m) => {
    const mt = m.motion;
    /* 没有路径也要返回副本：场景会往这一帧的 x/z 上叠击退位移，
       直接复用原对象的话，静止的生物每帧都会再被推一段。 */
    if (!mt) return { ...m };
    prepPath(mt);
    /* 死掉的生物要停在原地：路径距离按「死的那一刻」封顶，
       这样仍是场景时钟的纯函数，同一个 time 拍出来永远是同一帧。 */
    let tc = mt.freeze != null ? Math.min(t, mt.freeze) : t;
    /* 出手/受击的那一下脚是站住的：把已经过去的 hold 窗口从路径时钟里扣掉，
       时钟还是 t 的纯函数，只是中间被「暂停」过几段。 */
    if (mt.holds) for (const h of mt.holds) tc -= Math.min(Math.max(tc - h.at, 0), h.len);
    const raw = (mt.speed || 0) * (tc - (mt.start || 0));
    let d = 0;
    if (mt._len > 0) {
      d = mt.loop === false ? Math.max(0, Math.min(mt._len, raw)) : ((raw % mt._len) + mt._len) % mt._len;
    }
    const [x, z] = samplePath(mt, d);
    let ahead = d + 0.35;
    if (mt._len > 0) ahead = mt.loop === false ? Math.min(mt._len, ahead) : ahead % mt._len;
    let [x2, z2] = samplePath(mt, ahead);
    let dx = x2 - x, dz = z2 - z;
    /* 走到终点被 clamp 时「前方」没有位移，改看身后那一段，朝向才停得住 */
    if (dx * dx + dz * dz <= 1e-10) {
      const back = Math.max(0, d - 0.35);
      const [xb, zb] = samplePath(mt, back);
      dx = x - xb; dz = z - zb;
    }
    const yaw = dx * dx + dz * dz > 1e-10 ? Math.atan2(-dx, -dz) : (m.yaw || 0);
    let y = m.y;
    if (mt.snap !== false && world) {
      const top = world.topSolid(Math.floor(x), Math.floor(z));
      if (top != null) y = top + 1;
    }
    return { ...m, x, y, z, yaw };
  });
}

/* ── 世界侧动作片段 ────────────────────────────────────────────────
 * 骨骼名直接用 mobBones 的键（head/body/rarm/larm/rleg/lleg），
 * 角度仍是「相对静止姿态的增量」，所以僵尸的攻击是「从平举再往上一抡」。
 * fall 是整只生物绕脚下原点、绕身体侧轴（Z）的倾倒角，按原版 sqrt 缓动算；
 * tip 仍是任意倾角轨道（保留给手动摆镜头的场合）。
 */
export const WORLD_CLIPS = {
  /* 僵尸的手本来就烘成前伸，抬臂反而像投降：攻击做成「整个人往前一顶」，
     手臂只补一点点前推，头跟着低下去。 */
  attack: {
    length: 0.55, loop: false,
    /* 出手时脚要站住（hold 会把路径时钟往后推 clip 的时长），
       身体再往前蹭 0.1 格——不然前倾看起来像在冰上滑。 */
    hold: true,
    push: [[0, 0], [0.16, -0.1], [0.4, -0.04], [0.55, 0]],
    bones: {
      body: [[0, 0, 0, 0], [0.16, -9, 0, 0], [0.34, 4, 0, 0], [0.55, 0, 0, 0]],
      head: [[0, 0, 0, 0], [0.16, -6, 0, 0], [0.34, 3, 0, 0], [0.55, 0, 0, 0]],
      rarm: [[0, 0, 0, 0], [0.16, 6, 0, 0], [0.55, 0, 0, 0]],
      larm: [[0, 0, 0, 0], [0.16, 6, 0, 0], [0.55, 0, 0, 0]],
    },
  },
  /* 受伤要有「被推了一下」的感觉，所以除姿态外还带一条位移轨道（格）。 */
  hurt: {
    length: 0.45, loop: false,
    push: [[0, 0], [0.08, 0.13], [0.3, 0.24], [0.45, 0.24]],
    flash: [[0, 1], [0.18, 1], [0.34, 0], [0.45, 0]],
    bones: {
      body: [[0, 0, 0, 0], [0.08, 14, 0, 0], [0.45, 0, 0, 0]],
      head: [[0, 0, 0, 0], [0.08, 12, 0, 0], [0.45, 0, 0, 0]],
      rarm: [[0, 0, 0, 0], [0.08, -14, 0, 0], [0.45, 0, 0, 0]],
      larm: [[0, 0, 0, 0], [0.08, -14, 0, 0], [0.45, 0, 0, 0]],
    },
  },
  /* 苦力怕点火。原版不摆骨骼，只有两个数字在动：
   * fuse 走满 maxSwell=30 tick（1.5 s），swelling = fuse / (maxSwell - 2) = fuse / 28；
   * 真正的变形在 CreeperRenderer.scale 里，见 scene 的 swell 分支。 */
  swell: { length: 1.5, loop: false, fuse: [[0, 0], [1.5, 30]] },
  /* 死亡完全交给 fall：26.4 的 LivingEntityRenderer.setupRotations 里
   * fall = sqrt((deathTime - 1) / 20 * 1.6) clamp 1，再绕 Z 轴转 90°——
   * 是「侧着栽倒」加 sqrt 缓动，没有骨骼动作、没有预备下沉。 */
  death: { length: 1.0, loop: false, fall: 90 },
};

/* 不循环的轨道要「停住」，不能像 walk 那样按末帧取模 */
function sampleHold(track, time) {
  if (!track || !track.length) return [0, 0, 0];
  if (time <= track[0][0]) return track[0].slice(1);
  for (let i = 1; i < track.length; i++) {
    const row = track[i];
    if (time <= row[0]) {
      const prev = track[i - 1];
      const k = (time - prev[0]) / (row[0] - prev[0] || 1);
      return row.slice(1).map((v, j) => prev[j + 1] + (v - prev[j + 1]) * k);
    }
  }
  return track[track.length - 1].slice(1);
}

/* 片段时长（秒），给「按相位定格」用 */
export function clipLength(name) {
  return WORLD_CLIPS[name]?.length || 0;
}

/* 某个时刻的片段：{ pose, tip(弧度), push(格，沿身后方向), flash(0..1), scale } */
export function mobClipPose(name, time) {
  const c = WORLD_CLIPS[name];
  if (!c) return null;
  const len = c.length || 1;
  const tt = c.loop === false ? Math.min(len, Math.max(0, time)) : ((time % len) + len) % len;
  const pose = {};
  for (const [bone, track] of Object.entries(c.bones || {})) pose[bone] = sampleHold(track, tt);
  /* 原版：deathTime 以 tick 计，fall = sqrt((deathTime-1)/20*1.6) clamp 1 */
  const tip = c.fall
    ? c.fall * D * Math.min(1, Math.sqrt(Math.max(0, (tt * 20 - 1) / 20 * 1.6)))
    : (c.tip ? sampleHold(c.tip, tt)[0] * D : 0);
  const push = c.push ? sampleHold(c.push, tt)[0] : 0;
  const flash = c.flash ? sampleHold(c.flash, tt)[0] : 0;
  const scale = c.scale ? sampleHold(c.scale, tt)[0] : 1;
  /* 原版 getSwelling：lerp(oldSwell, swell, partial) / (maxSwell - 2)，
   * 分母是 28 不是 30——所以 fuse 走到 28 tick 就已经是「满胀」了。 */
  const swell = c.fuse ? sampleHold(c.fuse, tt)[0] / 28 : null;
  return { pose, tip, push, flash, scale, swell };
}
