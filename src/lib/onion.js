/* 洋葱皮：把播放头前后各一帧的角色姿态以半透明叠影画出来。
 *
 * 为什么是「前后各一帧」而不是「上一个关键帧」：
 * 判断一段动作接不接得上，看的是相邻两帧之间位移有多大、有没有穿模。
 * 关键帧之间的间隔可能有一秒，两张关键姿态叠在一起什么都看不出来。
 *
 * 为什么不画脸：叠影的脸一旦带眼睛就会和本体的脸互相打架，
 * 而且眼动/眨眼在洋葱皮里没有信息量。只画身体。
 */

/* 一步 = 20 fps 的一帧。视频追踪、动作预设、吸附网格都是这个步长。 */
export const ONION_STEP = 0.05;
/* 可选的步长（按帧）。1 帧只够看「接不接得上」，但快动作（挥手、转身）
 * 前后 0.05s 几乎是同一个姿态，真机上叠出来和本体完全重合——所以默认给 3 帧，
 * 想看大跨度的姿势差就拉到 6 / 12 帧。 */
export const ONION_STEPS_FRAMES = [1, 3, 6, 12];
export const ONION_DEFAULT_FRAMES = 3;
/** 帧数 → 秒；不在预设里也照算，负数取绝对值 */
export const onionStepSec = (frames) => Math.abs(+frames || 0) / 20;
/* 过去的偏冷、将来的偏暖 —— 只靠透明度分不出前后 */
export const ONION_TINTS = {
  prev: [0.34, 0.54, 0.98],
  next: [1.00, 0.52, 0.26],
};
/* 只叠哪些部位：看手臂弧线时，整身的鬼影是噪声。
 * null = 全身。骨名与 pose.js 的 BONES 一致，顺序也照它排。 */
export const ONION_PARTS = [
  { id: 'all', name: '全身', bones: null },
  { id: 'head', name: '头', bones: ['head'] },
  { id: 'arms', name: '双臂', bones: ['rarm', 'rhand', 'larm'] },
  { id: 'legs', name: '双腿', bones: ['rleg', 'lleg'] },
  { id: 'body', name: '躯干', bones: ['body'] },
];

/** 部位 id → 要显示的骨名数组；未知 id 当全身（宁可多画，不要画出空的叠影） */
export function partsOf(id) {
  const p = ONION_PARTS.find((x) => x.id === id);
  return p ? p.bones : null;
}

/* 叠影强度：交给后端的混合常量（GL 的 blendColor / WGSL 的 blendConstant） */
export const ONION_ALPHA = 0.42;

/* 给定播放头时间，返回该画哪几张叠影。
 * 越界就丢掉 —— 把 t=0 的「前一帧」钳到 0 会得到一张和本体完全重合的图，
 * 白白多画一遍还让人以为没生效。 */
export function ghostTimes(t, duration, step = ONION_STEP) {
  const out = [];
  const d = Math.max(0, duration || 0);
  const p = t - step;
  const n = t + step;
  /* 1e-4 容差：亚毫秒级的偏移画出来就是噪声 */
  if (p >= -1e-6 && t - p > 1e-4) out.push({ t: Math.max(0, p), side: 'prev', tint: ONION_TINTS.prev });
  if (n <= d + 1e-6 && n - t > 1e-4) out.push({ t: Math.min(d, n), side: 'next', tint: ONION_TINTS.next });
  return out;
}
