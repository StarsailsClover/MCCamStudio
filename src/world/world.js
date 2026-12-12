/* 世界模型：region 包 → 区块表 + 方块名查询 + 地表高度 */
//    GitHub@StarsailsClover
import { loadRegion, paletteOf, biomeOfSection } from './region.js';
import { OPAQUE_SKIP, TRANSPARENT, occludes } from '../assets/blocks.js';
import { lightAtWorld, lightBothAtWorld } from './light.js';
import { loadEntities } from './entities.js';
import { blockEntitiesOf } from './blockents.js';

const AIR = new Set(['minecraft:air', 'minecraft:cave_air', 'minecraft:void_air']);

/* 单个区块 → 场景里的 chunk 对象。loadWorld 与流式加载共用这一份，
 * 免得两条路径对 section / 光照 / 群系 / 方块实体的处理慢慢分叉。 */
export function makeChunk(ch) {
  const secs = new Map();
  /* 存档里的光照：SkyLight / BlockLight 是每 section 2048 字节、4 bit 一格。
   * 空 section 也要留着——它可能是「全黑的天光」，丢了就补不回来。 */
  const light = { sky: new Map(), blk: new Map() };
  const allSecYs = [];
  for (const s of ch.sections || []) {
    allSecYs.push(s.Y);
    if (s.SkyLight) light.sky.set(s.Y, s.SkyLight);
    if (s.BlockLight) light.blk.set(s.Y, s.BlockLight);
    const p = paletteOf(s);
    if (!p || !p.nonAir) continue;
    secs.set(s.Y, p);
  }
  /* 群系跟着 section 走：空 section（全空气）也可能存着群系，别丢 */
  const bios = new Map();
  for (const s of ch.sections || []) {
    const b = biomeOfSection(s);
    if (b) bios.set(s.Y, b);
  }
  if (!secs.size) return null;
  /* 方块实体跟着区块走：牌子文字、熔炉燃烧态都在这里，别等到渲染时再去翻 NBT */
  return { cx: ch.xPos, cz: ch.zPos, secs, bios, light, allSecYs, isLightOn: !!ch.isLightOn, bes: blockEntitiesOf(ch) };
}

export async function loadWorld({ base = 'world', regions, radius = 4, onChunk }) {
  const chunks = new Map();
  for (const reg of regions) {
    /* 稀疏存档：没有的 region 文件就跳过，不是致命错误（实体那侧同理） */
    const list = (await loadRegion(`${base}/region/${reg}.mca`).catch(() => [])) || [];
    for (const ch of list) {
      const cx = ch.xPos, cz = ch.zPos;
      if (Math.abs(cx) > radius || Math.abs(cz) > radius) continue;
      const c = makeChunk(ch);
      if (c) { chunks.set(`${cx},${cz}`, c); onChunk && onChunk(c); }
    }
  }
  /* 实体是单独一份 region（entities/r.x.z.mca）。存档里没有这个目录时就是空数组，
   * 不是错误——演示存档的 65 个区块本来就没有实体。 */
  const entities = await loadEntities(base, regions);
  const w = new WorldModel(chunks);
  w.entities = entities;
  /* 扁平一份，渲染层按需索引；没有方块实体的存档就是空数组 */
  w.blockEntities = [...chunks.values()].flatMap((c) => c.bes || []);
  return w;
}

export class WorldModel {
  constructor(chunks) {
    this.chunks = chunks;
    this.palette = null;          // 由 scene 注入
  }

  /* 区块内的 section 表已经取到，这里是热路径 */
  blockNameAt(p, lx, wy, lz) {
    const idx = p.ids ? p.ids[((wy & 15) * 16 + lz) * 16 + lx] : 0;
    const nm = p.pal[idx];
    return nm && !AIR.has(nm) ? nm : null;
  }

