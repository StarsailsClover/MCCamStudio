/* 世界场景：相机 / 矩阵 / 裁剔除 / 接地阴影都在这里算，
 * 真正画图交给后端（WebGPU 或 WebGL2），两个后端共用同一份网格数据
 */
//    GitHub@StarsailsClover
import { loadAssets, loadImage } from '../assets/blocks.js';
import { loadWorld, makeChunk, RegionSource } from './world.js';
import { loadBiomes } from './biome.js';
import { parseStructure } from '../struct/nbtStruct.js';
import { meshChunk } from './mesher.js';
import { buildLight, lightFactor, lightBrightness } from './light.js';
import { pick } from './raycast.js';
import { destroyProgressPerTick, DIG_DELAY } from './dig.js';
import { refreshStairsAround, VEC, OPP } from './stairs.js';
import { dropUnsupported } from './survival.js';
import { buildCharGeometry, BONE_COUNT, BONE_INDEX, BONES } from '../lib/charGeom.js';
import { loadCloudCells, cloudScroll, cloudOrigin, buildCloudMesh, cameraCloudPos } from './clouds.js';
import {
  WeatherState, applyWeather, buildWeatherMesh, updateRainFog, rainFogRange,
  precipitationAt, WEATHER_RADIUS,
} from './weather.js';
import { BIOME_INFO_NOISE } from './noise.js';
import { applyProps, placeAnimDemo } from './props.js';
import { loadTimelines, tickFromHour, moonPhaseOf, atmosphericFog, renderDistanceFog, rgbOf, MEDIUM_FOG, mediumFogRange } from './env.js';
import { lightmapParams } from './lightmap.js';
import { sunDir } from './sky.js';
import { buildStars, buildSunriseFan, placeSunriseFan, starRotation, buildSunQuad, buildMoonQuad, sunAngleOf } from './skymesh.js';
import { loadEntities } from './entities.js';
import { buildMobGeometry, mobBones, mobAnimPose, MOBS_SAMPLE, mobClipPose, clipLength, WORLD_CLIPS } from './mobs.js';
import { BRAIN_SAMPLE, brainHit } from './brain.js';
import { mat } from '../lib/mat4.js';
import { buildBoneMatrices, poseFromHead } from '../lib/pose.js';
import { createFaceRig, paintFaceBase } from '../lib/face.js';
import { buildFaceLayers } from '../lib/faceLayers.js';
import { eyesOf } from '../lib/tnpLid.js';
import { buildStudio } from '../lib/studio.js';
import { createBackend } from './backends/index.js';
import { AnimAtlas } from './animtex.js';
import { buildBookData, buildGlyphData } from './bookmesh.js';
import { buildSignTextVertices } from './signmesh.js';

/* TEMP DEBUG: 暴露网格函数，定位岩浆 UV */

/* ── 矩阵 ──
 * mat 已抽到 ../lib/mat4.js，pose.js 与这里共用；场景仍从这里 re-export，
 * 老调用点（任何 import { mat } from scene.js 的地方）不用改。
 */
export { mat };


