/* 原版旧版噪声：LegacyRandomSource + GradientNoise/SimplexNoise（2D）
 *
 * 只为一件事存在：`Biome.BIOME_INFO_NOISE`（种子 2345、discardNoiseOffset=true），
 * 沼泽草色的 groundValue 就是它。这里逐行照抄 26.4 的反编译结果，
 * 不换算法、不换插值，否则沼泽的两种草色切换边界会飘。
 */
//    GitHub@StarsailsClover

const MULT = 25214903917n;
const INC = 11n;
const MASK = 281474976710655n; // 2^48 - 1
const SEED_XOR = 25214903917n;

export class LegacyRandomSource {
  constructor(seed) {
    this.setSeed(seed ?? 0);
  }

  /* LegacyRandomSource.setSeed：`(seed ^ MULTIPLIER) & MASK`。天气列每格都要重设一次，
   * 所以它必须是独立方法，不能只在构造里写一遍。 */
  setSeed(seed) {
    this.seed = (BigInt(seed) ^ SEED_XOR) & MASK;
  }

  next(bits) {
    this.seed = (this.seed * MULT + INC) & MASK;
    return Number(this.seed >> BigInt(48 - bits));
  }

  /* BitRandomSource.nextInt(bound)：2 的幂走乘法快路，其余走拒绝采样 */
  nextInt(bound) {
    if (bound <= 0) throw new Error('bound must be positive');
    if ((bound & -bound) === bound) return Number((BigInt(bound) * BigInt(this.next(31))) >> 31n);
    let bits, val;
    do {
      bits = this.next(31);
      val = bits % bound;
    } while (bits - val + (bound - 1) < 0);
    return val;
  }

  /* BitRandomSource.nextDouble：((next(26) << 27) + next(27)) * 1.110223E-16F
   * 注意那个常数是 **float** 字面量（2^-53 的 float 近似），不是 2^-31 —— 之前写成
   * 4.656612873077393e-10，比原版大 2^22 倍：星野的绕轴角因此一直是个几千弧度的数（模 2π 后
   * 仍然「随机」，所以没人发现），天气的高斯采样则会直接卡在拒绝采样里出不来。 */
  nextDouble() {
    return Number((BigInt(this.next(26)) << 27n) + BigInt(this.next(27))) * 1.1102230246251565e-16;
  }
}

/* GradientNoise.GRADIENT：16 个（有重复，原版就是这样，别去重） */
const GRADIENT = [
  [1, 1, 0], [-1, 1, 0], [1, -1, 0], [-1, -1, 0],
  [1, 0, 1], [-1, 0, 1], [1, 0, -1], [-1, 0, -1],
  [0, 1, 1], [0, -1, 1], [0, 1, -1], [0, -1, -1],
  [1, 1, 0], [0, -1, 1], [-1, 1, 0], [0, -1, -1],
];

const SQRT_3 = Math.sqrt(3);
const F2 = 0.5 * (SQRT_3 - 1.0);
const G2 = (3.0 - SQRT_3) / 6.0;

export class SimplexNoise {
  /* noiseOffsetScale = 0 等价于原版的 discardNoiseOffset = true。
   * seed 也可以直接给一个 RandomSource：原版的 NoiseStack 让几层噪声共用一个随机源，
   * 逐层从同一个流里取置换表（Biome.FROZEN_TEMPERATURE_NOISE 就是这样）。 */
  constructor(seed, noiseOffsetScale = 0) {
    const rnd = typeof seed?.nextDouble === 'function' ? seed : new LegacyRandomSource(seed);
    this.offsetX = rnd.nextDouble() * noiseOffsetScale;
    this.offsetY = rnd.nextDouble() * noiseOffsetScale;
    this.offsetZ = rnd.nextDouble() * noiseOffsetScale;
    this.perms = new Uint8Array(256);
    for (let i = 0; i < 256; i++) this.perms[i] = i;
    for (let i = 0; i < 256; i++) {
      const o = rnd.nextInt(256 - i);
      const t = this.perms[i];
      this.perms[i] = this.perms[o + i];
      this.perms[o + i] = t;
    }
  }

  permute(x) { return this.perms[x & 0xff]; }

  corner(index, x, y, z, base) {
    let t = base - x * x - y * y - z * z;
    if (t < 0) return 0;
    t *= t;
    const g = GRADIENT[index];
    return t * t * (g[0] * x + g[1] * y + g[2] * z);
  }

  /* 原版返回 float，这里也用 fround 收一次，比较时才对得上 */
  get(xin0, yin0) {
    const xin = xin0 + this.offsetX;
    const yin = yin0 + this.offsetY;
    const s = (xin + yin) * F2;
    const i = Math.floor(xin + s);
    const j = Math.floor(yin + s);
    const t = (i + j) * G2;
    const x0 = xin - (i - t);
    const y0 = yin - (j - t);
    const i1 = x0 > y0 ? 1 : 0;
    const j1 = x0 > y0 ? 0 : 1;
    const x1 = x0 - i1 + G2;
    const y1 = y0 - j1 + G2;
    const x2 = x0 - 1 + 2 * G2;
    const y2 = y0 - 1 + 2 * G2;
    const ii = i & 0xff;
    const jj = j & 0xff;
    const gi0 = this.permute(ii + this.permute(jj)) % 12;
    const gi1 = this.permute(ii + i1 + this.permute(jj + j1)) % 12;
    const gi2 = this.permute(ii + 1 + this.permute(jj + 1)) % 12;
    const n0 = this.corner(gi0, x0, y0, 0, 0.5);
    const n1 = this.corner(gi1, x1, y1, 0, 0.5);
    const n2 = this.corner(gi2, x2, y2, 0, 0.5);
    return Math.fround(70 * (n0 + n1 + n2));
  }
}

/* Biome.BIOME_INFO_NOISE */
export const BIOME_INFO_NOISE = new SimplexNoise(2345, 0);
