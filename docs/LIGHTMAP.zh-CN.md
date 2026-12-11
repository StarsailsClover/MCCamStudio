# 光照贴图（Lightmap）

26.4 里地形亮度到底怎么来的，以及这个项目要对上它得做什么。下面全部抄自客户端 jar
（`net/minecraft/client/renderer/Lightmap.java`、`LightmapRenderStateExtractor.java`、
`assets/minecraft/shaders/core/lightmap.fsh`），不是推的。

## 着色器

`lightmap.fsh` 每 tick 渲染一张 16×16 的 RGBA8 贴图，地形着色器再按 `(blockLight, skyLight)` 采样。
整条曲线都在这里：

```glsl
float get_brightness(float level) { return level / (4.0 - 3.0 * level); }

vec3 notGamma(vec3 color) {
  float m = max(max(color.x, color.y), color.z);
  float s = 1.0 - pow(1.0 - m, 4.0);
  return color * (s / m);
}

float block_level = floor(texCoord.x * 16) / 15;
float sky_level   = floor(texCoord.y * 16) / 15;
float block_brightness = get_brightness(block_level) * BlockFactor;
float sky_brightness   = get_brightness(sky_level)   * SkyFactor;

vec3 color = max(AmbientColor, nightVisionColor);
color += SkyLightColor   * sky_brightness;
color += mix(BlockLightTint, vec3(1.0), 0.9 * pow(2.0 * block_level - 1.0, 2.0)) * block_brightness;
color = mix(color, color * vec3(0.7, 0.6, 0.6), BossOverlayWorldDarkeningFactor);
color -= vec3(DarknessScale);
color  = clamp(color, 0.0, 1.0);
color  = mix(color, notGamma(color), BrightnessFactor);
```

由它得到两条结论，都和现在 `light.js` 的做法不一样：

1. **光照贴图是相加，不是相乘。** 环境光是地板，天光和方块光各按自己的颜色叠上去。用
   `max(sky, block)` 乘一个冷暖 tint，不是同一个函数。
2. **等级曲线是 `l / (4 - 3l)`，不是 `pow(l/15, 1.8)`。** `l = 1` 时两者都到 1；中间差得远，
   低等级原版亮得多（0.25 → 0.308，我们 0.16 + 0.84·0.25^1.8 ≈ 0.22）。

## Uniform

`LightmapRenderStateExtractor.extract` 在无药水、无 Boss 遮罩时这样填：

| Uniform | 来源 |
|---|---|
| `BlockFactor` | `blockLightFlicker + 1.4F`；flicker 每 tick `+= (r1 - r2)·r3·r3·0.1F` 再 `*= 0.9F` |
| `SkyFactor` | `EnvironmentAttributes.SKY_LIGHT_FACTOR`（已烘进 `timelines.min.json` 的 `sky_light_factor`） |
| `BlockLightTint` | `EnvironmentAttributes.BLOCK_LIGHT_TINT` |
| `SkyLightColor` | `EnvironmentAttributes.SKY_LIGHT_COLOR`（已烘成 `sky_light_color`） |
| `AmbientColor` | `EnvironmentAttributes.AMBIENT_LIGHT_COLOR` |
| `NightVisionFactor` / `NightVisionColor` | 没有效果时 0 / 白 |
| `DarknessScale` | 没有失明效果时 0 |
| `BossOverlayWorldDarkeningFactor` | 0 |
| `BrightnessFactor` | 伽马选项 `options.gamma()`（原版默认 0.5） |

所以烘出来的数据还缺三个：`block_light_tint`、`ambient_light_color`，以及伽马默认值。前两个是
按维度静态的属性，烘的时候从 jar 的 `dimension_type/*.json` 直接抄。

## 状态

已完成：

1. `src/world/lightmap.js`：`getBrightness`、`notGamma`、`lightmapParams`、`lightColour`，纯函数。
2. 两个静态颜色跟着 `env.at()` → `scene.atmosphere()` → `lightmapParams()` 走；两条时间曲线本来
   就已经烘好，不用改。
3. 两个后端都吃这四个颜色加三个系数：WebGPU 加四个尾部 vec4（`lma lms lmb lmf`，
   `UBO_TAIL_VEC4` 15 → 19），GL2 是 `uLmAmb/uLmSky/uLmBlk/uLmF`。地形改成乘
   `lightColour(packed)`，旧的拟合曲线、冷暖相乘和 `0.30·side` 太阳方向项全部删掉。顶点属性仍是
   `sky*16 + block`，`p >= 1000` 的满亮标记仍然直接返回白。
4. `scripts/lightmap-test.mjs`：30 条断言——端点、凸性、`notGamma` 保色相、四个手算的
   `lightColour` 值、两轴单调，再加文本守卫确认两个后端真的乘了新函数、且没有残留方向光项。
5. `mesher.js` 的 ±X 面从 0.62 改成 `FaceBakery` 的 0.60。

不靠肉眼的验证：00:30 一块露天面的读数正好是 12:00 的 0.278 / 0.278 / 0.505，等于手算的
`mix(c, notGamma(c), 0.5)`，其中 `c = 0.0392 + [0.48, 0.48, 1]·0.24`。另外把 uniform 从链接好的
GL program 里 `getUniform` 读回来比对过，排除位置为空、静默不生效的情况。

仍未做：

- `blockLightFlicker` 固定 0（原版每 tick 随机游走）。
- 夜视 / 黑暗 / Boss 压暗固定 0。
- `EMIT` 还是名字表，没接到 `Blocks.java` 的 `lightEmission`。
- 角色和生物仍是旧的 `lightMix` 加 `1 + 0.18·side`，这轮只把地形搬到了光照贴图。
