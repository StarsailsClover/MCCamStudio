/* 世界场景：相机 / 矩阵 / 裁剔除 / 接地阴影都在这里算，
 * 真正画图交给后端（WebGPU 或 WebGL2），两个后端共用同一份网格数据
 */
//    GitHub@StarsailsClover
import { loadAssets } from './blocks.js';
import { loadWorld } from './world.js';
import { meshChunk } from './mesher.js';
import { buildCharGeometry } from '../lib/charGeom.js';
import { buildStudio } from '../lib/studio.js';
import { skyAt } from './sky.js';
import { makeCloudTexture } from './clouds.js';
import { applyProps } from './props.js';
import { buildLight } from './light.js';
import { createBackend } from './backends/index.js';

/* ── 矩阵 ── */
export const mat = {
  ident: () => new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]),
  mul(a, b) {
    const o = new Float32Array(16);
    for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
      let s = 0;
      for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k];
      o[c * 4 + r] = s;
    }
    return o;
  },
  perspective(fovy, aspect, near, far) {
    const f = 1 / Math.tan(fovy / 2), nf = 1 / (near - far);
    return new Float32Array([f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) * nf, -1, 0, 0, 2 * far * near * nf, 0]);
  },
  lookAt(eye, center, up) {
    const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
    const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
    const z = norm(sub(eye, center)), x = norm(cross(up, z)), y = cross(z, x);
    return new Float32Array([x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dot(x, eye), -dot(y, eye), -dot(z, eye), 1]);
  },
  /* 平移 · Y 轴旋转 · 均匀缩放 */
  trs(t, yaw, s) {
    const c = Math.cos(yaw), n = Math.sin(yaw);
    return new Float32Array([c * s, 0, -n * s, 0, 0, s, 0, 0, n * s, 0, c * s, 0, t[0], t[1], t[2], 1]);
  },
  /* 绕枢轴 (px,py,pz) 的 X/Z 小角度旋转（点头/转头用） */
  pivot(pv, rx, ry) {
    const cx = Math.cos(rx), sx = Math.sin(rx), cy = Math.cos(ry), sy = Math.sin(ry);
    const Ry = [cy, 0, sy, 0, 0, 1, 0, 0, -sy, 0, cy, 0, 0, 0, 0, 1];
    const Rx = [1, 0, 0, 0, 0, cx, sx, 0, 0, -sx, cx, 0, 0, 0, 0, 1];
    const R = mat.mul(Ry, Rx);
    R[12] = pv[0] - (R[0] * pv[0] + R[4] * pv[1] + R[8] * pv[2]);
    R[13] = pv[1] - (R[1] * pv[0] + R[5] * pv[1] + R[9] * pv[2]);
    R[14] = pv[2] - (R[2] * pv[0] + R[6] * pv[1] + R[10] * pv[2]);
    return R;
  },
};

export class WorldScene {
  constructor(canvas, backend) {
    this.canvas = canvas;
    this.backend = backend;
    this.backendName = backend.name;
    this.chunks = [];
    this.water = [];
    this.quads = 0;
    this.wquads = 0;
    this.vertBytes = 0;
    this.time = 0;
    this.studio = false;
    this.fog = [60, 150];
    /* 一天里的时刻：0…24，默认 9.5（上午），?time= 可钉住，18 点能看日落 */
    const q = new URLSearchParams(location.search);
    const raw = q.get('time') ?? q.get('hour');
    const h = raw == null ? NaN : Number(raw);
    this.hour = Number.isFinite(h) ? Math.max(0, Math.min(24, h)) : 9.5;
    this.atm = skyAt(this.hour);
    this.clouds = q.get('clouds') !== 'off';
    this.cloudTex = null;
    this.propsOn = q.get('props') !== 'off';
    this.propCount = 0;
    this.lastShadow = new Float32Array(30);
  }

  static async create(canvas, { prefer = 'auto' } = {}) {
    const { backend, tried } = await createBackend(canvas, prefer);
    const s = new WorldScene(canvas, backend);
    s.tried = tried;
    return s;
  }

  info() { return this.backend.info(); }