export class WorldScene {
  constructor(canvas, backend) {
    this.canvas = canvas;
    this.backend = backend;
    this.backendName = backend.name;
    /* CloudStatus：off / fast（平面，只有底面）/ fancy（挤出成方块，默认） */
    this.cloudStatus = new URLSearchParams(location.search).get('clouds') || 'fancy';
    this.clouds = this.cloudStatus !== 'off';
    this.cloudFancy = this.cloudStatus !== 'fast';
    this.props = new URLSearchParams(location.search).get('props') !== 'off';
    /* 调试：?rainvis=off 只关竖片、不关天气状态与它改的大气，用来把
     * 「雨柱本身画错」和「雨把整帧调错」分开（后端一致性对照用）。 */
    this.rainVis = new URLSearchParams(location.search).get('rainvis') !== 'off';
    /* options.gamma()：原版亮度滑杆，默认 0.5。?gamma=0 完全线性，?gamma=1 最亮 */
    const g = new URLSearchParams(location.search).get('gamma');
    this.gamma = g == null ? 0.5 : Math.max(0, Math.min(1, parseFloat(g) || 0));
    this.chunks = [];
    this.water = [];
    /* 流式加载：key "cx,cz" → { solid: [handle], water: [handle] }，卸载时按这份表回收缓冲 */
    this.chunkHandles = new Map();
    this.regionSource = null;
    this.pendingChunks = new Set();
    this.streaming = false;
    this.lastStream = 0;
    this.quads = 0;
    this.vertBytes = 0;
    this.time = 0;
    /* 时刻：0…24 小时，6 日出 / 12 正午 / 18 日落。?time= 可以钉住，UI 也能拖 */
    const q = new URLSearchParams(location.search);
    /* 同 App.jsx：Number(null) === 0，没带 ?time= 时必须落回 9.5 时而不是午夜 */
    const raw = q.get('time') ?? q.get('hour');
    const h = raw == null ? NaN : Number(raw);
    this.hour = Number.isFinite(h) ? Math.max(0, Math.min(24, h)) : 9.5;
    /* 日夜循环：?day=<每小时多少秒> 或者 UI 勾选。hourBase 钉住起点，
     * 时间用相机同一根时钟推进，导出的成片和预览走的是同一条曲线。 */
    this.dayRate = Number(q.get('day') || 0) || 0;
    this.hourBase = this.hour;
    /* `?moon=0..7` 钉住月相拍定格；不给就按世界天数取样（见 render）。
     * Number(null) === 0，所以先判 null；非数字一律当没给，别把 NaN 送进贴图格子 */
    const mq = q.get('moon');
    const mv = mq == null ? NaN : Number(mq);
    this.moonOverride = Number.isFinite(mv) ? ((Math.round(mv) % 8) + 8) % 8 : null;
    /* `?medium=water|lava` 强制介质雾，拍定格用；不给就按眼睛所在方块判 */
    const mo = q.get('medium');
    this.mediumOverride = mo === 'water' || mo === 'lava' || mo === 'air' ? mo : null;
    /* 太阳方向的明暗：正对太阳的面亮、背光面暗。?sunshade=off 关掉做 A/B */
    this.sunShade = q.get('sunshade') === 'off' ? 0 : 1;
    this.fog = [60, 150];
    /* 生物：位置 + 朝向 + 可选的骨角度；图集与几何按需上传 */
    this.mobs = [];
    /* 天气：演示存档没有 level.dat，所以 rain/thunder 由 ?weather= 决定（clear 默认）；
     * 雨量本身还是原版那条每 tick ±0.01 的爬坡，不是直接置 1 */
    this.weather = new WeatherState().setMode(q.get('weather') || 'clear').snap();
    this.rainFogMul = 0;
    this.weatherRadius = Math.max(3, Math.min(10, Number(q.get('weatherradius')) || WEATHER_RADIUS));
    this.lastFrameT = 0;
    this.mobMeta = null;
    this.mobGeo = new Map();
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
  async load({ base = null, radius = 4, regions = ['r.0.0', 'r.0.-1', 'r.-1.0'], onProgress } = {}) {
    /* ?base=world_srv：换一份存档（演示存档零实体，实体那块要另一份才看得见）。
     * 只换「区块 + 实体」，资产（方块表、图集、时间曲线、日月雨雪）永远读 world/：
     * 换存档不该顺手换掉一套贴图。 */
    base = base || new URLSearchParams(location.search).get('base') || 'world';
    const q = new URLSearchParams(location.search);
    const assetBase = 'world';
    const t0 = performance.now();
    const assets = await loadAssets(assetBase);
    /* ?tint=flat：不挂群系表，退回旧的固定近似色 —— 只用来拍「着色前/后」对照 */
    const flatTint = new URLSearchParams(location.search).get('tint') === 'flat';
    const [world, biomes, env, sunImg, moonImg] = await Promise.all([
      loadWorld({ base, regions, radius }),
      flatTint ? null : loadBiomes(assetBase),
      loadTimelines(`${assetBase}/timelines.min.json`),
      loadImage(`${assetBase}/env/sun.png`),
      loadImage(`${assetBase}/env/moon_phases.png`),
    ]);
    world.biomes = biomes;
    /* 天空/雾/云的时间曲线（Timelines.OVERWORLD_DAY 烘出来的） */
    this.env = env;
    /* 星野与日出日落扇形：几何是常量（种子 10842 / 18 顶点扇），每帧只换矩阵和颜色 */
    this.skyStars = buildStars();
    this.skyFan = buildSunriseFan();
    /* 天体：原版 textures/environment/celestial/sun.png 与 8 张月相图（bake-celestial 拼成 4×2）。
     * 月相按 timeline/moon.json 取样，取样点见 render() 里的 totalTicks。
     * 演示存档没有 level.dat，日历从 day 0 起算（覆盖值在构造函数里从 URL 读）。 */
    this.moonPhase = this.moonOverride ?? 0;
    this.backend.setCelestial({ sun: sunImg, moon: moonImg });
    /* 雨/雪贴图：原版 textures/environment/rain.png / snow.png（64×256） */
    const [rainImg, snowImg] = await Promise.all([
      loadImage(`${assetBase}/env/rain.png`).catch(() => null),
      loadImage(`${assetBase}/env/snow.png`).catch(() => null),
    ]);
    this.backend.setWeatherTextures?.({ rain: rainImg, snow: snowImg });
    /* 调试闸门：?skyext=off 同时关掉星野和扇形，用来给色差做对照 */
    this.skyExt = new URLSearchParams(location.search).get('skyext') !== 'off';
    if (!world.chunks.size) throw new Error('no chunks in radius ' + radius);
    world.palette = assets.palette;
    world.noLight = new URLSearchParams(location.search).get('light') === 'off';  // 调试：关光照做对照
    /* 道具要在烘焙前塞进去：树冠投影、火把暖光都靠这一步 */
    const pm = new URLSearchParams(location.search).get('props');
    this.props = this.props === false ? 0 : applyProps(world, { wishTree: pm !== 'torches', wishTorch: pm !== 'tree' });
    if (new URLSearchParams(location.search).get('animdemo') === '1') placeAnimDemo(world);
    /* ?lightsrc=save|bake|auto：默认 auto —— 存档里两套光齐全就用存档的，缺一处就重算 */
    buildLight(world, { src: new URLSearchParams(location.search).get('lightsrc') || 'auto' });
    this.world = world;
    this.assets = assets;
    /* 存档实体：只把图集里有骨架的类型加进场景，别的类型留在 world.entities 里等注册。
     * 重新载入世界时先清掉上一批（用户手动加的 mob 不动）。 */
    this.saveMobs = (world.entities || []).filter((e) => this.mobMeta?.kinds?.[e.kind]);
    this.mobs = this.mobs.filter((m) => !m.fromSave);
    for (const e of this.saveMobs) this.addMob({ ...e, fromSave: true });
    const loadMs = performance.now() - t0;

    const t1 = performance.now();
    const list = [...world.chunks.values()];
    let done = 0;
    let wq = 0;
    this.chunks = [];
    this.water = [];
    this.chunkHandles = new Map();
    this.quads = 0;
    this.vertBytes = 0;
    for (const c of list) {
      const m = meshChunk(c, world);
      const rec = { solid: [], water: [], quads: m.quads, wquads: m.wquads };
      if (m.data.length) { const h = this.uploadChunk(m.data); this.chunks.push(h); rec.solid.push(h); }
      if (m.water.length) { const h = this.uploadChunk(m.water, true); this.water.push(h); rec.water.push(h); }
      this.chunkHandles.set(`${c.cx},${c.cz}`, rec);
      this.quads += m.quads;
      wq += m.wquads;
      done++;
      if (onProgress) onProgress(done / list.length, `网格 ${done}/${list.length} 区块`);
      if ((done & 3) === 0) await new Promise((r) => setTimeout(r, 0));
    }
    this.meshMs = performance.now() - t1;
    this.loadMs = loadMs;
    /* L4：先把动画条加载出来，再把图集换成可写 canvas；之后每帧只改动画 tile */
    this.animAtlas = null;
    if (assets.defs.anim && Object.keys(assets.defs.anim).length) {
      this.animAtlas = new AnimAtlas(assets.atlas, assets.defs.anim, base);
      this.backend.setAtlas(this.animAtlas.canvas);
      await this.animAtlas.load();
      this.animTables = world.findBlocks(new Set(['minecraft:enchanting_table']));
    } else {
      this.backend.setAtlas(assets.atlas);
      this.animTables = [];
    }
    this.animHandle = null;
    this.signCache = null;
    this.animStamp = -1;
    this.animVerts = 0;
    /* 云：原版是 12×4×12 的格子方块，格子在哪儿由 clouds.png 的 alpha 决定（bake 成位图）。
     * 位图只有 11 KB，不管开关都先加载 —— 否则用 ?clouds=off 打开再点开视图菜单的云层，没有数据可建 */
    this.cloudCells = await loadCloudCells(`${assetBase}/clouds.min.json`);
    this.cloudMesh = null;
    this.cloudKey = '';
    /* 视距边缘要藏进雾里，否则会看到世界的「切面」。距离按 FogRenderer.setupFog 的
     * 渲染距离项算（rd - clamp(rd/10,4,64) .. rd），不是手挑的比例。 */
    this.radius = radius;
    this.fog = renderDistanceFog(radius);
    /* options.renderCloudsDistance：IntRange(2,128)，默认 128 区块（Options 里写死）。
     * 云网格半径 = ceil(range*16/12) 格，雾终点 = min(range*16, visual/cloud_fog_end_distance=2048)；
     * clouds.fsh 是从 0 距离就开始线性衰减，所以半径给小了云会整片淡到看不见 —— 必须按原版 128。 */
    const cr = parseInt(new URLSearchParams(location.search).get('cloudrange'), 10);
    this.cloudRange = Number.isFinite(cr) ? Math.max(2, Math.min(128, cr)) : 128;
    /* 云层高度来自 dimension_type visual/cloud_height（overworld 192.33） */
    this.cloudHeight = 192.33;
    /* 流式加载的数据源：按 r.rx.rz.mca 现取现解析，区段文件只读一次 */
    this.regionSource = new RegionSource(base);
    const sr = parseInt(new URLSearchParams(location.search).get('streamradius'), 10);
    this.streamRadius = Number.isFinite(sr) ? Math.max(1, Math.min(12, sr)) : radius;
    this.streamEnabled = new URLSearchParams(location.search).get('stream') === '1';
    this.stats = { chunks: list.length, quads: this.quads, waterQuads: wq, props: this.props, loadMs, meshMs: this.meshMs, mb: this.vertBytes / 1048576, lightMs: world.light?.ms || 0, backend: this.backendName };
    return this.stats;
  }


  /* 视图菜单里的云开关：关掉只是不画，网格留着；重新打开要按当前格子重建 */
  setClouds(on) {
    this.clouds = !!on;
    this.cloudStatus = on ? (this.cloudFancy ? 'fancy' : 'fast') : 'off';
    if (!on) this.cloudMesh = null;
    this.cloudKey = '';
  }

  /* 把 public/struct/<name>.nbt 贴到世界坐标；返回受影响的区块数。
   * 粘贴是低频操作，直接整批重建网格——按区块增量替换要维护「旧缓冲清理 +
   * 邻接区块边界重算」，收益不抵复杂度。
   */
  async paste(name, ox, oy, oz, yawK = 0) {
    const res = await fetch(`struct/${name}.nbt`);
    if (!res.ok) throw new Error(`no struct ${name} (${res.status})`);
    const st = await parseStructure(await res.arrayBuffer());
    const { touched, size, k } = this.world.stamp(st, ox, oy, oz, yawK);
    /* 贴进来的火把、灯笼要发光：光照是全局量，重新烘一遍最简单也最不容易漏。
     * 这里必须强制烘——存档里的光是贴之前的样子，照抄会让新结构没有自己的光。 */
    buildLight(this.world, { src: 'bake' });
    await this.rebuild();
    return { touched: touched.length, size, yaw: k, blocks: st.blocks.length };
  }

  /* 方块被直接改过（调试钩子/放置）后整批重建网格。低频操作，和 paste 共用一条路径。 */
  async rebuild() {
    for (const h of this.chunks) this.backend.freeChunk?.(h);
    for (const h of this.water) this.backend.freeChunk?.(h);
    this.chunks = [];
    this.water = [];
    let q = 0, wq = 0;
    for (const c of this.world.chunks.values()) {
      const m = meshChunk(c, this.world);
      if (m.data.length) this.chunks.push(this.uploadChunk(m.data));
      if (m.water.length) this.water.push(this.uploadChunk(m.water, true));
      q += m.quads;
      wq += m.wquads;
      await new Promise((r) => setTimeout(r, 0));
    }
    this.quads = q;
    this.stats = { ...this.stats, quads: q, waterQuads: wq, chunks: this.chunks.length };
    return { quads: q, waterQuads: wq, chunks: this.chunks.length };
  }

  /* ── 区块流式加载 ──
   * 每 streamStep 最多补 budget 个区块（一帧里不做太多网格），视距外的区块连同显存一起回收。
   * 网格用的是存档自带的光照（meshChunk 走 world.lightPacked），所以不需要重建光照。 */
  async loadStreamChunk(cx, cz) {
    if (!this.regionSource || !this.world) return;
    const key = `${cx},${cz}`;
    if (this.chunkHandles.has(key)) return;
    let c = this.world.chunks.get(key) || null;
    if (!c) {
      const raw = await this.regionSource.chunk(cx, cz);
      if (!raw || !this.world) return;
      c = makeChunk(raw);
      if (!c) return;
      this.world.chunks.set(key, c);
    }
    /* 先把 8 个邻居的「数据」补齐再建网格：面剔除和 AO 都要看邻居，
     * 邻居还没进表就把这一块烘了，会多画一圈本该被挡住的面（而且之后再也不会重算）。 */
    const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
    for (const [dx, dz] of DIRS) {
      const k2 = `${cx + dx},${cz + dz}`;
      if (this.world.chunks.has(k2)) continue;
      const rawN = await this.regionSource.chunk(cx + dx, cz + dz);
      if (!this.world) return;
      const cn = rawN && makeChunk(rawN);
      if (cn) this.world.chunks.set(k2, cn);
    }
    this.commitChunk(key, meshChunk(c, this.world));
  }

  /* 把一块网格挂进渲染列表（首载与重烘共用） */
  commitChunk(key, m) {
    const rec = { solid: [], water: [], quads: m.quads, wquads: m.wquads };
    if (m.data.length) { const h = this.uploadChunk(m.data); this.chunks.push(h); rec.solid.push(h); }
    if (m.water.length) { const h = this.uploadChunk(m.water, true); this.water.push(h); rec.water.push(h); }
    this.chunkHandles.set(key, rec);
    this.quads += m.quads;
    this.stats = { ...this.stats, chunks: this.world.chunks.size, quads: this.quads };
  }

  /* 重烘一块：先卸旧的（显存和面数都要退），再按现在的方块数据重新建 */
  rebuildChunk(cx, cz) {
    if (!this.world) return;
    const key = `${cx},${cz}`;
    const rec = this.chunkHandles.get(key);
    if (rec) {
      for (const h of rec.solid) { this.backend.freeChunk?.(h); this.vertBytes -= h.bytes || 0; }
      for (const h of rec.water) { this.backend.freeChunk?.(h); this.vertBytes -= h.bytes || 0; }
      this.chunks = this.chunks.filter((h) => !rec.solid.includes(h));
      this.water = this.water.filter((h) => !rec.water.includes(h));
      this.chunkHandles.delete(key);
      this.quads = Math.max(0, this.quads - (rec.quads || 0));
    }
    const c = this.world.chunks.get(key);
    if (!c) return;
    this.commitChunk(key, meshChunk(c, this.world));
  }

  /* 改一格方块后重烘它所在的区块；贴着区块边界时把邻居也重烘（面剔除要重算） */
  rebuildAround(bx, by, bz) {
    const cx = bx >> 4, cz = bz >> 4;
    this.rebuildChunk(cx, cz);
    if ((bx & 15) === 0) this.rebuildChunk(cx - 1, cz);
    if ((bx & 15) === 15) this.rebuildChunk(cx + 1, cz);
    if ((bz & 15) === 0) this.rebuildChunk(cx, cz - 1);
    if ((bz & 15) === 15) this.rebuildChunk(cx, cz + 1);
  }

  dropStreamChunk(cx, cz) {
    const key = `${cx},${cz}`;
    const rec = this.chunkHandles.get(key);
    if (rec) {
      for (const h of rec.solid) { this.backend.freeChunk?.(h); this.vertBytes -= h.bytes || 0; }
      for (const h of rec.water) { this.backend.freeChunk?.(h); this.vertBytes -= h.bytes || 0; }
      this.chunks = this.chunks.filter((h) => !rec.solid.includes(h));
      this.water = this.water.filter((h) => !rec.water.includes(h));
      this.chunkHandles.delete(key);
    }
    /* 计数也得跟着退：只减显存不减面数，统计会越跑越大 */
    this.quads = Math.max(0, this.quads - (rec?.quads || 0));
    this.world.chunks.delete(key);
    this.stats = { ...this.stats, chunks: this.world.chunks.size, quads: this.quads };
  }

  async streamStep(eye) {
    if (!this.streamEnabled || !this.regionSource || !this.world) return;
    const R = this.streamRadius;
    const ccx = Math.floor(eye[0] / 16), ccz = Math.floor(eye[2] / 16);
    let budget = 2;
    for (let dz = -R; dz <= R && budget > 0; dz++) {
      for (let dx = -R; dx <= R && budget > 0; dx++) {
        const cx = ccx + dx, cz = ccz + dz, key = `${cx},${cz}`;
        /* 有数据但还没建网格的（邻居预取带进来的）也要排上，所以看 handles 不是看 chunks */
        if (this.chunkHandles.has(key) || this.pendingChunks.has(key)) continue;
        this.pendingChunks.add(key);
        budget--;
        this.loadStreamChunk(cx, cz).catch(() => {}).finally(() => this.pendingChunks.delete(key));
      }
    }
    for (const [key, c] of [...this.world.chunks]) {
      if (Math.abs(c.cx - ccx) > R + 1 || Math.abs(c.cz - ccz) > R + 1) this.dropStreamChunk(c.cx, c.cz);
    }
  }

  uploadChunk(data, isWater = false) {
    const h = isWater ? this.backend.uploadWater(data) : this.backend.uploadChunk(data);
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
  /* 生物图集：一张 128×128 的方格图，四种人形生物共用，后端只绑一次 */
  setMobAtlas(meta, bytes) {
    this.mobMeta = meta;
    this.mobGeo.clear();
    this.backend.setMobAtlas(bytes, meta.width, meta.height);
  }

  addMob(m) {
    this.mobs.push({
      kind: m.kind || 'zombie',
      x: m.x, y: m.y, z: m.z,
      yaw: m.yaw || 0, pose: m.pose || {}, anim: m.anim || null,
      /* 沿折线走：{ path: [[x,z],…], speed, loop, snap, start } —— 位置由时间决定，
         同一时刻拍两次一定得到同一帧，导出可复现，不需要 dt 累加。 */
      motion: m.motion || null,
      /* 行为机：给了 brain 就由它驱动位移和片段，和 motion 二选一 */
      brain: m.brain || null,
      brainAt: m.brain ? this.time : null,
    });
    return this.mobs.length;
  }

  clearMobs() { this.mobs.length = 0; }

  /* 给第 i 只生物挂一个动作片段：'attack' | 'hurt' | 'death'，传 null 取消 */
  /* 打一下：交给行为机扣血、播 hurt/death */
  hit(i, dmg = 1) {
    const m = this.mobs[i];
    if (!m) return null;
    return brainHit(m, dmg, this.time);
  }

  setClip(i, name, at, phase = null) {
    const m = this.mobs[i];
    if (!m) return null;
    const t0 = at ?? this.time;
    m.clip = name ? { name, at: t0, phase } : null;
    /* 有 hold 标记的片段会把路径时钟顶住（见 MOBS_SAMPLE） */
    if (name && phase == null && m.motion && WORLD_CLIPS[name]?.hold) {
      m.motion.holds = m.motion.holds || [];
      m.motion.holds = m.motion.holds.filter((h) => Math.abs(h.at - t0) > 1e-6);
      m.motion.holds.push({ at: t0, len: clipLength(name) });
    }
    return i;
  }

  /* 调试用：把某种生物的几何重新算一遍，方便在页面里核对（不打进 GPU） */
  mobGeomOf(kind) { return buildMobGeometry(kind, this.mobMeta); }

  setSkin(pixels) {
    const bytes = new Uint8Array(pixels.buffer || pixels);
    this.backend.setSkin(bytes);
    const geom = buildCharGeometry(pixels, 0.02);
    this.backend.setCharGeometry(geom);
    this.charCount = geom.length / 8;
    /* 眼部 rig 跟着皮肤走：换了皮肤就重新找眼睛在哪一行。
     *
     * 这里**不建 3D 眼屏**。TNPmeme 的主脸（out_face.png）用的就是贴图层：
     * eraseIris 把原虹膜擦成眼白，paintFace 每帧把**原始虹膜像素**按 gaze
     * 挪回去；眼睛始终是皮肤自己的 1×2 texel，不是另画一颗眼珠。
     * 我们上一版把 TNPmeme 的 buildEyePair（独立小场景里的演示网格）搬了过来，
     * 结果在 8×8 的脸上变成两颗放大的黑瞳孔——用户看到的「手画眼」就是它。 */
    this.faceRig = null;
    this.eyePair = null;
    this.skinKey = '';
    this.lidKey = '';
    try {
      this.faceRig = createFaceRig(bytes);
      this.irisKey = null;
    } catch (e) {
      console.warn('[face] rig 建立失败，本张皮肤只做静态脸：', e.message);
    }
  }

  /* AtlasPicker 改选区后热更新 rig：不重建角色几何，只换眼层选区和挖孔。
   * base 不动，所以脸色/头发/嘴都保持原样。 */
  setFaceRects(eye, iris) {
    if (!this.faceRig || !iris) return;
    if (eye) this.faceRig.eye = { ...eye };
    this.faceRig.iris = { ...iris };
    this.faceRig.row = iris.y;
    this.faceRig.canShiftY = iris.h >= 2;
    this.irisKey = null;
    this.skinKey = '';
  }

  /* ── 天空 / 雾 / 云 ──
   * 全部来自 biomes.min.json（群系属性）+ timelines.min.json（时间曲线），
   * 基色缺省取 dimension_type/overworld.json 的值，没有任何手挑常数。
   * 原版的 attribute probe 在相机处做空间插值，这里按相机所在群系单点取样。
   */
  /* 相机所在的介质：FogRenderer 用 camera.getFluidInCamera() 判 WATER / LAVA，
   * 这里按眼睛所在方块的名字判，判不出来就是空气 */
  mediumAt(eye) {
    /* ?medium=water|lava 是拍定格用的调试开关，和 ?raindbg 一个路数，平时按方块判 */
    if (this.mediumOverride) return this.mediumOverride === 'air' ? null : this.mediumOverride;
    if (!this.world || !this.world.blockNameAtWorld) return null;
    const x = Math.floor(eye[0]), y = Math.floor(eye[1]), z = Math.floor(eye[2]);
    const name = this.world.blockNameAtWorld(x, y, z);
    if (name === 'minecraft:water') return 'water';
    if (name === 'minecraft:lava') return 'lava';
    return null;
  }

  atmosphere(hour, eye, wx = { rain: 0, thunder: 0 }) {
    const tick = tickFromHour(hour);
    const bt = this.world?.biomes;
    const id = this.world ? this.world.biomeAtWorld(eye[0], eye[1], eye[2]) : 'minecraft:plains';
    const base = {
      sky: rgbOf(bt ? bt.skyColor(id) : 0xff78a7ff),        // dimension_type visual/sky_color
      fog: rgbOf(bt ? bt.fogColor(id) : 0xffc0d8ff),        // dimension_type visual/fog_color
      cloud: [1, 1, 1, 0xcc / 255],                          // dimension_type visual/cloud_color #ccffffff
      /* visual/block_light_tint 默认 #ffd88c；主世界不覆写。
       * visual/ambient_light_color 默认 #000000，主世界覆写成 #0a0a0a。 */
      blockLightTint: rgbOf(0xffd88c),
      ambientLightColor: rgbOf(0x0a0a0a),
    };
    /* 没有 timelines 时的兜底：把 base 整个展开，别只挑三个颜色——
     * 漏掉 blockLightTint 会让光照贴图参数带 undefined，GL2 的位置为空只是静默，
     * WebGPU 那边是直接读数组崩掉（踩过一次，整页退回 WebGL2） */
    const env = this.env
      ? this.env.at(tick, base)
      : {
        ...base, skyLightFactor: 1, skyLightLevel: 15, starBrightness: 0,
        sunriseSunset: [1, 1, 1, 0], skyLightColor: [1, 1, 1],
      };
    const sun = sunDir(hour);
    const atmBase = {
      tick,
      sun,
      /* 地平线那圈是雾色，不是天色：AtmosphericFogEnvironment 把二者按视距混过。
       * 天气会先改 sky/fog，所以 horizon 必须等 applyWeather 之后再算 */
      horizon: null,
      /* 天气改的就是这两项，zenith 是它们的别名（天空 pass 读 zenith） */
      sky: env.sky,
      fog: env.fog,
      zenith: env.sky,
      cloud: env.cloud.slice(0, 3),
      /* visual/cloud_color 的 alpha（#ccffffff → 0.8），云整体透明度 */
      cloudA: env.cloud[3] ?? 1,
      skyK: env.skyLightFactor,                              // visual/sky_light_factor：1 → 0.24
      skyLightLevel: env.skyLightLevel,                       // gameplay/sky_light_level：15 → 4（天气会压到 11.56）
      dayL: Math.max(0, Math.min(1, env.skyLightLevel / 15)),
      /* 光照贴图的另外三项：都是 EnvironmentAttributes 的属性，不走时间曲线 */
      skyLightColor: env.skyLightColor,                      // visual/sky_light_color
      blockTint: env.blockLightTint,                          // visual/block_light_tint（默认 #ffd88c）
      ambient: env.ambientLightColor,                         // visual/ambient_light_color（主世界 #0a0a0a）
      stars: env.starBrightness,
      sunrise: env.sunriseSunset,
      /* 太阳落到地平线以下就别再给方块打方向光了 */
      sunUp: Math.max(0, Math.min(1, (sun[1] + 0.02) / 0.10)),
    };
    /* WeatherAttributes.RAIN / THUNDER：改 sky / fog / cloud / 光照三项 / 星 / 日出扇形。
     * horizon 用改过的 fog 与 sky 重算 —— 下雨时地平线整圈都会压暗。 */
    const atm = applyWeather(atmBase, wx.rain, wx.thunder);
    atm.zenith = atm.sky;
    atm.dayL = Math.max(0, Math.min(1, atm.skyLightLevel / 15));
    atm.horizon = atmosphericFog({ fog: atm.fog, sky: atm.sky, renderDistanceChunks: this.radius || 8 });
    /* AtmosphericFogEnvironment.setupFog 的雨项：start -= 160*m，end -= 256*m（有下限 96） */
    atm.fogRange = rainFogRange(this.fog || renderDistanceFog(this.radius || 8), this.rainFogMul);
    /* 眼睛泡在水/岩浆里时按介质雾覆盖：距离与颜色都来自 WaterFogEnvironment /
     * LavaFogEnvironment（这两个环境的 skyEnd、cloudEnd 就是 environmentalEnd，
     * 所以雾色同时当地平线色用，天空整块被压成这个颜色） */
    const med = this.mediumAt(eye);
    if (med) {
      atm.fogRange = mediumFogRange(med, { renderDistance: (this.radius || 8) * 16 });
      atm.fog = MEDIUM_FOG[med].color;
      atm.horizon = MEDIUM_FOG[med].color;
    }
    /* SkyRenderer.rainBrightness = 1 - rainLevel：日月贴图的 alpha 跟着雨量掉 */
    atm.rainBrightness = 1 - Math.max(0, Math.min(1, wx.rain || 0));
    return atm;
  }

  /* ── 渲染 ──
   * pose：{ head: {rx,ry,rz,tx,ty,tz}, body: {...}, ... }（缺省骨按零变换）
   * 仍接受旧的 headPitch / headYaw 两参数，内部合成一份只有头的 pose。
   * face：{ gaze, blinkL, blinkR }；给了就先烘一帧表情贴图再上传，否则用静态皮肤。
   */
  render({ eye, target, fov = 0.9, charPos = [0.5, 64, 0.5], charYaw = Math.PI, pose = null, headPitch, headYaw, face = null, ghosts: ghostIn = null, t = 0, look = null, charVisible = true }) {
    const prof = this.prof || (this.prof = { n: 0, pre: 0, draw: 0, total: 0, lastPre: 0, lastDraw: 0, face: 0, mobs: 0, shad: 0, sky: 0, mesh: 0 });
    const _t0 = performance.now();
    const W = this.canvas.width, H = this.canvas.height;
    /* 时刻必须由这一帧的 t 算出，不能写回 this.hour：预览循环和导出循环是两根时钟，
     * 共用一个字段会互相覆盖，成片就会卡在某一时刻（踩过一次）。 */
    const hour = this.dayRate ? (this.hourBase + t * this.dayRate) % 24 : this.hour;
    /* 月相取样：总 tick = 已经过去的天数 * 24000 + 当日 tick。没有 level.dat 时天数从 0 起算，
     * 一旦读上 level.dat 的 DayTime，这里换成 DayTime + 当日 tick 即可（同一个式子）。 */
    const elapsedDays = this.dayRate ? Math.floor((this.hourBase + t * this.dayRate) / 24) : 0;
    this.moonPhase = this.moonOverride ?? moonPhaseOf(elapsedDays * 24000 + tickFromHour(hour));
    const aspect = W / H;
    const proj = mat.perspective(fov, aspect, 0.08, 600);
    const view = mat.lookAt(eye, target, [0, 1, 0]);
    const vp = mat.mul(proj, view);
    /* 流式加载：每 700ms 让 role 一步，补 2 个区块、回收视距外的。异步跑，不堵这一帧 */
    if (this.streamEnabled && !this.streaming && performance.now() - this.lastStream > 700) {
      this.lastStream = performance.now();
      this.streaming = true;
      this.streamStep(eye).catch(() => {}).finally(() => { this.streaming = false; });
    }

    /* 天空基向量：跟相机朝向一致 */
    const fraw = [target[0] - eye[0], target[1] - eye[1], target[2] - eye[2]];
    const fl = Math.hypot(...fraw) || 1;
    const f = fraw.map((v) => v / fl);
    const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    const r0 = cross(f, [0, 1, 0]);
    const rl = Math.hypot(...r0) || 1;
    const right = r0.map((v) => v / rl);
    const up = cross(right, f);

    this.updateAnim(t, eye, charPos);

    /* 视锥剔除后只提交可见区块 */
    const visible = [];
    for (const c of this.chunks) if (this.inView(c.box, vp)) visible.push(c);
    const water = [];
    for (const c of this.water) if (this.inView(c.box, vp)) water.push(c);

    /* 先解出这一帧每只生物在哪、朝哪、腿摆到哪，影子、绘制、光照都读同一份 */
    /* 死亡片段一开始，路径时钟就停在那一点（见 MOBS_SAMPLE 的 mt.freeze） */
    for (const m of this.mobs) {
      if (m.clip?.name === 'death' && m.motion && m.clip.phase == null) m.motion.freeze = m.clip.at;
    }
    this.mobFrame = this.mobs.map((m, i) => (
      m.brain ? BRAIN_SAMPLE(m, t, charPos, this.world) : null
    ));
    const plain = [];
    this.mobs.forEach((m, i) => { if (!m.brain) plain.push(i); });
    if (plain.length) {
      const fr = MOBS_SAMPLE(plain.map((i) => this.mobs[i]), t, this.world);
      plain.forEach((idx, k) => { this.mobFrame[idx] = fr[k]; });
    }
    /* 炸掉的/消失的生物不画也不投影 */
    this.mobFrame = this.mobFrame.filter((m) => m && !m.gone);
    const _sA = performance.now();
    /* 选中方块：视线（玩家眼睛 + 相机朝向，由 WorldApp 传进来）打到的那一格 */
    this._lastLook = look;
    /* 正在挖的方块永远描边（原版也是这样：视线飘一下不会让框闪走） */
    this.selection = (look && this.world ? this.pickFrom(look.origin, look.dir, 4.5) : null);
    if (!this.selection && this.dig) this.selection = { block: this.dig.block, face: this.dig.face };
    const outline = this.outlineData(this.selection);
    /* 裂纹贴图按需拉一次（HUDStudio 那套资产里没有，走 public/world/break/） */
    if (this.dig && !this.backend.brkReady && !this.backend.brkLoading) this.backend.loadBreakStages?.();
    const breakOverlay = this.breakOverlayData();
    const shadow = charVisible ? this.shadowData(charPos, eye) : null;
    const _sB = performance.now(); prof.shad += _sB - _sA;
    /* 没有世界时给一块摄影棚地面，角色才有个可以站的地方 */
    const studio = this.world ? null : this.studioFor(charPos);
    /* 角色也吃环境光：站在洞口/洞里会跟着暗，别变成自发光 */
    /* 角色脚下 +1 格各取一次：天光与方块光分开，火把下要暖、洞里要暗 */
    const pk = this.world ? this.world.lightPacked(charPos[0], charPos[1] + 1, charPos[2]) : 15 * 16;
    const cSky = Math.floor(pk / 16), cBlk = pk - cSky * 16;
    /* 天光要跟着时刻走：夜里站在露天也是暗的，火把那份照旧 */
    /* 天气：先把 rainLevel 推到这一帧（20 Hz 的 tick），再据此改属性、算雨的雾。
     * 雾的靠近是 frame-rate 相关的（原版就是乘 deltaTicks），所以 dt 用真实帧间隔。 */
    const wtick = Math.floor(t * 20);
    const wpart = t * 20 - wtick;
    this.weather.tickTo(wtick);
    const wx = this.weather.sample(wpart);
    const dtTicks = Math.max(0, Math.min(2, (t - this.lastFrameT) * 20));
    this.lastFrameT = t;
    const camSky = this.world ? Math.floor(this.world.lightPacked(eye[0], eye[1], eye[2]) / 16) : 15;
    const camBiome = this.world ? this.world.biomeAtWorld(eye[0], eye[1], eye[2]) : 'minecraft:plains';
    const camPrecip = this.world?.biomes ? this.world.biomes.get(camBiome).hp !== false : true;
    this.rainFogMul = updateRainFog(this.rainFogMul, {
      rain: wx.rain, skyLight: camSky, hasPrecip: camPrecip, dtTicks,
    });
    const _kA = performance.now();
    const atm = this.atmosphere(hour, eye, wx);
    /* 日出日落扇形只在 SUNRISE_SUNSET_COLOR 的 alpha > 0 时存在（曲线外一圈是 0） */
    const sunA = sunAngleOf(hour);
    const celestial = this.skyExt
      ? { sun: buildSunQuad(sunA), moon: buildMoonQuad(sunA + Math.PI, this.moonPhase) }
      : null;
    const fanOn = this.skyExt && atm.sunrise[3] > 0.002;
    const skyFan = fanOn ? placeSunriseFan(this.skyFan, atm.sun, atm.sunrise[3]) : null;
    prof.sky += performance.now() - _kA;
    const charLight = [lightFactor(cSky) * atm.skyK, lightFactor(cBlk)];
    /* 玩家 0.9375（AvatarRenderer.scale），怪物在 mobs.js 里用 1/16 */
    /* 第一人称把角色矩阵压成零矩阵：几何退化，不画本体也不投影（原版 hideGui/本地玩家） */
    const model = charVisible ? mat.trs(charPos, charYaw, 0.9375 / 16) : new Float32Array(16);
    /* 骨矩阵：先算模型空间内的关节变换，最后统一乘 model 落到世界 */
    const p = pose || (headPitch === undefined && headYaw === undefined
      ? null
      : poseFromHead(headPitch || 0, headYaw || 0));
    const bones = buildBoneMatrices(p, this.boneBuf || (this.boneBuf = new Float32Array(BONE_COUNT * 16)));
    /* 弯折：只有四肢有语义，打包成 [rarm, larm, rleg, lleg] 交给后端着色器 */
    const bend = [
      p.rarm?.bend || 0, p.larm?.bend || 0, p.rleg?.bend || 0, p.lleg?.bend || 0,
    ];

    /* 脸部：底图只烘嘴/眉，虹膜和眨眼的眼睑/睫毛走独立 decal quad。
     * 底图仍是 eraseIris 后的原皮肤，眼睛不重画；decal 采样原始皮肤的
     * u10/u13 两列，和 TNPmeme 的 irisQuads/lashStrip 同源。 */
    const _fA = performance.now();
    if (this.faceRig) {
      const mouth = face ? (face.mouth || 0) : 0;
      const open = face ? (face.open || 0) : 0;
      const brow = face ? (face.brow || 0) : 0;
      const browH = face ? (face.browH || 0) : 0;
      if (face) {
        this.lastSkin = paintFaceBase(this.faceRig, mouth, open, brow, browH);
        this.backend.updateSkin(this.lastSkin);
        this.lastFaceLayers = buildFaceLayers(
          this.faceRig, face.gaze, face.blinkL || 0, face.blinkR || 0,
          { mode: face.lashMode || 'brow', irisMode: face.irisMode || 'skin', irisDark: face.irisDark || 0, irisAlign: face.irisAlign || 0, irisLock: face.irisLock !== false, irisGap: face.irisGap || 0 },
        );
        this.backend.setFaceDecalGeometry(this.lastFaceLayers);
        const lid = face.lidColor || this.faceRig.lid || [220, 220, 220];
        /* 眼白在皮肤底图里（createFaceRig 已把虹膜列换成 sampleSclera），
         * decal 只负责眼皮纯色 + 独立虹膜像素块。
         * 虹膜块是静态的（动的是几何，不是贴图），按选区缓存，别每帧整图重传。 */
        const ir = this.faceRig.iris;
        const ik = `${ir.x}|${ir.y}|${ir.w}|${ir.h}|${this.faceRig.eye.x}|${this.faceRig.eye.w}`;
        if (ik !== this.irisKey) {
          this.backend.updateDecalIris?.(this.faceRig.base, ir,
            eyesOf(this.faceRig.eye, ir));
          this.irisKey = ik;
        }
        this.backend.updateDecalLid(lid);
        this.skinKey = 'paint';
      } else {
        if (this.skinKey !== 'base') {
          this.lastSkin = this.faceRig.base;
          this.backend.updateSkin(this.faceRig.base);
          this.skinKey = 'base';
        }
        this.lastFaceLayers = null;
        this.backend.setFaceDecalGeometry(new Float32Array(0));
      }
    }

    const _fB = performance.now(); prof.face += _fB - _fA;
    /* 生物：每只一份 model × 骨矩阵，光照取脚下 +1 格（和角色同一条曲线） */
    const mobs = this.mobMeta && this.mobFrame.length ? this.mobFrame.map((m) => {
      if (!this.mobGeo.has(m.kind)) {
        this.mobGeo.set(m.kind, true);
        this.backend.setMobGeometry(m.kind, buildMobGeometry(m.kind, this.mobMeta));
      }
      const mx = Math.floor(m.x), my = Math.floor(m.y), mz = Math.floor(m.z);
      const mp = this.world ? this.world.lightPacked(mx, my + 1, mz) : 15 * 16;
      const ms = Math.floor(mp / 16), mb = mp - ms * 16;
      /* 走路循环叠在用户给的姿态上；没有 anim 就只用静止姿态 */
      const ap = mobAnimPose(m.kind, m.anim, t);
      let pose = ap ? { ...ap, ...m.pose } : m.pose;
      /* 动作片段叠在走路上：片段有的骨覆盖，没有的骨继续走 */
      let tip = 0, hurt = false, sc = 1, scY = null, overlay = 1;
      if (m.clip) {
        /* phase 有值就按「片段进度 0..1」定格，截图/比对时不怕时钟漂 */
        const ct = m.clip.phase != null
          ? m.clip.phase * clipLength(m.clip.name)
          : t - m.clip.at;
        const cp = mobClipPose(m.clip.name, ct);
        if (cp) {
          pose = { ...pose, ...cp.pose };
          tip = cp.tip;
          /* 击退：沿「身后」推一段，写回这一帧的坐标，影子才跟着动 */
          if (cp.push) {
            m.x += Math.sin(m.yaw) * cp.push;
            m.z += Math.cos(m.yaw) * cp.push;
          }
          if (cp.flash > 0.5) hurt = true;
          /* 原版 hasRedOverlay = hurtTime > 0 || deathTime > 0：死亡全程也是红的 */
          if (m.clip.name === 'death') hurt = true;
          if (cp.scale) sc = cp.scale;
          /* 苦力怕膨胀，照 CreeperRenderer.scale 原样：
           *   wobble = 1 + sin(swelling·100)·swelling·0.01
           *   g = clamp(swelling,0,1)⁴
           *   x/z = (1 + 0.4g)·wobble，y = (1 + 0.1g)/wobble  ← 各向异性
           * 闪白照 getWhiteOverlayProgress：每 0.1 格进度翻一次，亮的时候取 clamp(swelling,0.5,1)。
           * overlay 是 entity.fsh 的 mix 系数（1 = 原色，越小越白）。 */
          if (cp.swell != null) {
            const raw = cp.swell;
            const wob = 1 + Math.sin(raw * 100) * raw * 0.01;
            const g = Math.min(1, Math.max(0, raw));
            const g4 = g * g * g * g;
            sc = (1 + g4 * 0.4) * wob;
            scY = (1 + g4 * 0.1) / wob;
            const white = Math.floor(raw * 10) % 2 === 0 ? 0 : Math.min(1, Math.max(0.5, raw));
            if (white > 0) overlay = 1 - 0.75 * white;
          }
        }
      }
      const scale3 = scY == null ? sc : [sc, scY, sc];
      return {
        kind: m.kind,
        hurt,
        overlay,
        model: tip
          ? mat.mul(mat.trs([m.x, m.y, m.z], m.yaw, scale3), mat.pivotTrs([0, 0, 0], 0, 0, tip))
          : mat.trs([m.x, m.y, m.z], m.yaw, scale3),
        bones: mobBones(m.kind, pose),
        light: [lightFactor(ms) * atm.skyK, lightFactor(mb)],
      };
    }) : null;

    /* 洋葱皮：前后各一帧的姿态，只画身体不画脸。
     * 骨矩阵每张各占一块缓冲 —— 后端一帧内要连着画，共用一块会被后画的覆盖。 */
    let ghostList = null;
    if (ghostIn && ghostIn.length) {
      if (!this.ghostBufs) this.ghostBufs = [];
      ghostList = ghostIn.map((g, i) => {
        const buf = this.ghostBufs[i] || (this.ghostBufs[i] = new Float32Array(BONE_COUNT * 16));
        buildBoneMatrices(g.pose, buf);
        /* 只叠某些部位：没点名的骨缩成一个点（全零 + m33=1）。
         * 这套骨骼是每块方块刚性绑一根骨（没有混权），所以塌缩不会漏出残影；
         * 换成带混权的模型就得改成按骨丢索引了。 */
        if (g.parts && g.parts.length) {
          for (let b = 0; b < BONE_COUNT; b++) {
            if (g.parts.includes(BONES[b])) continue;
            const off = b * 16;
            buf.fill(0, off, off + 16);
            buf[off + 15] = 1;
          }
        }
        const gp = g.pose || {};
        return {
          bones: buf,
          bend: [gp.rarm?.bend || 0, gp.larm?.bend || 0, gp.rleg?.bend || 0, gp.lleg?.bend || 0],
          tint: g.tint || [1, 1, 1],
          parts: g.parts || null,
        };
      });
    }

    /* 云的滚动：CloudRenderer.prepare 用 levelRenderState.gameTime（tick）做时钟。
     * 网格只在跨格 / 相机翻过云层 / 画质切换时重建，偏移每帧走 uniform */
    if (this.cloudCells && this.clouds !== false) {
      const gameTime = Math.floor(t * 20);
      const partial = t * 20 - gameTime;
      const sc = cloudScroll({
        gameTime, partial, width: this.cloudCells.w, height: this.cloudCells.h,
        camX: eye[0], camZ: eye[2],
      });
      this.cloudVec = cloudOrigin(sc, this.cloudHeight);
      const pos = cameraCloudPos(this.cloudHeight, eye[1]);
      const key = `${sc.cellX},${sc.cellZ},${this.cloudFancy ? 1 : 0},${pos}`;
      if (!this.cloudMesh || key !== this.cloudKey) {
        this.cloudMesh = buildCloudMesh({
          clouds: this.cloudCells, cellX: sc.cellX, cellZ: sc.cellZ,
          radiusChunks: this.cloudRange, bottomY: this.cloudHeight, camY: eye[1],
          fancy: this.cloudFancy,
        });
        this.cloudKey = key;
      }
    }

    /* 天气网格：列位置/UV/alpha 每帧都跟 partial tick 变，所以整块重建。
     * 半径 10 格最多 441 列，代价远小于一次上传。 */
    if (this.world && wx.rain > 0.001) {
      const heights = new Map();
      const heightAt = (x, z) => {
        const k = x + ',' + z;
        if (heights.has(k)) return heights.get(k);
        const h = this.world.motionBlockingHeight(x, z);
        heights.set(k, h);
        return h;
      };
      const bt = this.world.biomes;
      const precipAt = (x, y, z) => precipitationAt(
        bt ? bt.get(this.world.biomeAtWorld(x, y, z)) : null, x, y, z, 63, BIOME_INFO_NOISE,
      );
      const wm = buildWeatherMesh({
        camPos: eye, radius: this.weatherRadius, gameTime: Math.floor(t * 20),
        partial: t * 20 - Math.floor(t * 20), intensity: wx.rain,
        heightAt: (x, z) => heightAt(x, z) ?? Math.floor(eye[1]),
        precipAt,
        lightAt: (x, y, z) => this.world.lightPacked(x, y, z),
      });
      this.weatherMesh = wm;
      this.backend.setWeatherMesh?.(this.rainVis ? { rain: wm.rain, snow: wm.snow } : { rain: null, snow: null });
    } else if (this.weatherMesh) {
      this.weatherMesh = null;
      this.backend.setWeatherMesh?.({ rain: null, snow: null });
    }

    /* 给无头验证留一份：叠了哪些部位是「看不见的配置」，只能这样确认生效 */
    this.lastGhostParts = ghostList ? ghostList.map((g) => (g.parts ? g.parts.slice() : null)) : null;
    const _t1 = performance.now();
    this.backend.render({
      W, H, vp, eye, fog: atm.fogRange, atm,
      celestialAlpha: atm.rainBrightness,
      /* 原版光照贴图参数：ambient / skyLightColor / blockLightTint + 三个系数 */
      lightmap: lightmapParams(atm, { gamma: this.gamma }),
      sky: { right, up, fwd: f, tan: Math.tan(fov / 2), aspect },
      chunks: this.animHandle ? [...visible, this.animHandle] : visible, water, shadow, studio, model, bones, bend, charLight, t,
      outline, breakOverlay,
      weather: wx.rain > 0.001,
      clouds: this.clouds, cloudMesh: this.cloudMesh, cloudOrigin: this.cloudVec,
      cloudColor: atm.cloud, cloudAlpha: atm.cloudA,
      /* AtmosphericFogEnvironment.setupFog：cloudEnd = min(cloudRange*16, CLOUD_FOG_END_DISTANCE=2048) */
      cloudEnd: Math.min(this.cloudRange * 16, 2048),
      ghosts: ghostList,
      mobs,
      /* 太阳落下去就把这一项平滑退掉，免得月亮位置还在给方块打方向光 */
      sunShade: this.sunShade * atm.sunUp,
      celestial,
      skyStars: this.skyStars,
      starRot: starRotation(hour),
      starCut: this.skyExt ? atm.stars : 0,
      skyFan,
      fanColor: atm.sunrise,
    });
    const _t2 = performance.now();
    prof.n++; prof.pre += _t1 - _t0; prof.draw += _t2 - _t1; prof.total += _t2 - _t0;
    prof.lastPre = _t1 - _t0; prof.lastDraw = _t2 - _t1;
    this.lastFace = face;
    this.time = t;
  }


  /* 原版附魔台只在「两格外有书架、中间一格可透光」时才吐符文。
   * 这里按 EnchantingTableBlock.BOOKSHELF_OFFSETS / isValidBookShelf 同口径判定。 */
  hasBookshelf(tb) {
    const w = this.world;
    if (!w) return false;
    const shelf = (n) => !!n && /(^|:)bookshelf$/.test(n);
    const air = (n) => !n || n === 'minecraft:air' || n === 'minecraft:cave_air' || n === 'minecraft:void_air';
    for (let dy = 0; dy <= 1; dy++) {
      for (let dx = -2; dx <= 2; dx++) {
        for (let dz = -2; dz <= 2; dz++) {
          if (Math.abs(dx) !== 2 && Math.abs(dz) !== 2) continue;
          if (!shelf(w.blockNameAtWorld(tb.x + dx, tb.y + dy, tb.z + dz))) continue;
          if (air(w.blockNameAtWorld(tb.x + dx / 2, tb.y + dy, tb.z + dz / 2))) return true;
        }
      }
    }
    return false;
  }

  /* L4 动画层：贴图帧动画 + 附魔台的书/符文，最多 20Hz 重建，静态区块不动 */
  updateAnim(t, eye, charPos) {
    const stamp = Math.floor(t * 20);
    if (stamp === this.animStamp) return;
    this.animStamp = stamp;
    if (this.animAtlas && this.animAtlas.draw(t)) this.backend.updateAtlas(this.animAtlas.canvas);
    let book = new Float32Array(0), glyph = new Float32Array(0);
    if (this.animTables && this.animTables.length) {
      const uvOf = (name) => this.assets?.defs?.uv?.[name];
      /* 书是普通受光模型，只有符文才走满亮；书跟着桌面所在格的光照走，避免整本发白 */
      const bookLight = (tb) => (this.world ? this.world.lightPacked(tb.x, tb.y, tb.z) : 15 * 16);
      book = buildBookData(this.animTables, t, uvOf, bookLight, charPos);
      glyph = buildGlyphData(this.animTables.filter((tb) => this.hasBookshelf(tb)), t, uvOf, eye);
    }
    const sign = this.signTextData();
    const total = book.length + glyph.length + (sign ? sign.length : 0);
    if (!total) return;
    const data = new Float32Array(total);
    data.set(book, 0);
    data.set(glyph, book.length);
    if (sign) data.set(sign, book.length + glyph.length);
    const h = this.backend.uploadChunk(data);
    this.backend.freeChunk?.(this.animHandle);
    this.animHandle = h;
    this.animVerts = data.length / 11;
  }

  /* 方块实体文字：只处理已经落到 world.blockEntities 的 sign / hanging_sign。
   * 每个牌子按 NBT 正反面分别生成；文字是纯色四边形，不申请新材质。 */
  signTextData() {
    const w = this.world;
    if (!w || !w.blockEntities || !w.blockEntities.length) return null;
    if (!this.signCache) this.signCache = new Map();
    const parts = [];
    let total = 0;
    for (const be of w.blockEntities) {
      if (!be.front && !be.back) continue;
      const name = w.blockNameAtWorld(be.x, be.y, be.z) || '';
      if (!/(_wall_sign|_sign|_wall_hanging_sign|_hanging_sign)$/.test(name)) continue;
      const props = w.propsAtWorld ? (w.propsAtWorld(be.x, be.y, be.z) || {}) : {};
      const key = `${be.x},${be.y},${be.z}|${name}|${JSON.stringify(props)}|${JSON.stringify(be.front)}|${JSON.stringify(be.back)}`;
      let v = this.signCache.get(key);
      if (!v) {
        const light = w.lightPacked ? w.lightPacked(be.x, be.y, be.z) : 15 * 16;
        v = new Float32Array(buildSignTextVertices({ name, props, be, x: be.x, y: be.y, z: be.z, light }));
        this.signCache.set(key, v);
        if (this.signCache.size > 128) this.signCache.delete(this.signCache.keys().next().value);
      }
      if (v.length) { parts.push(v); total += v.length; }
    }
    if (!total) return null;
    const data = new Float32Array(total);
    let off = 0;
    for (const p of parts) { data.set(p, off); off += p.length; }
    return data;
  }

  /* 摄影棚几何只在角色挪位时重算：498 个顶点，每帧重建纯属浪费 */
  studioFor(pos) {
    const key = `${pos[0].toFixed(2)}|${pos[1].toFixed(2)}|${pos[2].toFixed(2)}`;
    if (key !== this.studioKey) {
      this.studioKey = key;
      this.studioData = buildStudio(pos[0], pos[2], pos[1]);
    }
    return this.studioData;
  }

  /* 视线拾取（Entity.pick）：origin 是眼睛，dir 需归一化，reach 见 raycast.js */
  /* 拾取结果做一次归一化：仓库里同时存在两种 pick 返回（本线的 {block:[x,y,z], face} 与
   * UI 线补的 {x,y,z,name,normal}），调用方只认这一种，免得 merge 完就炸。 */
  pickFrom(origin, dir, reach) {
    if (!this.world) return null;
    const h = pick(this.world, origin, dir, reach);
    if (!h) return null;
    const block = Array.isArray(h.block) ? h.block : [h.x, h.y, h.z];
    if (!block || block[0] == null) return null;
    const face = h.face || h.normal || [0, 0, 0];
    return { block, face, t: h.t ?? h.dist ?? 0, name: h.name || (this.world.blockNameAtWorld(...block)) };
  }

  /* 选中方块的描边（ShapeRenderer 那条，黑 0.4、宽 2px）。
   * 后端只保证 1px 的 GL 线，WebGPU 的 line-list 更是写死 1px，
   * 所以这里直接把 12 条边做成 0.03 粗的细长三棱柱——两条后端共用三角形管线，粗细也一致。 */
  outlineData(sel) {
    if (!sel) { this._outline = null; this._outlineKey = null; return null; }
    const key = sel.block.join(',');
    if (this._outlineKey === key && this._outline) return this._outline;
    const [bx, by, bz] = sel.block;
    const e = 0.002, t = 0.05;
    const x0 = bx - e, y0 = by - e, z0 = bz - e, x1 = bx + 1 + e, y1 = by + 1 + e, z1 = bz + 1 + e;
    const P = [
      [x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1],
      [x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1],
    ];
    const EDGES = [[0, 1], [1, 2], [2, 3], [3, 0], [4, 5], [5, 6], [6, 7], [7, 4], [0, 4], [1, 5], [2, 6], [3, 7]];
    const out = [];
    const quad = (a, b, c, d) => {
      for (const p of [a, b, c, a, c, d]) out.push(p[0], p[1], p[2], 0, 0, 0, 0.5);
    };
    for (const [ia, ib] of EDGES) {
      const A = P[ia], B = P[ib];
      const axis = Math.abs(B[0] - A[0]) > 1e-6 ? 0 : Math.abs(B[1] - A[1]) > 1e-6 ? 1 : 2;
      /* 垂直于这条边的两个方向 */
      const u = axis === 0 ? [0, t, 0] : [t, 0, 0];
      const v = axis === 2 ? [0, t, 0] : [0, 0, t];
      const c = (p, su, sv) => [p[0] + u[0] * su + v[0] * sv, p[1] + u[1] * su + v[1] * sv, p[2] + u[2] * su + v[2] * sv];
      quad(c(A, -1, -1), c(A, 1, -1), c(B, 1, -1), c(B, -1, -1));
      quad(c(A, 1, -1), c(A, 1, 1), c(B, 1, 1), c(B, 1, -1));
      quad(c(A, 1, 1), c(A, -1, 1), c(B, -1, 1), c(B, 1, 1));
      quad(c(A, -1, 1), c(A, -1, -1), c(B, -1, -1), c(B, -1, 1));
    }
    this._outline = new Float32Array(out);
    this._outlineKey = key;
    return this._outline;
  }

  /* 破坏裂纹（原版 RenderType.destroyStage）：把方块当成 6 个面，往外胀 0.002 贴同尺寸的裂纹贴图。
   * 级数取 floor(progress * 10)，封到 9 —— 原版 destroyStage 也是 0..9 十张。 */
  breakOverlayData() {
    const d = this.dig;
    if (!d || d.progress <= 0) { this._brk = null; this._brkKey = ''; return null; }
    const stage = Math.min(9, Math.floor(d.progress * 10));
    const key = d.block.join(',') + ':' + stage;
    if (this._brkKey === key && this._brk) return this._brk;
    const [bx, by, bz] = d.block;
    const e = 0.002;
    const x0 = bx - e, y0 = by - e, z0 = bz - e, x1 = bx + 1 + e, y1 = by + 1 + e, z1 = bz + 1 + e;
    const F = [
      /* 面：四个角按逆时针，uv 从 (0,0) 到 (1,1) */
      [[x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0]],
      [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]],
      [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]],
      [[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]],
      [[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]],
      [[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]],
    ];
    const UV = [[0, 0], [0, 1], [1, 1], [1, 0]];
    const out = [];
    for (const q of F) {
      for (const i of [0, 1, 2, 0, 2, 3]) {
        const p = q[i], uv = UV[i];
        out.push(p[0], p[1], p[2], uv[0], uv[1]);
      }
    }
    this._brk = { verts: new Float32Array(out), stage };
    this._brkKey = key;
    return this._brk;
  }