  /* 方块所在群系。26.4 是逐方块的（section 内 16³），不用再按 quart 取整。
   * 结构写入/chunk 缺 section 时退回同柱最近的 section，避免整片变平原。 */
  biomeAtWorld(wx, wy, wz) {
    const c = this.chunks.get(`${Math.floor(wx / 16)},${Math.floor(wz / 16)}`);
    if (!c) return 'minecraft:plains';
    const cy = wy >> 4;
    let b = c.bios && c.bios.get(cy);
    if (!b && c.bios && c.bios.size) {
      let best = null, bestD = 1e9;
      for (const [Y, v] of c.bios) { const d = Math.abs(Y - cy); if (d < bestD) { bestD = d; best = v; } }
      b = best;
    }
    if (!b) return 'minecraft:plains';
    const i = (((wy & 15) * 16) + (((wz % 16) + 16) % 16)) * 16 + (((wx % 16) + 16) % 16);
    return b.ids ? (b.pal[b.ids[i]] || 'minecraft:plains') : b.pal[b.single];
  }

  /* 热路径：网格化时每个面要问好几次，别再每次都拼 `${cx},${cz}` 的字符串。
   * 先按位算区块坐标（>>4 对负数也是 floor），再缓存上一个命中的区块——
   * 网格化是按 x/z 顺序扫的，命中率接近 100%。（实测 65 区块的烘焙从 6.4s 降到下面脚本里的数） */
  blockNameAtWorld(wx, wy, wz) {
    const cx = wx >> 4, cz = wz >> 4;
    let c = this._lc;
    if (!c || this._lcx !== cx || this._lcz !== cz) {
      c = this.chunks.get(cx + ',' + cz);
      this._lc = c; this._lcx = cx; this._lcz = cz;
    }
    if (!c) return null;
    const p = c.secs.get(wy >> 4);
    if (!p) return null;
    return this.blockNameAt(p, wx & 15, wy, wz & 15);
  }

  /* 改一格方块：只动 id 表和调色板，不动网格——重烘由 scene 负责。
   * section 原本是「单方块无 ids」时补一张 4096 的 id 表，其余格仍然指向 0。 */
  setBlock(wx, wy, wz, name, props = null) {
    const c = this.chunks.get((wx >> 4) + ',' + (wz >> 4));
    if (!c) return false;
    const p = c.secs.get(wy >> 4);
    if (!p) return false;
    /* 同一个 name 可以有多个状态（楼梯 facing / 台阶 type / 原木 axis），
     * 调色板按 (name, props) 去重——原版的 BlockState 也是这么进调色板的。 */
    const key = props ? JSON.stringify(props) : null;
    let idx = -1;
    for (let i = 0; i < p.pal.length; i++) {
      if (p.pal[i] !== name) continue;
      const pi = p.props && p.props[i] ? JSON.stringify(p.props[i]) : null;
      if (pi === key) { idx = i; break; }
    }
    if (idx < 0) {
      idx = p.pal.length;
      p.pal.push(name);
      if (!p.props) p.props = new Array(idx).fill(null);
      p.props.push(props || null);
    }
    if (!p.ids) p.ids = new Uint16Array(4096);
    p.ids[((wy & 15) * 16 + (wz & 15)) * 16 + (wx & 15)] = idx;
    this._lc = null;               // 热路径缓存可能指向同一个 chunk，清掉保险
    return true;
  }

  /* 挖掉一格之后补光：存档里的天光/方块光是烘好的，实体方块那格存的是 0，
   * 挖空后它就成了「黑洞」——底面和四壁全黑。这里按邻居把这一格的光补回来：
   * 天光取上方那格（原版天光是自上而下传的），方块光取六邻居最大值。
   * 不做完整 BFS 扩散，露出地表的坑够用了。 */
  patchLight(x, y, z) {
    const L = this.light;
    if (!L || !L.at) return;
    if (x < L.x0 || x >= L.x1 || z < L.z0 || z >= L.z1 || y < L.y0 || y >= L.y1) return;
    const i = L.at(x, y, z);
    let sky = 0, blk = 0;
    for (const [dx, dy, dz] of [[0, 1, 0], [0, -1, 0], [1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1]]) {
      const nx = x + dx, ny = y + dy, nz = z + dz;
      if (nx < L.x0 || nx >= L.x1 || nz < L.z0 || nz >= L.z1 || ny < L.y0 || ny >= L.y1) { sky = 15; continue; }
      const j = L.at(nx, ny, nz);
      if (L.sky[j] > sky) sky = L.sky[j];
      if (L.blk[j] > blk) blk = L.blk[j];
    }
    L.sky[i] = sky; L.blk[i] = blk;
  }

