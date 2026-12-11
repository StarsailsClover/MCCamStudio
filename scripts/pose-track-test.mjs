/* pose-track-test —— 视频追踪的骨架反推，用合成关键点打
 *
 * 不开浏览器：poseTrack.js 这一层本来就不认识视频，只吃关键点。
 * 合成数据按 BlazePose 的世界坐标约定给（原点髋中心、y 向下、z 负=近相机），
 * 下面用 fromModel() 把「模型空间里想摆的姿势」翻成那套坐标。
 */
import { poseFromLandmarks, buildTrack, rotBetween, LM, LM_COUNT } from '../src/lib/poseTrack.js';

let pass = 0, fail = 0;
const ok = (n, c, extra = '') => { if (c) { pass++; console.log('  ✓', n); } else { fail++; console.log('  ✗', n, extra); } };
const near = (a, b, eps = 0.02) => typeof a === 'number' && Math.abs(a - b) <= eps;

/* 模型空间 (x 右, y 上, z 前) → BlazePose 世界坐标 (x 右, y 下, z 近相机为正) */
const fromModel = ([x, y, z]) => ({ x, y: -y, z: -z, visibility: 1 });

/** 摆一个姿势：只给想改的点，其余按基准骨架 */
function pose(over = {}) {
  const base = {
    nose: [0, 0.65, 0.10],
    lshoulder: [0.20, 0.50, 0], rshoulder: [-0.20, 0.50, 0],
    lelbow: [0.20, 0.20, 0], relbow: [-0.20, 0.20, 0],
    lwrist: [0.20, -0.05, 0], rwrist: [-0.20, -0.05, 0],
    lhip: [0.10, 0, 0], rhip: [-0.10, 0, 0],
    lknee: [0.10, -0.42, 0], rknee: [-0.10, -0.42, 0],
    lankle: [0.10, -0.82, 0], rankle: [-0.10, -0.82, 0],
  };
  const m = { ...base, ...over };
  const lm = new Array(LM_COUNT).fill(null).map(() => ({ x: 0, y: 0, z: 0, visibility: 0 }));
  for (const [k, v] of Object.entries(m)) {
    const i = LM[k];
    if (i === undefined) continue;
    lm[i] = fromModel(v);
  }
  return lm;
}

/* ---------- 1. 站直 ---------- */
{
  const r = poseFromLandmarks(pose());
  ok('站直能解析', !!r);
  const p = r.pose;
  ok('躯干不转', !p.body || (near(p.body.rx || 0, 0) && near(p.body.ry || 0, 0) && near(p.body.rz || 0, 0)), JSON.stringify(p.body));
  ok('手臂不转', !p.rarm && !p.larm, JSON.stringify([p.rarm, p.larm]));
  ok('腿不转', !p.rleg && !p.lleg, JSON.stringify([p.rleg, p.lleg]));
  ok('没有屈曲', Object.keys(r.bend).length === 0, JSON.stringify(r.bend));
}

/* ---------- 2. 右臂前平举 ---------- */
{
  const r = poseFromLandmarks(pose({ relbow: [-0.20, 0.50, 0.33], rwrist: [-0.20, 0.50, 0.60] }));
  ok('前平举：右臂 rx ≈ -π/2', near(r.pose.rarm?.rx, -Math.PI / 2), JSON.stringify(r.pose.rarm));
  ok('前平举：伸直不算屈曲', !r.bend.rarm, JSON.stringify(r.bend));
  ok('另一条手臂不受影响', !r.pose.larm, JSON.stringify(r.pose.larm));
}

/* ---------- 3. 右臂侧平举 ---------- */
{
  const r = poseFromLandmarks(pose({ relbow: [-0.55, 0.50, 0], rwrist: [-0.85, 0.50, 0] }));
  ok('侧平举：rz 有量级（往 -x 侧抬）', r.pose.rarm && Math.abs(r.pose.rarm.rz) > 1.2, JSON.stringify(r.pose.rarm));
}

/* ---------- 4. 屈肘 90°（向前折）---------- */
{
  const r = poseFromLandmarks(pose({ relbow: [-0.20, 0.25, 0], rwrist: [-0.20, 0.25, 0.30] }));
  ok('屈肘：bend ≈ -π/2', near(r.bend.rarm, -Math.PI / 2, 0.05), JSON.stringify(r.bend));
}

