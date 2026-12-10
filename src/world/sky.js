/* 一天里的天空：太阳方位、地平线 / 天顶颜色、天光强度、云的受光色
 * 只输出数值 —— 两个后端拿到同一份，着色器里不再写死配色常量。
 * hour 用 0…24 的小时，6 = 日出、12 = 正午、18 = 日落。
 */
//    GitHub@StarsailsClover
const KEYS = [
  /* [小时, 地平线 rgb, 天顶 rgb] */
  [0.0, [0.020, 0.026, 0.062], [0.006, 0.010, 0.032]],
  [4.4, [0.032, 0.038, 0.082], [0.010, 0.014, 0.040]],
  [5.4, [0.230, 0.170, 0.220], [0.060, 0.080, 0.170]],
  [6.2, [0.820, 0.480, 0.320], [0.170, 0.230, 0.400]],
  [7.4, [0.850, 0.830, 0.820], [0.320, 0.500, 0.810]],
  [9.5, [0.790, 0.860, 0.960], [0.420, 0.630, 0.930]],
  [15.5, [0.790, 0.860, 0.960], [0.420, 0.630, 0.930]],
  [17.2, [0.880, 0.800, 0.740], [0.400, 0.560, 0.880]],
  [18.2, [0.960, 0.500, 0.260], [0.230, 0.290, 0.480]],
  [19.2, [0.300, 0.160, 0.220], [0.070, 0.090, 0.180]],
  [20.2, [0.050, 0.055, 0.110], [0.014, 0.020, 0.055]],
  [24.0, [0.020, 0.026, 0.062], [0.006, 0.010, 0.032]],
];

/* 太阳走的那个平面：正午不在正头顶，偏东 47.6°（跟原来的固定 SUN 向量对得上） */
const AZ = 0.83;
const NIGHT_CLOUD = [0.16, 0.19, 0.28];
const DAY_CLOUD = [0.97, 0.975, 1.0];
const DUSK_CLOUD = [0.98, 0.70, 0.55];

const lerp = (a, b, t) => a + (b - a) * t;
const mix3 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
const smoothstep = (e0, e1, x) => {
  const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0 || 1e-6)));
  return t * t * (3 - 2 * t);
};

/* 太阳方向：6 点从东边地平线起，18 点落到西边 */
export function sunDir(hour) {
  const th = ((hour - 6) / 12) * Math.PI;
  const c = Math.cos(th);
  return [c * Math.cos(AZ), Math.sin(th), c * Math.sin(AZ)];
}

export function skyAt(hour) {
  const h = ((hour % 24) + 24) % 24;
  let i = 0;
  while (i < KEYS.length - 2 && KEYS[i + 1][0] <= h) i++;
  const a = KEYS[i], b = KEYS[i + 1];
  const t = b[0] === a[0] ? 0 : Math.max(0, Math.min(1, (h - a[0]) / (b[0] - a[0])));

  const e = Math.sin(((h - 6) / 12) * Math.PI);   /* 太阳高度 -1…1 */
  const dayL = smoothstep(-0.10, 0.30, e);        /* 0 = 全黑，1 = 白天满照 */
  const sunset = Math.max(0, 1 - Math.abs(e) / 0.22);  /* 日出 / 日落那半小时 */

  const horizon = mix3(a[1], b[1], t);
  const zenith = mix3(a[2], b[2], t);
  let cloud = mix3(NIGHT_CLOUD, DAY_CLOUD, dayL);
  cloud = mix3(cloud, DUSK_CLOUD, sunset * 0.55);

  return {
    hour: h,
    sun: sunDir(h),
    horizon,
    zenith,
    dayL,
    /* 天光的实际强度：夜里留一点月光底，不至于纯黑 */
    skyK: 0.22 + 0.78 * dayL,
    sunUp: smoothstep(-0.04, 0.06, e),
    cloud,
  };
}