  /* 挖掘：startDestroyBlock 的起手判定 + continueDestroyBlock 的逐 tick 累加 */
  digStart(origin, dir, reach = 4.5) {
    const hit = this.pickFrom(origin, dir, reach);
    if (!hit || !this.world) return null;
    const name = this.world.blockNameAtWorld(...hit.block);
    if (!name) return null;
    const per = destroyProgressPerTick(name);
    if (per <= 0) return null;                     /* 硬度 -1：挖不动 */
    /* startDestroyBlock：一次就能挖穿的直接掉，不进 destroyDelay */
    if (per >= 1) { this.breakAt(hit.block); return { block: hit.block, broken: true, name }; }
    this.dig = { block: hit.block, face: hit.face, progress: 0, delay: DIG_DELAY, name };
    return this.dig;
  }

  digCancel() { this.dig = null; }

  /* 一个游戏 tick：先扣 destroyDelay，再累加进度 */
  digTick() {
    const d = this.dig;
    if (!d) return null;
    if (d.delay > 0) { d.delay--; return d; }
    const name = this.world?.blockNameAtWorld(...d.block);
    if (!name) { this.dig = null; return null; }    /* 目标已经没了 */
    d.progress = Math.min(1, d.progress + destroyProgressPerTick(name));
    if (d.progress >= 1) {
      const block = d.block;
      this.dig = null;
      this.breakAt(block);
      return { block, broken: true, name };
    }
    return d;
  }