  /* 遍历已载入区块的非空气方块：方块实体动画（附魔台、钟…）在载入后扫一次，
   * 之后每帧只算这几个位置，不再全图搜。 */
  forEachBlock(fn) {
    for (const c of this.chunks.values()) {
      const bx = c.cx * 16, bz = c.cz * 16;
      for (const [Y, p] of c.secs) {
        for (let ly = 0; ly < 16; ly++) {
          const wy = Y * 16 + ly;
          for (let lz = 0; lz < 16; lz++) {
            for (let lx = 0; lx < 16; lx++) {
              const nm = this.blockNameAt(p, lx, wy, lz);
              if (!nm) continue;
              const idx = p.ids ? p.ids[(ly * 16 + lz) * 16 + lx] : 0;
              fn(nm, bx + lx, wy, bz + lz, (p.props && p.props[idx]) || null);
            }
          }
        }
      }
    }
  }

  findBlocks(names) {
    const want = names instanceof Set ? names : new Set(names);
    const out = [];
    this.forEachBlock((nm, x, y, z, pr) => { if (want.has(nm)) out.push({ name: nm, x, y, z, props: pr }); });
    return out;
  }

  /* 把一个结构写进世界（palette/blocks 来自 parseStructure）。
   * 只写非空气格；section 不存在就建，palette 逐格复用同名同属性条目。
   * 返回被改动的区块键，调用方据此重算网格。
   */
  stamp({ palette, blocks, size }, ox, oy, oz, yawK = 0) {
    const [sx, sy, sz] = size;
    /* 结构旋转：k 次 90°（绕 y，顺时针看俯视图）。旋转后包围盒的长宽互换 */
    const k = ((yawK % 4) + 4) % 4;
    /* 连续转四次是恒等，所以每次都要用「当前」的长宽，不能一直拿原始 sz 算 */
    const rx = (x, z) => {
      let X = x, Z = z, W = sx, D = sz;
      for (let i = 0; i < k; i++) { const nX = D - 1 - Z, nZ = X; X = nX; Z = nZ; const t = W; W = D; D = t; }
      return [X, Z, W, D];
    };
    const [, , ex, ez] = rx(0, 0);
    /* 方块状态也要跟着转：楼梯朝北，整体转 90° 之后它朝东 */
    const CW = ['north', 'east', 'south', 'west'];
    const rotProps = (pr) => {
      if (!pr || !pr.facing || !k) return pr || null;
      const i = CW.indexOf(pr.facing);
      if (i < 0) return pr;
      return { ...pr, facing: CW[(i + k) % 4] };
    };
    const propCache = palette.map((e) => rotProps(e.props));
    const touched = new Set();
    for (let y = 0; y < sy; y++) {
      for (let z = 0; z < sz; z++) {
        for (let x = 0; x < sx; x++) {
          const v = blocks[(y * sz + z) * sx + x];
          if (!v) continue;
          const e = palette[v - 1];
          if (!e) continue;
          const pr = propCache[v - 1];
          const [lx, lz] = rx(x, z);
          const wx = ox + lx, wy = oy + y, wz = oz + lz;
          const cx = Math.floor(wx / 16), cz = Math.floor(wz / 16), cy = wy >> 4;
          const key = `${cx},${cz}`;
          let c = this.chunks.get(key);
          if (!c) { c = { cx, cz, secs: new Map() }; this.chunks.set(key, c); }
          let sec = c.secs.get(cy);
          if (!sec) { sec = { Y: cy, pal: ['minecraft:air'], props: [null], ids: new Uint16Array(4096) }; c.secs.set(cy, sec); }
          let idx = -1;
          for (let i = 0; i < sec.pal.length; i++) {
            if (sec.pal[i] === e.name && JSON.stringify(sec.props[i] || null) === JSON.stringify(pr)) { idx = i; break; }
          }
          if (idx < 0) { idx = sec.pal.length; sec.pal.push(e.name); sec.props.push(pr); }
          sec.ids[(((wy & 15) * 16) + (((wz % 16) + 16) % 16)) * 16 + (((wx % 16) + 16) % 16)] = idx;
          touched.add(key);
        }
      }
    }
    /* bounds 是从 chunks 现算的 getter，新开的区块会自动算进去，不用手动撑 */
    return { touched: [...touched], size: [ex, sy, ez], k };
  }