  /* ── 载入：资源 → 区块 → 逐区块网格与上传（每块让出主线程） ── */
  async load({ base = 'world', radius = 4, regions = ['r.0.0', 'r.0.-1', 'r.-1.0'], onProgress, studio = false } = {}) {
    const t0 = performance.now();
    const assets = await loadAssets(base);
    this.studio = !!studio;
    let list = [];
    if (!studio) {
      const world = await loadWorld({ base, regions, radius });
      if (!world.chunks.size) throw new Error('no chunks in radius ' + radius);
      world.palette = assets.palette;
      const pm = new URLSearchParams(location.search).get('props');
      this.propCount = this.propsOn
        ? applyProps(world, { wishTree: pm !== 'torches', wishTorch: pm !== 'tree' })
        : 0;
      world.noLight = new URLSearchParams(location.search).get('light') === 'off';
      const tl = performance.now();
      buildLight(world);
      this.lightMs = world.light ? world.light.ms : 0;
      this.lightWall = performance.now() - tl;
      this.world = world;
      list = [...world.chunks.values()];
    } else {
      /* 摄影棚：不读世界，只留角色和一块无限地面 */
      this.world = null;
    }
    this.assets = assets;
    if (this.clouds) {
      this.cloudTex = this.cloudTex || makeCloudTexture();
      this.backend.setClouds?.(this.cloudTex);
    }
    const loadMs = performance.now() - t0;

    const t1 = performance.now();
    let done = 0;
    this.chunks = [];
    this.water = [];
    this.quads = 0;
    this.wquads = 0;
    this.vertBytes = 0;
    for (const c of list) {
      const m = meshChunk(c, this.world);
      if (m.data.length) this.chunks.push(this.uploadChunk(m.data));
      if (m.water.length) this.water.push(this.uploadChunk(m.water));
      this.quads += m.quads;
      this.wquads += m.wquads;
      done++;
      if (onProgress) onProgress(done / list.length, `网格 ${done}/${list.length} 区块`);
      if ((done & 3) === 0) await new Promise((r) => setTimeout(r, 0));
    }
    this.meshMs = performance.now() - t1;
    this.loadMs = loadMs;
    this.backend.setAtlas(assets.atlas);
    /* 视距边缘要藏进雾里，否则会看到世界的「切面」 */
    const far = radius * 16;
    this.fog = [far * 0.30, far * 0.88];
    this.stats = { chunks: list.length, quads: this.quads, waterQuads: this.wquads, props: this.propCount, lightMs: this.lightWall || 0, loadMs, meshMs: this.meshMs, mb: this.vertBytes / 1048576, studio: this.studio, backend: this.backendName };
    return this.stats;
  }

  uploadChunk(data) {
    const h = this.backend.uploadChunk(data);
    this.vertBytes += data.byteLength;
    const n = data.length / 11;
    /* 包围盒（世界坐标），用于视锥剔除 */
    let x0 = 1e9, y0 = 1e9, z0 = 1e9, x1 = -1e9, y1 = -1e9, z1 = -1e9;
    for (let i = 0; i < data.length; i += 11) {
      const x = data[i], y = data[i + 1], z = data[i + 2];
      if (x < x0) x0 = x; if (x > x1) x1 = x;
      if (y < y0) y0 = y; if (y > y1) y1 = y;
      if (z < z0) z0 = z; if (z > z1) z1 = z;
    }
    return { ...h, n, box: [x0, y0, z0, x1, y1, z1] };
  }

  /* ── 角色 ── */
  setSkin(pixels) {
    const bytes = new Uint8Array(pixels.buffer || pixels);
    this.backend.setSkin(bytes);
    const geom = buildCharGeometry(pixels, 0.02);
    this.backend.setCharGeometry(geom);
    this.charCount = geom.length / 8;
  }