  breakAt(block) {
    if (!this.world) return;
    const brokenName = this.world.blockNameAtWorld(...block);
    const brokenProps = this.world.propsAtWorld ? this.world.propsAtWorld(...block) : null;
    this.world.setBlock(block[0], block[1], block[2], 'minecraft:air');
    /* 双格方块一起消失（DoorBlock.playerWillDestroy / BedBlock）：拆一半另一半跟着碎 */
    if (brokenName && /_door$/.test(brokenName)) {
      const other = (brokenProps?.half === 'upper') ? [block[0], block[1] - 1, block[2]] : [block[0], block[1] + 1, block[2]];
      if (this.world.blockNameAtWorld(...other) === brokenName) {
        this.world.setBlock(other[0], other[1], other[2], 'minecraft:air');
        this.world.patchLight(...other);
      }
    }
    /* 床的同半：part=head 沿 facing 反向找脚，part=foot 沿 facing 找头 */
    if (brokenName && /_bed$/.test(brokenName)) {
      const f = brokenProps?.facing || 'north';
      const dir = brokenProps?.part === 'head' ? OPP[f] : f;
      const v = VEC[dir];
      const other = [block[0] + v[0], block[1] + v[1], block[2] + v[2]];
      if (this.world.blockNameAtWorld(...other) === brokenName) {
        this.world.setBlock(other[0], other[1], other[2], 'minecraft:air');
        this.world.patchLight(...other);
      }
    }
    /* 先补光再重烘，否则新露出来的面全按 0 亮度上色（挖出来是个黑洞） */
    this.world.patchLight(block[0], block[1], block[2]);
    refreshStairsAround(this.world, block);
    dropUnsupported(this.world, block);
    this.rebuildAround(block[0], block[1], block[2]);
  }