  /* 该格的 palette 属性（楼梯朝向、门上下半）；没有就是 null */
  propsAtWorld(wx, wy, wz) {
    const c = this.chunks.get(`${Math.floor(wx / 16)},${Math.floor(wz / 16)}`);
    if (!c) return null;
    const p = c.secs.get(wy >> 4);
    if (!p || !p.props) return null;
    const idx = p.ids ? p.ids[((wy & 15) * 16 + (((wz % 16) + 16) % 16)) * 16 + (((wx % 16) + 16) % 16)] : 0;
    return p.props[idx] || null;
  }

  /* Heightmap.Types.MOTION_BLOCKING：能挡雨的最高面 +1（它包含水和树叶，所以雨不会穿过树冠）。
   * 判据是「非空气且不是交叉贴图植物」——原版是 blocksMotion()，我们没有碰撞表，
   * 但交叉植物（花草/树苗/火把之外的贴片）在存档里是唯一会漏的一类，见 docs/AUDIT-WORLD 的说明。 */
  motionBlockingHeight(wx, wz) {
    if (!this._mb) this._mb = new Map();
    const key = wx + ',' + wz;
    const hit = this._mb.get(key);
    if (hit !== undefined) return hit;
    const v = this._motionBlockingHeight(wx, wz);
    this._mb.set(key, v);
    return v;
  }

  _motionBlockingHeight(wx, wz) {
    const c = this.chunks.get(`${Math.floor(wx / 16)},${Math.floor(wz / 16)}`);
    if (!c) return null;
    const ys = [...c.secs.keys()].sort((a, b) => b - a);
    const lx = ((wx % 16) + 16) % 16, lz = ((wz % 16) + 16) % 16;
    for (const Y of ys) {
      const p = c.secs.get(Y);
      for (let ly = 15; ly >= 0; ly--) {
        const wy = Y * 16 + ly;
        const nm = this.blockNameAt(p, lx, wy, lz);
        if (!nm) continue;
        const mi = this.palette ? this.palette.of(nm) : -1;
        if (mi >= 0 && this.palette.mats[mi].cross) continue;   // 花草不挡雨
        return wy + 1;
      }
    }
    return null;
  }

  /* 该格亮度 0..15（天光与方块光取大者）；没烘焙过就按露天处理 */
  lightAt(x, y, z) { return lightAtWorld(this, x, y, z); }
  lightPacked(x, y, z) { return lightBothAtWorld(this, x, y, z); }

  /* 实心整块（挡光挡面）；花草/栅栏/楼梯都不算 */
  occludes(nm) { return nm ? occludes(this.palette, nm) : false; }

  /* 遮挡要看得见状态：双半砖是整块，单半砖不是。
   * 烘焙时 occ 按基础模型算（半砖=false），所以这里只补「状态把它变回整块」的情形。
   */
  occludesAt(wx, wy, wz) {
    const nm = this.blockNameAtWorld(wx, wy, wz);
    if (!nm) return false;
    if (/slab$/.test(nm)) {
      const pr = this.propsAtWorld(wx, wy, wz);
      if (pr && pr.type === 'double') return true;
    }
    /* 开着的门/活板门不再挡路（DoorBlock/TrapDoorBlock 的碰撞形状随 OPEN 变；
     * 这里只分「挡/不挡」两档，薄板的精确形状还没进碰撞盒） */
    if (/_door$|_trapdoor$|_fence_gate$/.test(nm)) {
      const pr = this.propsAtWorld(wx, wy, wz);
      const open = pr && (pr.open === true || pr.open === 'true');
      return !open;   /* 关着 → 挡（按整格近似）；开着 → 让路 */
    }
    return this.occludes(nm);
  }

