/* BVH 导入：把动捕 / Blender 导出的骨骼动画转成本项目的一条时间轴轨道
 *
 * 只做「六根骨」的简化重定向。不做通用重定向器，因为 MCCamStudio 的角色没有
 * 肘膝关节，源骨骼一百多个关节里只有六个能落在目标骨上，其余全部丢弃——多写的
 * 映射没有落点。
 *
 * 重定向的核心是「去掉绑定姿势」：
 *   R_target(t) = R_source(t) · R_source(rest)⁻¹
 * rest 帧两边都是单位旋转（本项目的骨静止时不带朝向），所以校正项就是源 rest 的逆。
 * 注意这是「世界旋转」层面的对齐，走不出真正的骨骼朝向校正——BVH 的关节局部轴由
 * OFFSET 决定，和轴对齐的方块骨本来就对不上，只能在整根骨的世界朝向上对齐。
 *
 * 已知限制（写在这里，不用试错去发现）：
 * - 源角色必须面朝 +z（BVH 惯例）。面朝 -z 的文件会前后颠倒，用 yaw 参数补 180°；
 * - 屈肘屈膝会经由 bend 通道还原（取前臂/小腿相对上段的转角，只能绕模型 X 折）；
 * - 位移只取根关节的垂直分量（跳跃 / 下蹲的起伏），水平位移丢弃。
 */
//    GitHub@StarsailsClover
import { mat } from './mat4.js';

/* ---------- 3×3，列主序，只放旋转 ---------- */
const m3 = {
  ident: () => [1, 0, 0, 0, 1, 0, 0, 0, 1],
  mul(a, b) {
    const o = new Array(9);
    for (let c = 0; c < 3; c++) for (let r = 0; r < 3; r++) {
      o[c * 3 + r] = a[r] * b[c * 3] + a[3 + r] * b[c * 3 + 1] + a[6 + r] * b[c * 3 + 2];
    }
    return o;
  },
  /* 正交矩阵的逆 = 转置 */
  inv: (a) => [a[0], a[3], a[6], a[1], a[4], a[7], a[2], a[5], a[8]],
  from4: (m) => [m[0], m[1], m[2], m[4], m[5], m[6], m[8], m[9], m[10]],
};

function rotAxis(axis, a) {
  const c = Math.cos(a), s = Math.sin(a);
  if (axis === 'X') return [1, 0, 0, 0, c, s, 0, -s, c];
  if (axis === 'Y') return [c, 0, -s, 0, 1, 0, s, 0, c];
  return [c, s, 0, -s, c, 0, 0, 0, 1];
}

/* R = Rz(c)·Ry(b)·Rx(a)（和 mat4.js 的 pivotTrs 同一约定）→ (a, b, c)
 * 视频动作追踪（poseTrack.js）也用这一份，两边的欧拉约定必须完全一致。 */
export function eulerFromM3(m) {
  /* 列主序：m[row][col] = m[col*3 + row]。
   * m21/m22 是第 3 行的第 2/3 列 → m[5]/m[8]，不是 m[6]/m[7]。 */
  const m00 = m[0], m10 = m[1], m20 = m[2];
  const m21 = m[5], m22 = m[8];
  const b = Math.asin(Math.max(-1, Math.min(1, -m20)));
  if (Math.abs(m20) < 0.99999) {
    return [Math.atan2(m21, m22), b, Math.atan2(m10, m00)];
  }
  /* 万向锁：让 rz = 0，把自由度全交给 rx */
  return [0, b, Math.atan2(-m[3], m[4])];
}

/* ---------- 解析 ---------- */
/**
 * @param {string} text BVH 全文
 * @returns {{root:object, joints:object[], frames:number[][], frameTime:number}}
 */
