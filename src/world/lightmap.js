/* 光照贴图：26.4 的 lightmap.fsh 直译。
 *
 * 原版每 tick 渲一张 16×16 的 RGBA8 贴图，地形着色器按 (blockLight, skyLight) 去采。整条曲线是
 *   get_brightness(l) = l / (4 - 3l)
 *   color = ambient + skyLightColor·(get_brightness(sky)·skyFactor)
 *                 + mix(blockLightTint, 1, 0.9·(2·block−1)²)·(get_brightness(block)·blockFactor)
 *   color = clamp(color); color = mix(color, notGamma(color), brightness)
 * 详见 docs/LIGHTMAP.md（含反编译出处）。
 *
 * 这里只算「一格光」的颜色，贴图本身不建：顶点属性已经是 sky*16 + block 打包，
 * 逐片元算这一点比查 16×16 纹理还便宜。
 */
//    GitHub@StarsailsClover

/* shader 里的 get_brightness，level 是 0..1 */
export const getBrightness = (level) => level / (4 - 3 * level);

/* shader 里的 notGamma：把暗部往上抬，亮度越高抬得越少 */
export function notGamma(c) {
  const m = Math.max(c[0], c[1], c[2]);
  if (m <= 1e-5) return [0, 0, 0];
  const s = 1 - Math.pow(1 - m, 4);
  return [c[0] * (s / m), c[1] * (s / m), c[2] * (s / m)];
}

/* LightmapRenderStateExtractor：无药水、无 Boss 遮罩时的 uniform 组
 * blockFactor 的 flicker 是每 tick 的随机游走；显影要可复现，默认关，?flicker=on 打开 */
export function lightmapParams(atm, { gamma = 0.5, flicker = 0 } = {}) {
  return {
    /* scene.atmosphere() 里叫 skyK，env.at() 里叫 skyLightFactor，两个入口都收 */
    skyFactor: atm.skyK ?? atm.skyLightFactor ?? 1,
    blockFactor: 1.4 + flicker,
    /* 这三项缺一项，WebGPU 那边会在写 UBO 时炸（GL2 只是静默传了个空位置），所以兜底 */
    blockTint: atm.blockTint || atm.blockLightTint || [1, 1, 1],
    skyColor: atm.skyLightColor || [1, 1, 1],
    ambient: atm.ambient || atm.ambientLightColor || [0, 0, 0],
    brightness: Math.max(0, Math.min(1, gamma)),
  };
}

/* packed = sky*16 + block；返回 0..1 的 rgb 乘子 */
export function lightColour(packed, p) {
  const skyLevel = Math.floor(packed / 16);
  const blockLevel = packed - skyLevel * 16;
  const b = Math.min(1, Math.max(0, blockLevel / 15));
  const s = Math.min(1, Math.max(0, skyLevel / 15));

  const bb = getBrightness(b) * p.blockFactor;
  const sb = getBrightness(s) * p.skyFactor;
  /* ColorModifier 之外的那条：方块光在最高档趋向纯白（2b−1 的抛物线） */
  const k = 0.9 * (2 * b - 1) * (2 * b - 1);
  const tint = [
    p.blockTint[0] + (1 - p.blockTint[0]) * k,
    p.blockTint[1] + (1 - p.blockTint[1]) * k,
    p.blockTint[2] + (1 - p.blockTint[2]) * k,
  ];

  const c = [
    p.ambient[0] + p.skyColor[0] * sb + tint[0] * bb,
    p.ambient[1] + p.skyColor[1] * sb + tint[1] * bb,
    p.ambient[2] + p.skyColor[2] * sb + tint[2] * bb,
  ].map((v) => Math.min(1, Math.max(0, v)));

  const g = notGamma(c);
  return [
    c[0] + (g[0] - c[0]) * p.brightness,
    c[1] + (g[1] - c[1]) * p.brightness,
    c[2] + (g[2] - c[2]) * p.brightness,
  ];
}