  /* ── 渲染 ── */
  render({ eye, target, fov = 0.9, charPos = [0.5, 64, 0.5], charYaw = Math.PI, headPitch = 0, headYaw = 0, t = 0 }) {
    const W = this.canvas.width, H = this.canvas.height;
    const aspect = W / H;
    const proj = mat.perspective(fov, aspect, 0.08, 600);
    const view = mat.lookAt(eye, target, [0, 1, 0]);
    const vp = mat.mul(proj, view);

    /* 天空基向量：跟相机朝向一致 */
    const fraw = [target[0] - eye[0], target[1] - eye[1], target[2] - eye[2]];
    const fl = Math.hypot(...fraw) || 1;
    const f = fraw.map((v) => v / fl);
    const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    const r0 = cross(f, [0, 1, 0]);
    const rl = Math.hypot(...r0) || 1;
    const right = r0.map((v) => v / rl);
    const up = cross(right, f);

    /* 视锥剔除后只提交可见区块 */
    const visible = [];
    for (const c of this.chunks) if (this.inView(c.box, vp)) visible.push(c);
    const water = [];
    for (const c of this.water) if (this.inView(c.box, vp)) water.push(c);

    const shadow = this.world ? this.shadowData(charPos) : this.studioShadow(charPos);
    /* 没有世界时铺摄影棚地面：角色脚底就是地面 */
    const studio = this.world ? null : buildStudio(charPos[0], charPos[2], charPos[1] - 1);
    const model = mat.trs(charPos, charYaw, 1 / 16);
    const head = mat.pivot([0, 24, 0], headPitch, headYaw);

    const atm = skyAt(this.hour);
    this.debug = { W, H, aspect: +aspect.toFixed(3), visible: visible.length, total: this.chunks.length, hour: this.hour };
    this.backend.render({
      W, H, vp, eye, fog: this.fog,
      sky: { right, up, fwd: f, tan: Math.tan(fov / 2), aspect },
      atm, clouds: this.clouds,
      chunks: visible, water, shadow, studio, model, head, t,
    });
    this.time = t;
  }

  /* 运行时开关云层：菜单勾选后不用重载页面 */
  setClouds(on) {
    this.clouds = !!on;
    if (this.clouds && !this.cloudTex) this.cloudTex = makeCloudTexture();
    if (this.clouds) this.backend.setClouds?.(this.cloudTex);
  }

  /* 摄影棚没有地形，脚下一块固定大小的软阴影，角色才不像悬空 */
  studioShadow([cx, cy, cz]) {
    const R = 0.68, y = cy - 1 + 0.004;
    const q = [[-R, -R], [R, -R], [R, R], [-R, -R], [R, R], [-R, R]];
    const out = new Float32Array(30);
    q.forEach(([x, z], i) => {
      out.set([cx + x, y, cz + z, x / R, z / R], i * 5);
    });
    return out;
  }

  /* 每帧重建的阴影四边形：四角各自贴地 */
  shadowData(charPos) {
    const R = 0.68;
    const [cx, cy, cz] = charPos;
    const base = cy + 0.02;
    /* 四角各自贴地，但台阶落差超过半格就压平，免得阴影顺着悬崖垂下去 */
    const gy = (x, z) => {
      const y = this.world.topSolid(Math.floor(x), Math.floor(z));
      if (y == null) return base;
      const h = y + 1 + 0.02;
      return Math.abs(h - base) > 0.55 ? base : h;
    };
    const corners = [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]].map(([u, v]) => {
      const x = cx + u * R, z = cz + v * R;
      return [x, gy(x, z), z, u, v];
    });
    const data = this.lastShadow;
    corners.forEach((c, i) => data.set(c, i * 5));
    return data;
  }

  /* AABB 视锥剔除：把 8 个角投到裁剪空间，全部在同一侧外就丢 */
  inView(b, vp) {
    let out = 0x3f;
    const [x0, y0, z0, x1, y1, z1] = b;
    for (let i = 0; i < 8; i++) {
      const x = i & 1 ? x1 : x0, y = i & 2 ? y1 : y0, z = i & 4 ? z1 : z0;
      const cx = vp[0] * x + vp[4] * y + vp[8] * z + vp[12];
      const cy = vp[1] * x + vp[5] * y + vp[9] * z + vp[13];
      const cw = vp[3] * x + vp[7] * y + vp[11] * z + vp[15];
      if (cx < -cw) out &= ~1; if (cx > cw) out &= ~2;
      if (cy < -cw) out &= ~4; if (cy > cw) out &= ~8;
      /* 近/远平面先不管（区块贴地，人数级场景不会因为这点误差出问题） */
      if (!out) return false;
    }
    return true;
  }

  dispose() { this.backend.dispose?.(); }
}