export function parseBVH(text) {
  const lines = text.replace(/\r/g, '').split('\n');
  let i = 0;
  const skipTo = (pred) => { while (i < lines.length && !pred(lines[i].trim())) i++; };

  skipTo((l) => l === 'HIERARCHY');
  i++;
  skipTo((l) => l.startsWith('ROOT'));

  function readNode(isRoot) {
    const head = lines[i].trim();
    i++;
    const name = isRoot || head.startsWith('JOINT') ? head.split(/\s+/)[1] : null;
    const node = { name, offset: [0, 0, 0], channels: [], children: [] };
    while (i < lines.length) {
      const l = lines[i].trim();
      if (!l) { i++; continue; }
      if (l === '}') { i++; return node; }
      if (l === '{') { i++; continue; }
      if (l.startsWith('OFFSET')) { node.offset = l.split(/\s+/).slice(1, 4).map(Number); i++; continue; }
      if (l.startsWith('CHANNELS')) {
        const t = l.split(/\s+/);
        node.channels = t.slice(2, 2 + (+t[1] || 0));
        i++;
        continue;
      }
      if (l.startsWith('ROOT') || l.startsWith('JOINT') || l.startsWith('End Site')) {
        node.children.push(readNode(l.startsWith('ROOT')));
        continue;
      }
      if (l === 'MOTION') return node;
      i++;
    }
    return node;
  }

  const root = readNode(true);
  skipTo((l) => l === 'MOTION');
  i++;
  let frameTime = 1 / 30;
  let count = 0;
  while (i < lines.length) {
    const l = lines[i].trim();
    if (l.startsWith('Frames:')) count = +l.split(':')[1];
    else if (l.startsWith('Frame Time:')) frameTime = +l.split(':')[1];
    else if (l) break;
    i++;
  }

  const joints = [];
  (function walk(n) {
    if (n.name) joints.push(n);
    for (const c of n.children) walk(c);
  })(root);
  const width = joints.reduce((s, j) => s + j.channels.length, 0);

  const frames = [];
  for (; i < lines.length && frames.length < count; i++) {
    const l = lines[i].trim();
    if (!l) continue;
    const vals = l.split(/\s+/).map(Number);
    if (vals.length >= width) frames.push(vals);
  }
  return { root, joints, frames, frameTime, width };
}

/* ---------- 每帧世界矩阵 ---------- */
function worldMatrices(bvh, values) {
  const out = new Map();
  let k = 0;
  (function rec(node, parentWorld) {
    let px = 0, py = 0, pz = 0, R = m3.ident();
    if (node.name) {
      for (const ch of node.channels) {
        const v = values[k++];
        if (ch.endsWith('position')) {
          if (ch === 'Xposition') px = v;
          else if (ch === 'Yposition') py = v;
          else pz = v;
        } else {
          R = m3.mul(R, rotAxis(ch[0].toUpperCase(), (v * Math.PI) / 180));
        }
      }
    } else {
      k += node.channels.length;
    }
    const t = [node.offset[0] + px, node.offset[1] + py, node.offset[2] + pz];
    const T = mat.mul(
      new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, t[0], t[1], t[2], 1]),
      new Float32Array([R[0], R[1], R[2], 0, R[3], R[4], R[5], 0, R[6], R[7], R[8], 0, 0, 0, 0, 1]),
    );
    const world = parentWorld ? mat.mul(parentWorld, T) : T;
    if (node.name) out.set(node.name, world);
    for (const c of node.children) rec(c, world);
  })(bvh.root, null);
  return out;
}

/* ---------- 关节名匹配 ----------
 * 按「越像越靠后」排序，同名多次出现时后者覆盖：LeftArm 会盖掉 LeftShoulder。 */