  /* 每帧重建的接地阴影，照 26.4 的 EntityRenderer.extractShadow 重写：
   *   pow   = (1 - distSq/256) * shadowStrength(1.0)
   *   depth = min(pow/0.5 - 1, radius)     —— 只往下找这么多格
   *   每个 (x,z) 列里，从 floor(y-depth) 到 floor(y) 逐格看脚下那格是不是满方块；
   *   亮度 = getMaxLocalRawBrightness(该格)（<=3 不投影），
   *   alpha = clamp((pow - (y - 实体y) * 0.5) * 0.5 * getBrightness(亮度), 0, 1)。
   * 所以影子跟着方块顶面走、随高度衰减、夜里/洞里自然消失——不是一块固定黑斑。 */
  shadowData(charPos, cam) {
    const out = [];
    this.writeShadow(out, charPos, cam, 0.5);
    (this.mobFrame || this.mobs).forEach((m) => { this.writeShadow(out, [m.x, m.y, m.z], cam, 0.5); });
    const data = new Float32Array(out.length * 6);
    for (let i = 0; i < out.length; i++) {
      data[i * 6] = out[i][0]; data[i * 6 + 1] = out[i][1]; data[i * 6 + 2] = out[i][2];
      data[i * 6 + 3] = out[i][3]; data[i * 6 + 4] = out[i][4]; data[i * 6 + 5] = out[i][5];
    }
    return data;
  }

