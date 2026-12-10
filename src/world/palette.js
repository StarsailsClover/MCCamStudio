/* 场景配色：天空、天顶、太阳方向。两个后端共用，避免两套着色器各写一份常量
 */
//    GitHub@StarsailsClover
export const SKY = [0.79, 0.86, 0.96];
export const ZENITH = [0.42, 0.63, 0.93];
export const SUN = [0.42, 0.78, 0.46];

/* WGSL 里要用 vec3f 字面量，这里统一转一次 */
export const wgslVec3 = (c) => `vec3f(${c.map((v) => v.toFixed(4)).join(', ')})`;