const CANDIDATES = {
  body: [/\bhips?\b/i, /\bpelvis\b/i, /\bspine\b/i],
  head: [/\bneck\b/i, /\bhead\b/i],
  rarm: [/\bright[\s_]*(shoulder|clavicle)\b/i, /\bright[\s_]*up[\s_]*arm\b/i, /\bright[\s_]*arm\b/i],
  larm: [/\bleft[\s_]*(shoulder|clavicle)\b/i, /\bleft[\s_]*up[\s_]*arm\b/i, /\bleft[\s_]*arm\b/i],
  rleg: [/\bright[\s_]*(up[\s_]*)?leg\b/i, /\bright[\s_]*thigh\b/i],
  lleg: [/\bleft[\s_]*(up[\s_]*)?leg\b/i, /\bleft[\s_]*thigh\b/i],
};

/* 次级关节：不落到目标骨上，只用来算 bend（屈肘屈膝）。
 * 每一项是「哪根目标肢体的下半段」，取它相对上段的转角。 */
const BEND_CHILD = {
  rightfam: { bone: 'rarm', sign: -1, pats: [/\bright[\s_]*(fore|lower)[\s_]*arm\b/i, /\bright[\s_]*elbow\b/i] },
  leftfam: { bone: 'larm', sign: -1, pats: [/\bleft[\s_]*(fore|lower)[\s_]*arm\b/i, /\bleft[\s_]*elbow\b/i] },
  rightshin: { bone: 'rleg', sign: 1, pats: [/\bright[\s_]*(shin|calf|lower[\s_]*leg)\b/i, /\bright[\s_]*knee\b/i] },
  leftshin: { bone: 'lleg', sign: 1, pats: [/\bleft[\s_]*(shin|calf|lower[\s_]*leg)\b/i, /\bleft[\s_]*knee\b/i] },
};

export function autoMap(bvh) {
  const names = bvh.joints.map((j) => j.name);
  const map = {};
  for (const [bone, pats] of Object.entries(CANDIDATES)) {
    pats.forEach((re, rank) => {
      for (const n of names) if (re.test(n)) map[bone] = { name: n, rank };
    });
  }
  /* 次级关节单独放，键名不占六根骨的位子 */
  for (const [id, spec] of Object.entries(BEND_CHILD)) {
    spec.pats.forEach((re, rank) => {
      for (const n of names) if (re.test(n)) map['#' + id] = { name: n, rank };
    });
  }
  return map;
}

/* ---------- 重定向 ---------- */
/**
 * @param {object} bvh parseBVH 结果
 * @param {{fps?:number, maxSeconds?:number, unitScale?:number, yaw?:number, map?:object}} opts
 * @returns {{track:object, report:object}}
 */