  writeShadow(out, p, cam, R) {
    const [cx, cy, cz] = p;
    const dx = cx - cam[0], dy = cy - cam[1], dz = cz - cam[2];
    const pow = 1 - (dx * dx + dy * dy + dz * dz) / 256;
    if (pow <= 0) return;
    /* 原版：pow/0.5 - 1 是「影子往下能伸多远」，最远 radius */
    const depth = Math.min(pow / 0.5 - 1, R);
    const x0 = Math.floor(cx - R), x1 = Math.floor(cx + R);
    const z0 = Math.floor(cz - R), z1 = Math.floor(cz + R);
    const y0 = Math.floor(cy - depth), y1 = Math.floor(cy);
    const world = this.world;
    for (let z = z0; z <= z1; z++) {
      for (let x = x0; x <= x1; x++) {
        for (let y = y0; y <= y1; y++) {
          if (world && !world.occludesAt(x, y - 1, z)) continue;   /* 脚下不是满方块就没有投影面 */
          const light = world ? world.lightAt(x, y, z) : 15;
          if (light <= 3) continue;
          const bright = lightBrightness(light);
          const alpha = Math.max(0, Math.min(1, (pow - (y - cy) * 0.5) * 0.5 * bright));
          if (alpha < 0.004) continue;
          /* 影子贴在这格方块的顶面（y 平面），四角各自算 uv，纹理仍以实体为中心 */
          const q = [[x, z], [x, z + 1], [x + 1, z + 1], [x, z], [x + 1, z + 1], [x + 1, z]];
          for (const [vx, vz] of q) out.push([vx, y, vz, (vx - cx) / R, (vz - cz) / R, alpha]);
        }
      }
    }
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