  solid(nm) { return this.occludes(nm) ? 1 : 0; }

  /* Block.getFriction：默认 0.6，冰 0.98，蓝冰 0.989，粘液块 0.8。
   * motion.js 的 travelInAir 贴地时按脚下方块的摩擦算加速度。 */
  friction(wx, wy, wz) {
    const nm = this.blockNameAtWorld(wx, wy, wz);
    if (!nm) return 0.6;
    switch (nm) {
      case 'minecraft:ice':
      case 'minecraft:packed_ice':
      case 'minecraft:frosted_ice':
        return 0.98;
      case 'minecraft:blue_ice':
        return 0.989;
      case 'minecraft:slime_block':
        return 0.8;
      default:
        return 0.6;
    }
  }

  /* BlockTags.CLIMBABLE（data/minecraft/tags/block/climbable.json）：梯子、藤、脚手架、缠怨藤、垂泪藤、洞穴藤。
   * 原版还有「活板门当梯子」的判定（trapdoorUsableAsLadder），要查梯子是否贴在活板门背面，先不做。 */
  climbable(wx, wy, wz) {
    const nm = this.blockNameAtWorld(wx, wy, wz);
    if (!nm) return null;
    switch (nm) {
      case 'minecraft:ladder': return 'ladder';
      case 'minecraft:vine':
      case 'minecraft:weeping_vines':
      case 'minecraft:weeping_vines_plant':
      case 'minecraft:twisting_vines':
      case 'minecraft:twisting_vines_plant':
      case 'minecraft:cave_vines':
      case 'minecraft:cave_vines_plant':
        return 'vine';
      case 'minecraft:scaffolding': return 'scaffolding';
      default: {
        /* LivingEntity.trapdoorUsableAsLadder：打开、且正下方是「同朝向」的梯子 → 当梯子 */
        if (/_trapdoor$/.test(nm)) {
          const pr = this.propsAtWorld(wx, wy, wz);
          const open = pr && (pr.open === true || pr.open === 'true');
          if (!open) return null;
          const below = this.blockNameAtWorld(wx, wy - 1, wz);
          if (below !== 'minecraft:ladder') return null;
          const lp = this.propsAtWorld(wx, wy - 1, wz);
          return (lp?.facing || 'north') === (pr.facing || 'north') ? 'ladder' : null;
        }
        return null;
      }
    }
  }

  /* 流体：BlockState.getFluidState 的最小版。
   * 名字只认原版的四个 id；高度按 FlowingFluid.getOwnHeight = LEVEL/9（水源 8/9=0.8889），
   * 有 level 属性时用存档里的流动等级，没属性当水源。 */
  fluidAt(wx, wy, wz) {
    const nm = this.blockNameAtWorld(wx, wy, wz);
    if (!nm) return null;
    const water = nm === 'minecraft:water' || nm === 'minecraft:flowing_water';
    const lava = nm === 'minecraft:lava' || nm === 'minecraft:flowing_lava';
    if (!water && !lava) return null;
    const pr = this.propsAtWorld(wx, wy, wz);
    const lv = pr && typeof pr.level === 'number' ? pr.level : 8;
    const height = Math.max(1, Math.min(9, lv)) / 9;
    return { type: water ? 'water' : 'lava', height: height || 8 / 9 };
  }

  /* 某一列最高的实体方块（脚下地面），找不到返回 null（带缓存，热路径） */
  topSolid(wx, wz) {
    const key = wx + ',' + wz;
    if (!this._top) this._top = new Map();
    if (this._top.has(key)) return this._top.get(key);
    const v = this._topSolid(wx, wz);
    this._top.set(key, v);
    return v;
  }