export function retarget(bvh, opts = {}) {
  const fps = opts.fps || 15;
  const maxSeconds = opts.maxSeconds || 8;
  const unitScale = opts.unitScale || 32 / 170;
  const yaw = opts.yaw || 0;
  const map = opts.map || autoMap(bvh);
  const missing = Object.keys(CANDIDATES).filter((b) => !map[b] || !map[b].name);

  const srcFps = 1 / (bvh.frameTime || 1 / 30);
  const step = Math.max(1, Math.round(srcFps / fps));
  const outFrames = Math.min(Math.floor(bvh.frames.length / step), Math.floor(maxSeconds * fps));
  if (!outFrames) return { track: null, report: { error: 'BVH 里没有可用的帧' } };

  const rest = worldMatrices(bvh, bvh.frames[0]);
  const yawM = rotAxis('Y', yaw);
  /* 绑定校正：C = R_src(rest)⁻¹。rest 帧两边都该算出单位旋转，所以直接用源 rest 的逆 */
  const corr = {};
  for (const bone of Object.keys(CANDIDATES)) {
    const n = map[bone] && map[bone].name;
    corr[bone] = n && rest.has(n) ? m3.inv(m3.from4(rest.get(n))) : m3.ident();
  }

  /* 屈肘屈膝：源骨架如果有前臂 / 小腿，取它相对上段的转角喂给 bend。
   * 我们的 bend 只能在模型空间绕 X 折，所以只取「弯了多少」这个标量，
   * 方向按解剖学分——膝只能后弯（正），肘向前弯（负）。 */
  const bendPairs = [];
  for (const [id, spec] of Object.entries(BEND_CHILD)) {
    const child = map['#' + id] && map['#' + id].name;
    const parent = map[spec.bone] && map[spec.bone].name;
    if (!child || !parent || !rest.has(child) || !rest.has(parent)) continue;
    bendPairs.push({
      bone: spec.bone, sign: spec.sign, child, parent,
      restRel: m3.mul(m3.inv(m3.from4(rest.get(parent))), m3.from4(rest.get(child))),
    });
  }

  /* 起伏恒取根关节：躯干旋转用 Spine 更合适（反弹在脊柱），但上下位移只有 Hips 有。
   * 两者分开取，body.ty 才和双腿 ty 是同一个来源。 */
  const hips = bvh.root && bvh.root.name;
  const restHipsY = hips && rest.has(hips) ? rest.get(hips)[13] : 0;

  const keys = [];
  for (let f = 0; f < outFrames; f++) {
    const w = worldMatrices(bvh, bvh.frames[f * step]);
    const tgt = {};
    for (const bone of Object.keys(CANDIDATES)) {
      const n = map[bone] && map[bone].name;
      tgt[bone] = n && w.has(n) ? m3.mul(m3.mul(m3.from4(w.get(n)), corr[bone]), yawM) : m3.ident();
    }
    const pose = {};
    for (const bone of Object.keys(CANDIDATES)) {
      /* 局部 = 父世界⁻¹ · 世界。head 和双臂挂 body，双腿挂根 */
      const parent = bone === 'head' || bone === 'rarm' || bone === 'larm' ? tgt.body : m3.ident();
      const local = m3.mul(m3.inv(parent), tgt[bone]);
      const [rx, ry, rz] = eulerFromM3(local);
      const o = {};
      if (Math.abs(rx) > 1e-4) o.rx = rx;
      if (Math.abs(ry) > 1e-4) o.ry = ry;
      if (Math.abs(rz) > 1e-4) o.rz = rz;
      if (Object.keys(o).length) pose[bone] = o;
    }
    /* 屈肘屈膝：相对转角（去掉 rest）的欧拉里最大的那个分量当弯曲角 */
    for (const bp of bendPairs) {
      const rel = m3.mul(m3.inv(m3.from4(w.get(bp.parent))), m3.from4(w.get(bp.child)));
      const d = m3.mul(rel, m3.inv(bp.restRel));
      const e = eulerFromM3(d);
      let k = 0;
      for (let j = 1; j < 3; j++) if (Math.abs(e[j]) > Math.abs(e[k])) k = j;
      const v = Math.abs(e[k]);
      if (v > 0.03) {
        pose[bp.bone] = { ...(pose[bp.bone] || {}), bend: Math.min(2.0, v) * bp.sign };
      }
    }
    /* 根关节的垂直起伏 → body.ty（双腿跟着抬，否则人会被拉长） */
    if (hips && w.has(hips)) {
      const dy = (w.get(hips)[13] - restHipsY) * unitScale;
      if (Math.abs(dy) > 1e-3) {
        const lift = Math.max(-4, Math.min(4, dy));
        pose.body = { ...(pose.body || {}), ty: lift };
        pose.rleg = { ...(pose.rleg || {}), ty: lift };
        pose.lleg = { ...(pose.lleg || {}), ty: lift };
      }
    }
    keys.push({ t: +(f / fps).toFixed(3), pose, face: {} });
  }

  return {
    track: {
      id: 'custom',
      builtin: false,
      name: opts.name || 'BVH 导入',
      duration: keys[keys.length - 1].t || 1,
      loop: false,
      keys,
    },
    report: {
      frames: outFrames,
      srcFps: +srcFps.toFixed(2),
      fps,
      missing,
      map: Object.fromEntries(Object.entries(map).map(([k, v]) => [k, v.name])),
    },
  };
}
