/* 相机路径：把 shot 的曲线采样成世界里的机位点
 * 和 App 里的 camPose 同一套公式（方位/俯仰/距离 → eye/look），这样画出来的路径
 * 就是视口里那台相机真正走过的地方，不是另算一条。
 */
//    GitHub@StarsailsClover
import { evalShot } from '../state/shot.js';

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

export function camPose(s, o, pos) {
  const az = o.absAz ?? s.az + o.az;
  const el = o.absEl ?? clamp(s.el + o.el, -0.3, 1.4);
  const dist = Math.max(1.2, o.absDist ?? s.dist * o.zoom);
  const [px, py] = o.pan;
  const rx = Math.cos(az), rz = -Math.sin(az);
  const ux = -Math.sin(az) * Math.sin(el), uy = Math.cos(el), uz = -Math.cos(az) * Math.sin(el);
  const look = [pos[0] + rx * px + ux * py, pos[1] + 1.05 + uy * py, pos[2] + rz * px + uz * py];
  const eye = [
    look[0] + Math.sin(az) * Math.cos(el) * dist,
    look[1] + Math.sin(el) * dist,
    look[2] + Math.cos(az) * Math.cos(el) * dist,
  ];
  return { az, el, dist, look, eye };
}

/* 采样：默认 2 帧一个点，长镜头按比例稀释到 180 个点以内 */
export function pathSamples(shot, pos, step = 0) {
  const [a, b] = shot.range;
  const span = Math.max(1, b - a);
  const st = step || Math.max(1, Math.ceil(span / 180));
  const out = [];
  for (let f = a; f <= b; f += st) {
    const s = evalShot(shot, f);
    out.push({ f, ...camPose(s, { pan: [0, 0], az: 0, el: 0, zoom: 1, yawAdd: 0 }, pos) });
  }
  const last = evalShot(shot, b);
  out.push({ f: b, ...camPose(last, { pan: [0, 0], az: 0, el: 0, zoom: 1, yawAdd: 0 }, pos) });
  return out;
}