  _topSolid(wx, wz) {
    const c = this.chunks.get(`${Math.floor(wx / 16)},${Math.floor(wz / 16)}`);
    if (!c) return null;
    const ys = [...c.secs.keys()].sort((a, b) => b - a);
    for (const Y of ys) {
      const p = c.secs.get(Y);
      for (let ly = 15; ly >= 0; ly--) {
        for (let lz = 0; lz < 16; lz++) {
          for (let lx = 0; lx < 16; lx++) {
            const wy = Y * 16 + ly;
            const nm = this.blockNameAt(p, lx, wy, lz);
            if (!nm || OPAQUE_SKIP.has(nm)) continue;
            if (TRANSPARENT.test(nm)) continue;
            const mi = this.palette ? this.palette.of(nm) : -1;
            if (mi >= 0 && this.palette.mats[mi].cross) continue;   // 花草/树苗不能站
            if (c.cx * 16 + lx === wx && c.cz * 16 + lz === wz) return wy;
          }
        }
      }
    }
    return null;
  }

  /* 找一个能站人的好地方：草/沙/土顶面、上方留空、四邻同高，优先靠近中心 */
  findSpawn({ near = [0, 0], range = 56 } = {}) {
    let best = null;
    const good = /grass_block|dirt|sand|podzol|snow_block|mycelium/;
    for (let x = near[0] - range; x <= near[0] + range; x++) {
      for (let z = near[1] - range; z <= near[1] + range; z++) {
        const y = this.topSolid(x, z);
        if (y == null) continue;
        const nm = this.blockNameAtWorld(x, y, z);
        if (!nm || !good.test(nm)) continue;
        /* 头顶要空，否则角色会卡在树/悬崖下面 */
        let clear = true;
        for (let h = 1; h <= 3; h++) if (this.blockNameAtWorld(x, y + h, z)) { clear = false; break; }
        if (!clear) continue;
        let flat = true;
        for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const ny = this.topSolid(x + dx, z + dz);
          if (ny == null || Math.abs(ny - y) > 1) { flat = false; break; }
        }
        if (!flat) continue;
        /* 周围要开阔：环形采样看有多少同高度草地，避免把人放到台地边缘对着悬崖 */
        let open = 0;
        for (const r of [3, 6, 9]) {
          for (let a = 0; a < 8; a++) {
            const ang = (a / 8) * Math.PI * 2;
            const sx = x + Math.round(Math.cos(ang) * r), sz = z + Math.round(Math.sin(ang) * r);
            const sy = this.topSolid(sx, sz);
            if (sy == null || Math.abs(sy - y) > 2) continue;
            const sn = this.blockNameAtWorld(sx, sy, sz) || '';
            if (/grass_block/.test(sn)) open++;
          }
        }
        const d = Math.hypot(x - near[0], z - near[1]);
        /* 草方块优先，其次才是土/沙；开阔度加分，同分取靠中心的 */
        const score = (/grass_block/.test(nm) ? 60 : 0) + open * 2.2 - d * 0.5;
        if (!best || score > best.score) best = { x, z, y, d, block: nm, score };
      }
    }
    return best;
  }

  get bounds() {
    let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9;
    for (const c of this.chunks.values()) {
      x0 = Math.min(x0, c.cx * 16); z0 = Math.min(z0, c.cz * 16);
      x1 = Math.max(x1, c.cx * 16 + 16); z1 = Math.max(z1, c.cz * 16 + 16);
    }
    return [x0, z0, x1, z1];
  }
}

/* 流式加载的来源：区段文件按需 fetch 一次，之后按区块坐标取。
 * 存档里没有的区段文件返回空数组（稀疏存档不是错误，和 loadWorld 一致）。 */
export class RegionSource {
  constructor(base = 'world') {
    this.base = base;
    this.cache = new Map();
  }

  key(cx, cz) { return `${cx >> 5},${cz >> 5}`; }

  region(cx, cz) {
    const k = this.key(cx, cz);
    if (!this.cache.has(k)) {
      const name = `r.${cx >> 5}.${cz >> 5}`;
      this.cache.set(k, loadRegion(`${this.base}/region/${name}.mca`).catch(() => []));
    }
    return this.cache.get(k);
  }

  async chunk(cx, cz) {
    const list = await this.region(cx, cz);
    return (list || []).find((c) => c.xPos === cx && c.zPos === cz) || null;
  }
}