/* ---------- 5. 屈膝（向后折）---------- */
{
  const r = poseFromLandmarks(pose({ lknee: [0.10, -0.42, 0], lankle: [0.10, -0.62, -0.36] }));
  ok('屈膝：bend 为正（向后）', (r.bend.lleg || 0) > 0.5, JSON.stringify(r.bend));
  ok('屈膝不牵连另一条腿', !r.bend.rleg, JSON.stringify(r.bend));
}

/* ---------- 6. 躯干前倾 30° ---------- */
{
  const c = Math.cos(Math.PI / 6), s = Math.sin(Math.PI / 6);
  const up = (x, y, z) => [x, y * c - z * s, y * s + z * c];   /* 绕 x 正向转 = 上身往前 */
  const r = poseFromLandmarks(pose({
    lshoulder: up(0.20, 0.50, 0), rshoulder: up(-0.20, 0.50, 0),
    nose: up(0, 0.65, 0.10),
    lelbow: up(0.20, 0.20, 0), relbow: up(-0.20, 0.20, 0),
    lwrist: up(0.20, -0.05, 0), rwrist: up(-0.20, -0.05, 0),
  }));
  ok('前倾 30°：body.rx ≈ +0.5236', near(r.pose.body?.rx, Math.PI / 6, 0.05), JSON.stringify(r.pose.body));
  ok('前倾后手臂仍是局部零位', !r.pose.rarm || near(r.pose.rarm.rx || 0, 0, 0.05), JSON.stringify(r.pose.rarm));
}

/* ---------- 7. 不可用的帧 ---------- */
{
  const dead = pose();
  dead[LM.lhip].visibility = 0;
  ok('髋不可见就整帧丢弃', poseFromLandmarks(dead) === null);

  /* 躺平 = 髋到肩几乎全是水平分量 */
  const flat = pose({ lshoulder: [0.2, 0.05, 0.5], rshoulder: [-0.2, 0.05, 0.5] });
  ok('人躺平时丢弃（六骨摆不出来）', poseFromLandmarks(flat) === null);
}

/* ---------- 8. 低通与丢帧 ---------- */
{
  const good = pose({ relbow: [-0.20, 0.50, 0.33], rwrist: [-0.20, 0.50, 0.60] });
  const frames = [
    { t: 0.0, landmarks: pose() },
    { t: 0.1, landmarks: pose() },
    { t: 0.2, landmarks: good },
    { t: 0.3, landmarks: good },
  ];
  const { track, report } = buildTrack(frames, { fps: 20, alpha: 1 });
  ok('轨道生成', !!track && track.keys.length >= 2, JSON.stringify(report));
  ok('轨道格式对', track.id === 'custom' && track.builtin === false && Array.isArray(track.keys));

  const a = buildTrack(frames, { fps: 20, alpha: 1 }).track.keys;
  const b = buildTrack(frames, { fps: 20, alpha: 0.2 }).track.keys;
  const liftA = Math.abs(a[a.length - 1].pose.rarm?.rx || 0);
  const liftB = Math.abs(b[b.length - 1].pose.rarm?.rx || 0);
  ok('alpha 越小越迟钝', liftB < liftA, `a=${liftA.toFixed(3)} b=${liftB.toFixed(3)}`);

  /* 中途一帧丢了，输出不该掉回零位 */
  const hole = [frames[0], frames[1], { t: 0.2, landmarks: new Array(33).fill({ x: 0, y: 0, z: 0, visibility: 0 }) }, frames[3]];
  const h = buildTrack(hole, { fps: 20, alpha: 1 }).track.keys;
  ok('丢帧时保持上一帧而不是归零', Math.abs(h[h.length - 1].pose.rarm?.rx || 0) > 0.3, JSON.stringify(h[h.length - 1].pose.rarm));
}

/* ---------- 9. rotBetween 的退化分支 ---------- */
{
  const m = rotBetween([0, -1, 0], [0, 1, 0]);
  const v = [m[1], m[4], m[7]];  /* 变换 (0,-1,0)：取第二列取负 */
  ok('反平行也能给出合法旋转', v.every(Number.isFinite), JSON.stringify(m));
  const id = rotBetween([0, -1, 0], [0, -1, 0]);
  ok('同向返回单位阵', id[0] === 1 && id[4] === 1 && id[8] === 1, JSON.stringify(id));
}

console.log(`\npose-track-test: ${pass} pass / ${fail} fail`);
process.exit(fail ? 1 : 0);
