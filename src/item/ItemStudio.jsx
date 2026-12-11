/* ItemStudio · 以 Texel Cube 为单位编辑道具 / 方块
 * 左：道具目录（1,686 条）；中：3D 视口；右：工具、层片、导出
 */
//    GitHub@StarsailsClover
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { loadCatalog, EDITABLE, KIND_LABEL } from './catalog.js';
import { FACE, Grid, b64encode } from './grid.js';
import { voxelizeItem, voxelizeBlock, quadsFromFaces } from './voxelize.js';
import { spinFaces } from '../assets/blocks.js';
import { buildMesh } from './mesh.js';
import { ItemRenderer } from './render.js';
import { pick } from './pick.js';
import { buildPack, safeName } from './pack.js';
import { tintOf } from '../assets/blocks.js';
import { TRIM_MAT, TRIM_PATTERNS, trimHex } from '../shared/trim.js';
import { skullFor, SKULL_IDS } from './skulls.js';

const ROW = 30;

const hex2rgb = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16), 255];
const rgb2hex = (c) => '#' + c.slice(0, 3).map((v) => v.toString(16).padStart(2, '0')).join('');

/* 纸片资产的全分辨率通路：渲染器和取图已经就位，但图集裁剪的 uv 还没对准，先关掉 */
const CARD_QUADS = true;

/* 全分辨率图案是白色蒙版，需要按 NBT 染料色乘一次 RGB；alpha 保留 */
function tintTexture(tex, hex) {
  const out = new Uint8ClampedArray(tex.data);
  const r = (hex >> 16) & 255, g = (hex >> 8) & 255, b = hex & 255;
  for (let i = 0; i < out.length; i += 4) {
    out[i] = (out[i] * r) / 255;
    out[i + 1] = (out[i + 1] * g) / 255;
    out[i + 2] = (out[i + 2] * b) / 255;
  }
  return { W: tex.W, H: tex.H, data: out };
}

/* 告示牌文字：照 26.4 的 textTransformation 还原
 *   translate(0.5,0.5,0.5) → TEXT_OFFSET(0, 1/3, 7/150) → scale(1/96, -1/96, 1/96)
 * 也就是文字平面 15×6.67 texel（90×40 字体像素），中心 x=8 / y=13.33 / z=8.747，
 * 每行居中、行高 10 字体像素。位图字 8px、Unifont 16px，画在同一张 90×40 画布上。 */
/* 盔甲纹饰：材料色来自 26.4 的 trim_material 定义，物品图标用对应部位的通用灰阶蒙版 */
const TRIM_ARMOR = /_(helmet|chestplate|leggings|boots)$/;
/* 绕方块中心 (8,8) 把角点转任意角度，悬挂牌的 22.5° 档用得上 */
function spinDeg(faces, deg) {
  const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  const rot = ([x, y, z]) => {
    const X = x - 8, Z = z - 8;
    return [X * c - Z * s + 8, y, X * s + Z * c + 8];
  };
  return faces.map((f) => ({ ...f, corners: f.corners.map(rot) }));
}

function signTextPixels(text, hex, glow, W = 90, LH = 10) {
  /* 画布比文字区高 16：Unifont 上伸较高，不留白第一行会被切。
   * 26.4 的中日韩走 TTF（默认 size 11），和位图拉丁的 8px 视觉高度对齐，
   * 不再是旧版 16px 的 Unifont 位图。 */
  const H = LH * 4 + 16, PAD = 8;
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const x = cv.getContext('2d');
  x.clearRect(0, 0, W, H);
  x.textBaseline = 'alphabetic';
  x.imageSmoothingEnabled = false;
  const col = '#' + hex.toString(16).padStart(6, '0');
  const fontOf = (ch) => (ch.codePointAt(0) > 0x2E80 ? '11px "MC Unifont", monospace' : '16px "MC Bitmap", monospace');
  const advOf = (ch) => {
    if (ch === ' ') return 4;
    x.font = fontOf(ch);
    return Math.round(x.measureText(ch).width);
  };
  text.split('\n').slice(0, 4).forEach((ln, i) => {
    const chars = [...ln];
    const total = chars.reduce((n, ch) => n + advOf(ch), 0);
    let cx = Math.round((W - total) / 2);
    const base = PAD + 7 + i * LH;
    for (const ch of chars) {
      x.font = fontOf(ch);
      x.fillStyle = col;
      if (glow) { x.shadowColor = col; x.shadowBlur = 2; }
      x.fillText(ch, cx, base);
      cx += advOf(ch);
    }
  });
  return { W, H, data: x.getImageData(0, 0, W, H).data };
}

/* 16 种染料色：旗帜图案在原版里是白色蒙版 × 染料色 */
const BANNER_DYE = {
  white: 0xf9fffe, orange: 0xf07613, magenta: 0xbd44b3, light_blue: 0x3aafd9,
  yellow: 0xf8c627, lime: 0x70b919, pink: 0xed8dac, gray: 0x3e4447,
  light_gray: 0x8e8e86, cyan: 0x158991, purple: 0x792aac, blue: 0x35399d,
  brown: 0x724728, green: 0x546d1b, red: 0xa12722, black: 0x141519,
};

/* CubeStudio 的目录必须覆盖 blocks 表里的全部 1303 个方块：
 * 墙挂告示牌、十字花、没有对应物品形态的方块都只在 blocks 里。
 * 有物品记录的沿用物品名/分类，其余补一条 block 记录。 */
function cubeRows(catalog) {
  const rows = new Map(Object.entries(catalog.items));
  for (const [id, def] of Object.entries(catalog.blocks || {})) {
    if (!rows.has(id)) rows.set(id, { k: 'block', b: id, t: [], n: id.split(':').pop(), def });
  }
  return [...rows.entries()];
}

export default function ItemStudio({ mode = 'item' } = {}) {
  const isCube = mode === 'cube';
  const canvasRef = useRef(null);
  const rendererRef = useRef(null);
  const gridRef = useRef(null);
  const camRef = useRef({ yaw: 0.6, pitch: 0.35, dist: 46, ortho: false, flat: false });
  const dragRef = useRef(null);
  const undoRef = useRef([]);
  const redoRef = useRef([]);
  const [catalog, setCatalog] = useState(null);
  const [itemId, setItemId] = useState(null);
  const [tool, setTool] = useState('orbit');
  const [color, setColor] = useState('#8a8f98');
  const [layer, setLayer] = useState(0);
  const [hover, setHover] = useState(null);
  const [stats, setStats] = useState(null);
  const [status, setStatus] = useState('载入目录…');
  const [q, setQ] = useState('');
  const [kind, setKind] = useState(mode === 'cube' ? 'block' : 'editable');
  const [top, setTop] = useState(0);
  const [ao, setAo] = useState(false);
  const [glint, setGlint] = useState(false);
  const glintRef = useRef(false);
  const [trimMat, setTrimMat] = useState('');
  const trimMatRef = useRef('');
  const [trimPat, setTrimPat] = useState('coast');
  const trimPatRef = useRef('coast');
  const [name, setName] = useState('new_item');
  /* 方块状态：楼梯/门/台阶同一 id 有很多变体，CubeStudio 要能挑 */
  const [variant, setVariant] = useState('');
  const [facing, setFacing] = useState(0);
  const [skullWall, setSkullWall] = useState(false);
  const [skullRot, setSkullRot] = useState(0);
  const [skullFace, setSkullFace] = useState('north');
  /* 陶片花纹：侧图 + 图案叠出来的虚拟贴图，编号 '' 表示素坯 */
  const [pattern, setPattern] = useState('');
  const patternRef = useRef('');
  const [bannerPattern, setBannerPattern] = useState('');
  const bannerPatternRef = useRef('');
  const [bannerTint, setBannerTint] = useState('white');
  const bannerTintRef = useRef('white');
  const [signText, setSignText] = useState('');
  const signTextRef = useRef('');
  const [signColor, setSignColor] = useState('black');
  const signColorRef = useRef('black');
  const [signGlow, setSignGlow] = useState(false);
  const [signBackText, setSignBackText] = useState('');
  const [signBackColor, setSignBackColor] = useState('black');
  const [signBackGlow, setSignBackGlow] = useState(false);
  const signGlowRef = useRef(false);
  const signBackTextRef = useRef('');
  const signBackColorRef = useRef('black');
  const signBackGlowRef = useRef(false);
  const variantRef = useRef('');
  const facingRef = useRef(0);
  const skullWallRef = useRef(false);
  const skullRotRef = useRef(0);
  const skullFaceRef = useRef('north');
  const skullIdRef = useRef('');
  const [ver, setVer] = useState(0);          // 网格变了就 +1，触发 React 重绘 2D 层片
  const iconRef = useRef(null);
  const nameRef = useRef('new_item');
  const colorRef = useRef('#8a8f98');
  const itemIdRef = useRef(null);
  const drawRef = useRef(null);
  const quadsRef = useRef(null);   // 纸片资产：全分辨率面表

  const saveTimer = useRef(null);
  /* 物品和方块各存各的草稿：同一外壳里来回切模式，不能把石头的草稿带进物品 */
  const DRAFT = isCube ? 'mccs.cube.draft' : 'mccs.item.draft';
  const LIB = 'mccs.item.library.v1';
  const [library, setLibrary] = useState([]);
  const libRef = useRef([]);

  /* ── 目录 ── */
  useEffect(() => {
    loadCatalog('./').then((c) => {
      setCatalog(c);
      setStatus(`目录就绪 · ${Object.keys(c.items).length} 条 · MC ${c.version}`);
      window.__catalog = c;
    }).catch((e) => setStatus('目录载入失败：' + e.message));
  }, []);

  const list = useMemo(() => {
    if (!catalog) return [];
    const ql = q.trim().toLowerCase();
    const rows = isCube ? cubeRows(catalog) : Object.entries(catalog.items);
    return rows
      .filter(([id, r]) => {
        /* CubeStudio 看 blocks 表，不看物品类别：十字花、墙挂牌、床尾这些没有
         * 物品形态或 k=composite/special 的方块也要能搜到。 */
        if (isCube && !catalog.blocks[id]) return false;
        if (!isCube && kind === 'editable' && !EDITABLE.has(r.k)) return false;
        /* 陶罐/箱子这类是 special，但有 blocks 面，仍算方块；否则花纹 UI 搜不到入口 */
        if (!isCube && kind === 'block' && r.k !== 'block' && !catalog.blocks[id]?.faces) return false;
        if (!isCube && kind === 'flat' && r.k !== 'generated' && r.k !== 'handheld') return false;
        if (!isCube && kind === 'other' && EDITABLE.has(r.k)) return false;
        if (ql && !id.toLowerCase().includes(ql)) return false;
        return true;
      })
      .sort((a, b) => a[0].localeCompare(b[0]));
  }, [catalog, q, kind, isCube]);

  /* ── 渲染器 ── */
  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return undefined;
    try {
      rendererRef.current = new ItemRenderer(c);
      window.__renderer = rendererRef.current;
    } catch (e) {
      setStatus('渲染器初始化失败：' + e.message);
    }
    /* canvas 的 CSS 尺寸由布局决定，绘图缓冲要跟着改写，否则会被拉伸 */
    const fit = () => {
      const r = c.getBoundingClientRect();
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = Math.max(2, Math.round(r.width * dpr)), h = Math.max(2, Math.round(r.height * dpr));
      if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
      drawRef.current?.();
    };
    const ro = new ResizeObserver(fit);
    ro.observe(c);
    fit();
    return () => { ro.disconnect(); rendererRef.current = null; };
  }, []);

  useEffect(() => {
    try {
      const arr = JSON.parse(localStorage.getItem(LIB) || '[]');
      if (Array.isArray(arr)) { libRef.current = arr; setLibrary(arr); }
    } catch { /* 坏了就当空库 */ }
  }, []);

  const persistLib = (arr) => {
    libRef.current = arr;
    setLibrary(arr);
    try { localStorage.setItem(LIB, JSON.stringify(arr)); }
    catch (e) { setStatus('作品库存不下（localStorage 满）：' + e.message); }
  };

  /* 草稿：网格一变就防抖存本地，刷新回来还在 */
  useEffect(() => {
    if (!ver || !gridRef.current) return;
    clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => {
      const g = gridRef.current;
      if (!g) return;
      try {
        localStorage.setItem(DRAFT, JSON.stringify({
          id: itemIdRef.current, name: nameRef.current, layer, doc: g.toJSON(),
        }));
      } catch (e) {
        setStatus('草稿太大，存不进 localStorage：' + e.message);
      }
    }, 600);
  }, [ver, layer]);

  const draw = useCallback(() => {
    const r = rendererRef.current;
    const q = quadsRef.current;
    if (r && q) {
      const cam = camRef.current;
      r.setLines(new Float32Array(0));
      r.draw({ ...cam, flat: cam.flat || cam.ortho, target: q.center, span: q.span, dist: Math.max(cam.dist || 0, q.span * 1.9), bg: [0.078, 0.086, 0.102, 1], glint: glintRef.current ? 1 : 0, time: performance.now() / 1000 });
      return;
    }
    const g = gridRef.current;
    if (!r || !g) return;
    const t = [g.w / 2, g.h / 2, g.d / 2];
    const cam = camRef.current;
    r.setLines(overlay(g, hover, t));
    /* 正交 = 看图标，按原版 GUI 的平光；透视 = 看体素，保留六面明暗 */
    r.draw({ ...cam, flat: cam.flat || cam.ortho, target: t, span: Math.max(g.w, g.h) + 1, bg: [0.078, 0.086, 0.102, 1], glint: glintRef.current ? 1 : 0, time: performance.now() / 1000 });
  }, [hover]);

  useEffect(() => { drawRef.current = draw; draw(); }, [draw, ver, hover, ao]);
  /* 附魔光效是时间函数，开着就每帧重画 */
  useEffect(() => {
    glintRef.current = glint;
    if (!glint) { drawRef.current?.(); return undefined; }
    let id = 0;
    const tick = () => { drawRef.current?.(); id = requestAnimationFrame(tick); };
    id = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(id);
  }, [glint]);
  useEffect(() => { nameRef.current = name; }, [name]);
  useEffect(() => { colorRef.current = color; }, [color]);

  const rebuild = useCallback((g, push = false) => {
    const t0 = performance.now();
    const m = buildMesh(g, { ao });
    quadsRef.current = null;
    rendererRef.current?.setQuads(new Float32Array(0));
    rendererRef.current?.setMesh(m.data);
    gridRef.current = g;
    setStats({ texels: g.count(), quads: m.quads, ms: +(performance.now() - t0).toFixed(2), size: `${g.w}×${g.h}×${g.d}` });
    setVer((v) => v + 1);
    void push;
    draw();
  }, [ao, draw]);

  /* ── 载入某个道具 ── */
  const load = useCallback(async (id) => {
    const c = catalog;
    if (!c) return null;
    /* CubeStudio 里有些方块只在 blocks 表（墙挂告示牌等没有道具形态），补一条记录 */
    const rec = c.items[id] || (c.blocks[id] ? { k: 'block', b: id, t: [], n: id.split(':').pop() } : null);
    if (!rec) { setStatus('没有这个道具：' + id); return null; }
    let g = null;
    let note = '';
    /* 告示牌/旗帜既是道具也是方块：有烘好的几何就优先按方块画，别退化成图标。
     * CubeStudio 同理：蜘蛛网/树苗/花在 items 表里是 generated 平板，但 blocks 表里
     * 有真正的十字/方块几何，必须优先走 blocks。 */
    const blockSrc = c.blocks[rec.b || id] || c.blocks[id];

    /* 头颅不是 16³ 的 synth 立方体：SkullModel / DragonHeadModel 是方块实体模型，
     * 贴图也不在 item/world 图集里，走独立贴图 + 逐角点 UV 的全分辨率通路。
     * 方块状态：地面 0..15 旋转 / 墙挂四朝向，默认按物品 id 的 wall 变体。 */
    const skullBase = skullFor(rec.b || id);
    if (skullBase) {
      if (skullIdRef.current !== id) {
        skullIdRef.current = id;
        skullWallRef.current = skullBase.wall;
        skullRotRef.current = 0;
        skullFaceRef.current = 'north';
        setSkullWall(skullBase.wall);
        setSkullRot(0);
        setSkullFace('north');
      }
      const skull = skullFor(rec.b || id, {
        wall: skullWallRef.current,
        rotation: skullRotRef.current,
        facing: skullFaceRef.current,
      });
      try {
        await c.sampler.addImage(skull.tex, `./entity/${skull.file}`);
        const faces = skull.faces.map((f) => ({ ...f, tex: skull.tex }));
        const q = quadsFromFaces(faces, c.sampler);
        /* 8³ 骷髅头不要按自身 8 texel 撑满视口，按一格方块 16 的比例留边；
         * 龙首本身接近 16，保持原跨度。 */
        q.span = Math.max(q.span, 16);
        const layers = q.layers.map((L) => ({ data: L.data, tex: c.sampler.crop(L.tex) }));
        quadsRef.current = q;
        gridRef.current = null;
        /* 8³ 方块头颅在正交下只剩正面一张贴图；透视才能看见六面轮廓和地面/墙挂姿态。 */
        camRef.current = { ...camRef.current, yaw: Math.PI / 4, pitch: 0.24, dist: 38, ortho: false, flat: false };
        rendererRef.current?.setQuads(layers, c.sampler.b);
        undoRef.current = [];
        redoRef.current = [];
        itemIdRef.current = id;
        setItemId(id);
        setStats({ texels: 0, quads: q.data.length / 36, ms: 0, size: '全分辨率' });
        setTool('orbit');
        setStatus(`${id} · 头颅模型 · 全分辨率（只读，体素工具已停用）`);
        setVer((v) => v + 1);
        drawRef.current?.();
        return null;
      } catch (e) {
        note = ' · 头颅贴图缺失，退回体素方块';
      }
    }

    const cubeBlock = isCube && blockSrc && (blockSrc.faces || blockSrc.shapes || blockSrc.cross);
    const forcedBlock = /(_wall_sign|_sign|_wall_banner|_banner)$/.test(id) && c.blocks[id] && c.blocks[id].faces;
    if ((rec.k === 'generated' || rec.k === 'handheld') && !forcedBlock && !cubeBlock) {
      /* 盔甲纹饰：底图 + 对应部位的通用灰阶蒙版 × 材料色 */
      let rc = rec;
      if (TRIM_ARMOR.test(id) && trimMatRef.current) {
        const slot = id.match(TRIM_ARMOR)[1];
        /* 同材质纹饰走 trim_overrides 的 darker 色板（26.4 equipment/<mat>.json） */
        const baseMat = (id.replace(/^minecraft:/, '').match(/^(copper|diamond|gold|iron|netherite)_/) || [])[1] || '';
        const pal = trimHex(trimMatRef.current, baseMat).map((h) => [
          parseInt(h.slice(0, 2), 16) / 255, parseInt(h.slice(2, 4), 16) / 255, parseInt(h.slice(4, 6), 16) / 255,
        ]);
        {
          const tex = c.sampler.overlay(
            `trim__${trimMatRef.current}__${baseMat}__${rec.t[0]}`,
            rec.t[0], `trims/items/${slot}_trim`, pal,
          );
          if (tex) rc = { ...rec, t: [tex, ...rec.t.slice(1)] };
        }
      }
      g = voxelizeItem(rc, c.sampler);
    } else if (cubeBlock || rec.k === 'block' || (c.blocks[id] && (c.blocks[id].faces || c.blocks[id].cross))) {
      /* 方块实体的头颅/陶罐现在有烘好的 faces，按方块走 */
      const src = blockSrc || c.blocks[id] || (rec.b ? c.blocks[rec.b] : { faces: rec.f });
      if (src && src.cross) {
        /* 十字植被/蜘蛛网：不要体素化成一块厚板，直接做两片对角的全分辨率面。
         * 贴图透明像素保留，才是原版交叉平面；只读，不参与 TC 编辑。 */
        const st = c.sampler.get(src.tex);
        if (st) {
          const a = 0.8, b = 15.2;
          const tw = st.uv[4] || 16, th = st.uv[5] || 16;
          const faces = [
            { dir: 'south', tex: src.tex, uv: [0, 0, tw, th], corners: [[a, 0, a], [a, 16, a], [b, 16, b], [b, 0, b]] },
            { dir: 'south', tex: src.tex, uv: [0, 0, tw, th], corners: [[a, 0, b], [a, 16, b], [b, 16, a], [b, 0, a]] },
          ];
          const q = quadsFromFaces(faces, c.sampler);
          const layers = q.layers.map((L) => ({ data: L.data, tex: c.sampler.crop(L.tex) }));
          quadsRef.current = q;
          gridRef.current = null;
          /* 十字面在 ±45°；默认转到 45°，让其中一片正对镜头，蜘蛛网/花不再看成炸开的星 */
          camRef.current = { ...camRef.current, yaw: Math.PI / 4, pitch: 0.18, dist: 46, ortho: true, flat: true };
          rendererRef.current?.setQuads(layers, c.sampler.b);
          undoRef.current = [];
          redoRef.current = [];
          itemIdRef.current = id;
          setItemId(id);
          setStats({ texels: 0, quads: q.data.length / 36, ms: 0, size: '全分辨率' });
          setTool('orbit');
          setStatus(`${id} · 十字模型 · 全分辨率（只读，体素工具已停用）`);
          setVer((v) => v + 1);
          drawRef.current?.();
          return null;
        }
        /* 贴图找不到时退回旧的体素板，至少不空视口 */
        g = voxelizeItem({ ...rec, t: [src.tex] }, c.sampler);
        note = ' · 十字模型（只读）';
      } else if (src && src.faces) {
        const def = c.blocks[rec.b || id];
        let faces = src.faces;
        if (/_wall?_?banner$|_banner$/.test(rec.b || id) && bannerPatternRef.current) {
          const cloth = faces.find((f) => /^entity\/banner\/cloth_/.test(f.tex));
          if (cloth) {
            const hex = BANNER_DYE[bannerTintRef.current] || BANNER_DYE.white;
            const tint = [((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255];
            const tex = c.sampler.compose(
              `banner__${bannerPatternRef.current}__${bannerTintRef.current}__${cloth.tex}`,
              cloth.tex,
              `entity/banner/${bannerPatternRef.current}`,
              tint,
            );
            if (tex) {
              faces = faces.map((f) => (f.tex === cloth.tex ? { ...f, tex } : f));
              note += ` · ${bannerPatternRef.current}`;
            }
          }
        }
        if (def && def.shapes) {
          const keys = Object.keys(def.shapes);
          let vk = variantRef.current;
          if (!keys.includes(vk)) vk = keys.includes('half=bottom,shape=straight') ? 'half=bottom,shape=straight' : keys[0];
          variantRef.current = vk; setVariant(vk);
          faces = spinFaces(def.shapes[vk], facingRef.current);
          note = ` · ${vk}${facingRef.current ? ' · ' + facingRef.current * 90 + '°' : ''}`;
        }
        if (/:?decorated_pot$/.test(rec.b || id) && patternRef.current) {
          const tex = c.sampler.compose(
            `pot__${patternRef.current}`,
            'entity/decorated_pot/decorated_pot_side',
            `entity/decorated_pot/${patternRef.current}_pottery_pattern`,
          );
          if (tex) {
            faces = faces.map((f) => (f.tex === 'entity/decorated_pot/decorated_pot_side' ? { ...f, tex } : f));
            note += ` · ${patternRef.current}`;
          }
        }
        /* 纸片资产（旗帜、告示牌、画）：走全分辨率纹理，不体素化，图案才不被 16³ 磨平 */
        /* 目前只放旗帜：告示牌/画在 ItemStudio 里走「平板」分支，几何不同，另开一轮 */
        if (CARD_QUADS && /(_wall_banner|_banner|_wall_sign|_sign)$/.test(rec.b || id)) {
          /* 纸片模式走图集直采，所以图案不能再用 compose 的虚拟贴图（它不在图集里）：
           * 布面一层、图案一层，两层共用同一张图集纹理，后画的关深度写入盖上去。 */
          const strip = (t) => (t && t.startsWith('banner__') ? t.split('__').pop() : t);
          const baseFaces = faces.map((f) => (strip(f.tex) !== f.tex ? { ...f, tex: strip(f.tex) } : f));
          const q0 = quadsFromFaces(baseFaces, c.sampler);
          const layers = q0.layers.map((L) => ({ data: L.data, tex: c.sampler.crop(L.tex) }));
          if (bannerPatternRef.current) {
            const pf = baseFaces
              .filter((f) => /^entity\/banner\/cloth_/.test(f.tex))
              .map((f) => ({ ...f, tex: `entity/banner/${bannerPatternRef.current}` }));
            const q1 = quadsFromFaces(pf, c.sampler);
            const hex = BANNER_DYE[bannerTintRef.current] || BANNER_DYE.white;
            const key = `banner__tint__${bannerPatternRef.current}__${bannerTintRef.current}`;
            const raw = c.sampler.crop(`entity/banner/${bannerPatternRef.current}`);
            if (raw) {
              if (!c.sampler.raw[key]) c.sampler.raw[key] = tintTexture(raw, hex);
              const tinted = c.sampler.raw[key];
              for (const L of q1.layers) layers.push({ data: L.data, tex: tinted });
            }
          }
          if (/_sign$/.test(id)) {
            /* 26.4：立牌/墙挂/悬挂三套变换，正面背面各一份文字 */
            const hang = /_hanging_sign$/.test(id);
            const wall = /_wall_sign$/.test(id);
            const W = hang ? 60 : 90;          // getMaxTextLineWidth
            const LH = hang ? 9 : 10;          // getTextLineHeight
            const K = hang ? 0.225 : 1 / 6;    // 每字体像素多少 texel
            const cy = hang ? 4.88 : wall ? 8.333 : 13.333;
            const czF = hang ? 9.168 : wall ? 1.747 : 8.747;
            const czB = hang ? 6.832 : wall ? 0.253 : 7.253;
            const sides = [
              ['front', signTextRef.current, signColorRef.current, signGlowRef.current, czF],
              ['back', signBackTextRef.current, signBackColorRef.current, signBackGlowRef.current, czB],
            ];
            const rotN = Number((variantRef.current.match(/rotation=(\d+)/) || [])[1] || 0);
            for (const [tag, txt, colName, glow, cz] of sides) {
              if (!txt.trim()) continue;
              const hex = BANNER_DYE[colName] || BANNER_DYE.black;
              const px = signTextPixels(txt, hex, glow, W, LH);
              c.sampler.raw[`sign__text_${tag}`] = { ...px, uv: [0, 0, 1, 1, px.W, px.H] };
              /* raw 是运行时贴图，get() 会缓存旧对象；改色/改字后必须让缓存失效 */
              c.sampler.cache.delete(`sign__text_${tag}`);
              const wk = W * K, hk = px.H * K;
              /* 背面绕 Y 转了 180°，u 方向反过来，字才不是镜像 */
              const fake = [{
                dir: 'south', tex: `sign__text_${tag}`, uv: [0, 0, px.W, px.H],
                corners: tag === 'back'
                  ? [[8 + wk / 2, cy - hk / 2, cz], [8 + wk / 2, cy + hk / 2, cz], [8 - wk / 2, cy + hk / 2, cz], [8 - wk / 2, cy - hk / 2, cz]]
                  : [[8 - wk / 2, cy - hk / 2, cz], [8 - wk / 2, cy + hk / 2, cz], [8 + wk / 2, cy + hk / 2, cz], [8 + wk / 2, cy - hk / 2, cz]],
              }];
              /* 悬挂牌 rotation 是 22.5° 一档；文字和模型一样按 +angle 转，和 blockstate 的 y 同向 */
              const turned = hang && rotN ? spinDeg(fake, rotN * 22.5) : fake;
              const qt = quadsFromFaces(spinFaces(turned, facingRef.current), c.sampler);
              for (const L of qt.layers) layers.push({ data: L.data, tex: c.sampler.crop(L.tex) });
            }
          }
          const q = q0;
          quadsRef.current = q;
          rendererRef.current?.setQuads(layers, c.sampler.b);
          undoRef.current = [];
          redoRef.current = [];
          itemIdRef.current = id;
          setItemId(id);
          setStats({ texels: 0, quads: q.data.length / 36, ms: 0, size: '全分辨率' });
          setTool('orbit');
          setStatus(`${id} · 纸片资产 · 全分辨率（体素编辑不可用）${note}`);
          setVer((v) => v + 1);
          drawRef.current?.();
          return null;
        }
        let over = false;
        for (const f of faces) for (const q of f.corners) if (q[0] < -0.01 || q[0] > 16.01 || q[1] < -0.01 || q[1] > 16.01) over = true;
        if (over) note += ' · 超出 16³（编辑器会裁切）';
        g = voxelizeBlock(rec.b || id, faces, c.sampler, tintOf(rec.b || id));
      }
    }
    if (!g) {
      setStatus(`${id}：${KIND_LABEL[rec.k] || rec.k} 暂不支持`);
      itemIdRef.current = id;
      setItemId(id);
      gridRef.current = null;
      rendererRef.current?.setMesh(new Float32Array(0));
      setStats(null);
      draw();
      return null;
    }
    undoRef.current = [];
    redoRef.current = [];
    itemIdRef.current = id;
    setItemId(id);
    setLayer(g.d - 1);
    setStatus(`${id} · ${KIND_LABEL[rec.k] || rec.k} · ${g.w}×${g.h}×${g.d}${note}`);
    rebuild(g);
    /* 颜色取模型里出现最多的那个 */
    const cnt = new Map();
    for (let i = 0; i < g.color.length; i += 4) {
      if (!g.color[i + 3]) continue;
      const k = `${g.color[i]},${g.color[i + 1]},${g.color[i + 2]}`;
      cnt.set(k, (cnt.get(k) || 0) + 1);
    }
    const best = [...cnt.entries()].sort((a, b) => b[1] - a[1])[0];
    if (best) setColor(rgb2hex(best[0].split(',').map(Number)));
    return g;
  }, [catalog, rebuild, draw]);

  useEffect(() => { window.__itemLoad = load; }, [load]);
  useEffect(() => {
    window.__itemPattern = (p) => { patternRef.current = p; setPattern(p); return load(itemIdRef.current); };
    window.__signText = (t) => { signTextRef.current = t; setSignText(t); return load(itemIdRef.current); };
    window.__signColor = (n) => { signColorRef.current = n; setSignColor(n); return load(itemIdRef.current); };
    window.__signGlow = (b) => { signGlowRef.current = !!b; setSignGlow(!!b); return load(itemIdRef.current); };
    window.__signBackText = (t) => { signBackTextRef.current = t; setSignBackText(t); return load(itemIdRef.current); };
    window.__signBackColor = (n) => { signBackColorRef.current = n; setSignBackColor(n); return load(itemIdRef.current); };
    window.__itemGlint = (b) => { glintRef.current = !!b; setGlint(!!b); return 0; };
    window.__trim = (m, p) => { trimMatRef.current = m || ''; setTrimMat(m || ''); if (p !== undefined) { trimPatRef.current = p; setTrimPat(p); } return load(itemIdRef.current); };
    window.__signBackGlow = (b) => { signBackGlowRef.current = !!b; setSignBackGlow(!!b); return load(itemIdRef.current); };
    window.__itemBannerTint = (t) => { bannerTintRef.current = t; setBannerTint(t); return load(itemIdRef.current); };
    window.__itemBannerPattern = (p) => { bannerPatternRef.current = p; setBannerPattern(p); return load(itemIdRef.current); };
    window.__itemState = (vk, k = 0) => {
      variantRef.current = vk; facingRef.current = k;
      setVariant(vk); setFacing(k);
      return load(itemIdRef.current).then(() => ({ vk, k }));
    };
    window.__skullState = (wall, rot = 0, face = 'north') => {
      skullWallRef.current = !!wall;
      skullRotRef.current = rot;
      skullFaceRef.current = face;
      setSkullWall(!!wall); setSkullRot(rot); setSkullFace(face);
      return load(itemIdRef.current).then(() => ({ wall: !!wall, rot, face }));
    };
  }, [load]);

  /* ?block=minecraft:stone：直接打开某个方块，方便截图核对合成形状 */
  useEffect(() => {
    if (!catalog) return;
    const want = new URLSearchParams(location.search).get('block');
    if (!want) return;
    const id = want.includes(':') ? want : `minecraft:${want}`;
    const t = setTimeout(() => load(id), 0);   // 排在草稿恢复之后
    return () => clearTimeout(t);
  }, [catalog, load]);

  /* 目录就绪后把上次的草稿接回来（没有就什么都不做） */
  useEffect(() => {
    if (!catalog || gridRef.current) return;
    let d = null;
    try { d = JSON.parse(localStorage.getItem(DRAFT) || 'null'); } catch { d = null; }
    if (!d || !d.doc) return;
    try {
      const g = Grid.fromJSON(d.doc);
      undoRef.current = [];
      itemIdRef.current = d.id || null;
      nameRef.current = d.name || 'new_item';
      setItemId(d.id || null);
      setName(d.name || 'new_item');
      setLayer(Math.min(g.d - 1, d.layer || 0));
      rebuild(g);
      setStatus(`已接回上次的草稿 ${d.name || d.id || ''} · ${g.w}×${g.h}×${g.d}`);
    } catch (e) {
      setStatus('草稿读不出来，已忽略：' + e.message);
    }
  }, [catalog, rebuild]);

  /* 打开编辑器的第一眼别是空视口：方块选石头，物品选钻石剑，再退到第一个方块 */
  useEffect(() => {
    if (!catalog || itemIdRef.current || !list.length) return undefined;
    const want = isCube ? 'minecraft:stone' : 'minecraft:diamond_sword';
    const pick = list.find(([id]) => id === want)
      || list.find(([id]) => id === 'minecraft:stone')
      || list.find(([id, r]) => r.k === 'block' || catalog.blocks[id]?.faces);
    if (!pick) return undefined;
    const t = setTimeout(() => { if (!itemIdRef.current) load(pick[0]); }, 120);
    return () => clearTimeout(t);
  }, [catalog, list, load, isCube]);

  /* ── 编辑 ── */
  const pushUndo = () => {
    const g = gridRef.current;
    if (!g) return;
    undoRef.current.push(g.clone());
    if (undoRef.current.length > 60) undoRef.current.shift();
    redoRef.current = [];
  };

  const act = (hit, kindOfAction) => {
    const g = gridRef.current;
    if (!g || !hit) return;
    const rgba = hex2rgb(colorRef.current);
    if (kindOfAction === 'paint') g.set(hit.x, hit.y, hit.z, rgba);
    if (kindOfAction === 'face') {
      const f = hit.face < 0 ? 4 : hit.face;
      if (!g.solid(hit.x, hit.y, hit.z)) g.set(hit.x, hit.y, hit.z, rgba);
      g.setFace(hit.x, hit.y, hit.z, f, rgba);
    }
    if (kindOfAction === 'unface') g.clearFace(hit.x, hit.y, hit.z, hit.face < 0 ? 4 : hit.face);
    if (kindOfAction === 'erase') g.clear(hit.x, hit.y, hit.z);
    if (kindOfAction === 'pick') {
      const c = g.faceColor(hit.x, hit.y, hit.z, hit.face < 0 ? 4 : hit.face);
      setColor(rgb2hex(c));
      return;
    }
    if (kindOfAction === 'add') {
      const n = FACE[hit.face < 0 ? 4 : hit.face].n;
      const nx = hit.x + n[0], ny = hit.y + n[1], nz = hit.z + n[2];
      if (!g.inBounds(nx, ny, nz)) return;
      if (g.solid(nx, ny, nz)) return;
      g.set(nx, ny, nz, rgba);
    }
    rebuild(g);
  };

  /* ── 指针 ── */
  const hitAt = (ev) => {
    if (stats?.size === '全分辨率') return null;
    const r = rendererRef.current, g = gridRef.current;
    if (!r || !g) return null;
    const rect = r.canvas.getBoundingClientRect();
    const ray = r.ray(ev.clientX - rect.left, ev.clientY - rect.top);
    if (!ray) return null;
    return pick(g, ray.o, ray.d);
  };

  const onDown = (ev) => {
    ev.currentTarget.setPointerCapture?.(ev.pointerId);
    const wantOrbit = tool === 'orbit' || ev.button === 1 || ev.button === 2;
    dragRef.current = { mode: wantOrbit ? 'orbit' : tool, x: ev.clientX, y: ev.clientY };
    if (wantOrbit) return;
    const hit = hitAt(ev);
    pushUndo();
    act(hit, tool);
  };

  const onMove = (ev) => {
    const d = dragRef.current;
    if (d && d.mode === 'orbit') {
      camRef.current.yaw -= (ev.clientX - d.x) * 0.01;
      camRef.current.pitch = Math.max(-1.4, Math.min(1.4, camRef.current.pitch + (ev.clientY - d.y) * 0.01));
      d.x = ev.clientX; d.y = ev.clientY;
      draw();
      return;
    }
    const hit = hitAt(ev);
    if (!hit) { if (hover) setHover(null); return; }
    if (!hover || hover.x !== hit.x || hover.y !== hit.y || hover.z !== hit.z || hover.face !== hit.face) setHover(hit);
    if (d && hit) act(hit, d.mode);
  };

  const onUp = () => { dragRef.current = null; };

  const onWheel = (ev) => {
    ev.preventDefault();
    const cam = camRef.current;
    cam.dist = Math.max(14, Math.min(160, cam.dist * (1 + Math.sign(ev.deltaY) * 0.08)));
    draw();
  };

  /* ── 层操作 ── */
  const thicken = () => {
    const g = gridRef.current;
    if (!g) return;
    pushUndo();
    const ng = g.insertLayer(layer);
    setLayer(Math.min(ng.d - 1, layer + 1));
    rebuild(ng);
    setStatus(`加厚：${g.d} → ${ng.d} 层`);
  };
  const thin = () => {
    const g = gridRef.current;
    if (!g || g.d <= 1) return;
    pushUndo();
    const ng = g.removeLayer(layer);
    setLayer(Math.min(ng.d - 1, Math.max(0, layer - 1)));
    rebuild(ng);
    setStatus(`削薄：${g.d} → ${ng.d} 层`);
  };
  const undo = () => {
    const prev = undoRef.current.pop();
    if (!prev) return;
    const cur = gridRef.current;
    if (cur) redoRef.current.push(cur.clone());
    setLayer(Math.min(prev.d - 1, layer));
    rebuild(prev);
    setStatus(`撤销 · 可重做 ${redoRef.current.length} 步`);
  };
  const redo = () => {
    const next = redoRef.current.pop();
    if (!next) return;
    const cur = gridRef.current;
    if (cur) undoRef.current.push(cur.clone());
    setLayer(Math.min(next.d - 1, layer));
    rebuild(next);
    setStatus(`重做 · 还可撤销 ${undoRef.current.length} 步`);
  };
  const mirror = (axis) => {
    const g = gridRef.current;
    if (!g) return;
    pushUndo();
    rebuild(g.mirror(axis));
  };

  /* ── 2D 层片 ── */
  const sliceRef = useRef(null);
  const sliceBuf = useRef(null);       // 复制下来的整层

  const copyLayer = () => {
    const g = gridRef.current;
    if (!g) return;
    const z = Math.min(g.d - 1, Math.max(0, layer));
    const n = g.w * g.h;
    const color = new Uint8Array(n * 4);
    const over = [];
    for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) {
      const p = g.idx(x, y, z);
      color.set(g.color.subarray(p * 4, p * 4 + 4), (y * g.w + x) * 4);
      if (g.over.has(p)) over.push([y * g.w + x, new Uint8Array(g.over.get(p))]);
    }
    sliceBuf.current = { w: g.w, h: g.h, color, over, z };
    setStatus(`已复制第 ${z} 层（${g.w}×${g.h}）`);
  };

  const pasteLayer = () => {
    const g = gridRef.current, b = sliceBuf.current;
    if (!g || !b) return;
    if (b.w !== g.w || b.h !== g.h) { setStatus('层片尺寸不一致，粘不了'); return; }
    pushUndo();
    const z = Math.min(g.d - 1, Math.max(0, layer));
    g.color.set(b.color, z * g.w * g.h * 4);
    for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) g.over.delete(g.idx(x, y, z));
    for (const [i, o] of b.over) {
      const x = i % g.w, y = Math.floor(i / g.w);
      g.over.set(g.idx(x, y, z), new Uint8Array(o));
    }
    rebuild(g);
    setStatus(`已粘贴到第 ${z} 层`);
  };

  const clearLayer = () => {
    const g = gridRef.current;
    if (!g) return;
    pushUndo();
    const z = Math.min(g.d - 1, Math.max(0, layer));
    for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) g.clear(x, y, z);
    rebuild(g);
    setStatus(`已清空第 ${z} 层`);
  };
  useEffect(() => {
    const c = sliceRef.current, g = gridRef.current;
    if (!c || !g) return;
    const S = Math.max(1, Math.floor(256 / Math.max(g.w, g.h)));
    c.width = g.w; c.height = g.h;
    c.style.width = `${g.w * S}px`; c.style.height = `${g.h * S}px`;
    const x = c.getContext('2d');
    const img = x.createImageData(g.w, g.h);
    for (let y = 0; y < g.h; y++) for (let xx = 0; xx < g.w; xx++) {
      const z = Math.min(g.d - 1, Math.max(0, layer));
      const p = g.idx(xx, g.h - 1 - y, z) * 4;    // 画布第 0 行是顶
      const i = (y * g.w + xx) * 4;
      img.data[i] = g.color[p]; img.data[i + 1] = g.color[p + 1];
      img.data[i + 2] = g.color[p + 2]; img.data[i + 3] = g.color[p + 3] || 30;
    }
    x.putImageData(img, 0, 0);
  }, [ver, layer, itemId]);

  const paintSlice = (ev) => {
    const c = sliceRef.current, g = gridRef.current;
    if (!c || !g) return;
    const r = c.getBoundingClientRect();
    const px = Math.floor(((ev.clientX - r.left) / r.width) * g.w);
    const py = Math.floor(((ev.clientY - r.top) / r.height) * g.h);
    if (px < 0 || py < 0 || px >= g.w || py >= g.h) return;
    g.set(px, g.h - 1 - py, Math.min(g.d - 1, Math.max(0, layer)), hex2rgb(colorRef.current));
    rebuild(g);
  };

  /* ── 导出 ── */
  const exportPng = (size = 256, download = true) => {
    const g = gridRef.current;
    if (!g) return null;
    /* 离屏 canvas 复用：一张 canvas 一个上下文，反复 new 会把上下文配额用光 */
    if (!iconRef.current) {
      const cv = document.createElement('canvas');
      iconRef.current = { cv, r: new ItemRenderer(cv) };
    }
    const { cv, r } = iconRef.current;
    cv.width = size; cv.height = size;
    r.setMesh(buildMesh(g, { ao: false }).data);
    r.draw({ ortho: true, span: Math.max(g.w, g.h), target: [g.w / 2, g.h / 2, g.d / 2], flat: true, bg: [0, 0, 0, 0] });
    const url = cv.toDataURL('image/png');
    if (download) {
      const a = document.createElement('a');
      a.href = url; a.download = (itemIdRef.current || 'item').replace(':', '_') + '.png';
      a.click();
    }
    return url;
  };

  const exportJson = () => {
    const g = gridRef.current;
    if (!g) return null;
    const id = itemIdRef.current || 'mccs:item';
    const rec = catalog.items[id] || {};
    const isBlock = !!catalog.blocks[id];
    const doc = {
      format: 'mccs-item/1',
      id: id.replace('minecraft:', 'mccs:'),
      base: { kind: isBlock ? 'vanilla_block' : 'vanilla_item', id },
      grid: { w: g.w, h: g.h, d: g.d },
      ...g.toJSON(),
      display: catalog.displays[rec.d] || {},
      guiLight: rec.g || 'front',
      stats: stats ? { texels: stats.texels, quads: stats.quads } : null,
    };
    const blob = new Blob([JSON.stringify(doc)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = (id || 'item').replace(':', '_') + '.mccsitem.json';
    a.click();
    return doc;
  };

  /* ── 新建 / 导入 / 资源包 ── */
  const createBlank = (w = 16, h = 16, d = 1) => {
    const g = new Grid(w, h, d);
    undoRef.current = [];
    redoRef.current = [];
    itemIdRef.current = 'mccs:new_item';
    setItemId('mccs:new_item');
    setLayer(0);
    setStatus(`空白物品 · ${w}×${h}×${d}（从左栏选一个原版做底，或直接开始画）`);
    rebuild(g);
    return g;
  };

  /* 以当前网格为底新建 MCCS 物品：原版道具只是起点，不覆盖它 */
  const duplicateAsNew = () => {
    const g = gridRef.current;
    if (!g) return null;
    const src = itemIdRef.current || 'item';
    const nm = safeName(`${nameRef.current || src.split(':').pop() || 'item'}_copy`);
    const id = `mccs:${nm}`;
    itemIdRef.current = id;
    nameRef.current = nm;
    setItemId(id);
    setName(nm);
    setLayer(g.d - 1);
    undoRef.current = [];
    redoRef.current = [];
    rebuild(g.clone());
    setStatus(`已复制 ${src} → ${id} · ${g.w}×${g.h}×${g.d}`);
    return id;
  };

  const importItem = async (file) => {
    const text = await file.text();
    const doc = JSON.parse(text);
    if (doc.format !== 'mccs-item/1') throw new Error('不是 .mccsitem 文件');
    const g = Grid.fromJSON(doc);
    undoRef.current = [];
    redoRef.current = [];
    itemIdRef.current = doc.base?.id || 'mccs:imported';
    setItemId(itemIdRef.current);
    setName((doc.id || 'imported').replace(/^mccs:/, ''));
    setLayer(g.d - 1);
    setStatus(`已导入 ${doc.id || file.name} · ${g.w}×${g.h}×${g.d}`);
    rebuild(g);
    return g;
  };

  const exportPack = async (download = true) => {
    const g = gridRef.current;
    if (!g) return null;
    const rec = catalog?.items?.[itemIdRef.current] || {};
    const meta = {
      id: nameRef.current || 'new_item',
      base: rec.b || itemIdRef.current,
      /* 空白 / 导入的物品没有原版 display，退回 generated 那套（和 paper 一致），
         否则模型在 GUI 里会按 16 格原尺寸怼满屏幕 */
      display: catalog?.displays?.[rec.d] || catalog?.displays?.[catalog?.items?.['minecraft:paper']?.d],
      guiLight: rec.g || 'front',
      version: catalog?.version || '26.4',
      packFormat: 104,
    };
    const out = await buildPack(g, meta);
    setStatus(`资源包已生成：mccs:${out.name} · ${out.model.elements.length} 个 element · ${(out.zip.length / 1024).toFixed(1)} KB`);
    if (download) {
      const blob = new Blob([out.zip], { type: 'application/zip' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `mccs-${out.name}.zip`;
      a.click();
    }
    return out;
  };

  /* ── 作品库 ── */
  const saveToLibrary = () => {
    const g = gridRef.current;
    if (!g) return null;
    const nm = safeName(nameRef.current || 'item');
    const thumb = exportPng(64, false);
    const rec = {
      name: nm,
      base: catalog?.items?.[itemIdRef.current]?.b || itemIdRef.current || 'blank',
      ts: Date.now(),
      doc: g.toJSON(),
      thumb,
    };
    const arr = libRef.current.filter((x) => x.name !== nm);
    arr.unshift(rec);
    persistLib(arr.slice(0, 24));
    setStatus(`已存入作品库：mccs:${nm}（共 ${Math.min(arr.length, 24)} 件）`);
    return rec;
  };

  const openFromLibrary = (rec) => {
    try {
      const g = Grid.fromJSON(rec.doc);
      undoRef.current = [];
      redoRef.current = [];
      itemIdRef.current = rec.base?.startsWith?.('minecraft:') ? rec.base : 'mccs:' + rec.name;
      nameRef.current = rec.name;
      setItemId(itemIdRef.current);
      setName(rec.name);
      setLayer(g.d - 1);
      rebuild(g);
      setStatus(`从作品库打开：mccs:${rec.name} · ${g.w}×${g.h}×${g.d}`);
    } catch (e) {
      setStatus('作品打不开：' + e.message);
    }
  };

  const removeFromLibrary = (nm) => {
    persistLib(libRef.current.filter((x) => x.name !== nm));
    setStatus(`已从库中删除 mccs:${nm}`);
  };

  const exportAll = async (download = true) => {
    const lib = libRef.current;
    if (!lib.length) { setStatus('作品库是空的'); return null; }
    const items = lib.map((rec) => ({
      grid: Grid.fromJSON(rec.doc),
      meta: {
        id: rec.name,
        base: rec.base,
        display: catalog?.displays?.[catalog?.items?.[rec.base]?.d] || catalog?.displays?.[catalog?.items?.['minecraft:paper']?.d],
        guiLight: catalog?.items?.[rec.base]?.g || 'front',
        version: catalog?.version || '26.4',
        packFormat: 104,
      },
    }));
    const out = await buildPack(items, {});
    setStatus(`整包已生成：${out.items.length} 件 · ${(out.zip.length / 1024).toFixed(1)} KB`);
    if (download) {
      const blob = new Blob([out.zip], { type: 'application/zip' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'mccs-pack.zip';
      a.click();
    }
    return out;
  };

  /* ── 无头调试钩子（和 world 的 __cam / __exportB64 一套） ── */
  useEffect(() => {
    window.__item = {
      load: (id) => load(id),
      stats: () => stats,
      grid: () => gridRef.current,
      color: (hex) => { colorRef.current = hex; setColor(hex); },
      paint: (x, y, z) => { const g = gridRef.current; if (g) { g.set(x, y, z, hex2rgb(colorRef.current)); rebuild(g); } },
      thicken, thin, undo, redo, duplicate: duplicateAsNew, mirror,
      copyLayer, pasteLayer, clearLayer,
      face: (x, y, z, f) => {
        const g = gridRef.current;
        if (!g) return;
        const rgba = hex2rgb(colorRef.current);
        if (!g.solid(x, y, z)) g.set(x, y, z, rgba);
        g.setFace(x, y, z, f, rgba);
        rebuild(g);
      },
      unface: (x, y, z, f) => {
        const g = gridRef.current;
        if (!g) return;
        g.clearFace(x, y, z, f);
        rebuild(g);
      },
      cam: (yaw, pitch, dist, ortho) => {
        camRef.current = { ...camRef.current, yaw, pitch, dist, ortho: !!ortho, flat: !!ortho };
        draw();
      },
      icon: (size) => exportPng(size, false),
      blank: (w, h, d) => createBlank(w, h, d),
      saveLib: () => saveToLibrary(),
      lib: () => libRef.current,
      openLib: (nm) => openFromLibrary(libRef.current.find((x) => x.name === nm)),
      delLib: (nm) => removeFromLibrary(nm),
      exportAll: async () => {
        const out = await exportAll(false);
        if (!out) return null;
        let s = '';
        for (let i = 0; i < out.zip.length; i += 0x8000) s += String.fromCharCode(...out.zip.subarray(i, i + 0x8000));
        return { zip: btoa(s), count: out.items.length, names: out.items.map((b) => b.name) };
      },
      name: (v) => { nameRef.current = v; setName(v); },
      pack: async () => {
        const out = await exportPack(false);
        if (!out) return null;
        /* 给无头取包用：base64 */
        let s = '';
        for (let i = 0; i < out.zip.length; i += 0x8000) s += String.fromCharCode(...out.zip.subarray(i, i + 0x8000));
        return { name: out.name, zip: btoa(s), elements: out.model.elements.length, model: out.model };
      },
      json: () => exportJson(),
      draw,
      catalog: () => catalog,
    };
  }); // 每次渲染都刷新闭包

  const cam = camRef.current;
  const rec = catalog && itemId ? catalog.items[itemId] : null;
  const readOnly = !!catalog?.blocks?.[itemId]?.cross || !!catalog?.blocks?.[rec?.b]?.cross;

  const cardMode = stats?.size === '全分辨率';
  return (
    <div className={'is' + (cardMode ? ' is-card' : '')}>
      <aside className="is-left">
        <header>
          <h1>{isCube ? 'CubeStudio' : 'ItemStudio'}</h1>
          <p className="sub">{catalog ? `${isCube ? Object.keys(catalog.blocks).length + ' 个方块' : Object.keys(catalog.items).length + ' 个道具'} · MC ${catalog.version}` : '载入中…'}</p>
        </header>
        <input className="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={isCube ? '搜索方块 id…' : '搜索道具 id…'} />
        {!isCube && (
          <div className="chips">
            {[['editable', '可编辑'], ['flat', '平板'], ['block', '方块'], ['other', '其他']].map(([k, label]) => (
              <button key={k} className={kind === k ? 'on' : ''} onClick={() => { setKind(k); setTop(0); }}>{label}</button>
            ))}
          </div>
        )}
        <div className="rows" onScroll={(e) => setTop(e.currentTarget.scrollTop)}>
          <div style={{ height: list.length * ROW, position: 'relative' }}>
            {list.slice(Math.max(0, Math.floor(top / ROW) - 4), Math.floor(top / ROW) + 40).map(([id, r], i, arr) => {
              const idx = Math.max(0, Math.floor(top / ROW) - 4) + i;
              void arr;
              return (
                <div
                  key={id}
                  className={'row' + (id === itemId ? ' on' : '')}
                  style={{ top: idx * ROW }}
                  onClick={() => load(id)}
                  title={id}
                >
                  <span className="nm">{id.replace('minecraft:', '')}</span>
                  <span className={'tag ' + r.k}>{isCube ? (catalog.blocks[id]?.cross ? '十字' : '方块') : (KIND_LABEL[r.k] || r.k)}</span>
                </div>
              );
            })}
          </div>
        </div>
      </aside>

      <main className="is-view">
        <canvas
          ref={canvasRef}
          width={960}
          height={720}
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerLeave={onUp}
          onWheel={onWheel}
          onContextMenu={(e) => e.preventDefault()}
        />
        <div className="hud">
          <span>{stats ? (cardMode ? `全分辨率 · ${stats.quads} quad · ${stats.ms} ms` : `${stats.size} · ${stats.texels} texel · ${stats.quads} quad · ${stats.ms} ms`) : ''}</span>
          <span>{hover ? `[${hover.x}, ${hover.y}, ${hover.z}] ${hover.face >= 0 ? FACE[hover.face].name : ''}` : ''}</span>
        </div>
        <div className="statusline">{status}</div>
      </main>

      <aside className="is-right">
        <section>
          <h2>工具</h2>
          {catalog && /:?decorated_pot$/.test(itemId || '') && (
            <>
              <label className="dim">陶片花纹 {pattern ? `· ${pattern}` : '· 素坯'}</label>
              <div className="row2">
                <select value={pattern} onChange={(e) => {
                  patternRef.current = e.target.value;
                  setPattern(e.target.value);
                  load(itemId);
                }}>
                  <option value="">（素坯）</option>
                  {Object.keys(catalog.uv || {})
                    .filter((k) => /_pottery_pattern$/.test(k))
                    .map((k) => k.replace(/^.*\//, '').replace('_pottery_pattern', ''))
                    .map((n) => <option key={n} value={n}>{n}</option>)}
                </select>
              </div>
            </>
          )}
          {catalog && itemId && /_banner$/.test(itemId) && (
            <>
              <label className="dim">图案颜色 · {bannerTint}</label>
              <div className="row2">
                <select value={bannerTint} onChange={(e) => {
                  bannerTintRef.current = e.target.value;
                  setBannerTint(e.target.value);
                  load(itemId);
                }}>
                  {Object.keys(BANNER_DYE).map((n) => <option key={n} value={n}>{n}</option>)}
                </select>
              </div>
              <label className="dim">旗帜图案 {bannerPattern ? `· ${bannerPattern}` : '· 素色'}</label>
              <div className="row2">
                <select value={bannerPattern} onChange={(e) => {
                  bannerPatternRef.current = e.target.value;
                  setBannerPattern(e.target.value);
                  load(itemId);
                }}>
                  <option value="">（素色）</option>
                  {Object.keys(catalog.uv || {})
                    .filter((k) => /^entity\/banner\//.test(k) && !/banner_base$|\/cloth_/.test(k))
                    .map((k) => k.replace(/^.*\//, '').replace(/\.png$/, ''))
                    .map((n) => <option key={n} value={n}>{n}</option>)}
                </select>
              </div>
            </>
          )}
          {catalog && itemId && TRIM_ARMOR.test(itemId) && (
            <>
              <label className="dim">盔甲纹饰 · {trimMat || '无'}</label>
              <div className="row2">
                <select value={trimMat} onChange={(e) => {
                  trimMatRef.current = e.target.value; setTrimMat(e.target.value); load(itemId);
                }}>
                  <option value="">（无）</option>
                  {Object.keys(TRIM_MAT).map((n) => <option key={n} value={n}>{n}</option>)}
                </select>
                <select value={trimPat} onChange={(e) => { trimPatRef.current = e.target.value; setTrimPat(e.target.value); load(itemId); }}>
                  {TRIM_PATTERNS.map((n) => <option key={n} value={n}>{n}</option>)}
                </select>
              </div>
            </>
          )}
          {catalog && itemId && /_sign$/.test(itemId) && (
            <>
              <label className="dim">文字（最多 4 行）</label>
              <textarea value={signText} rows={4} style={{ width: '100%' }}
                onChange={(e) => { signTextRef.current = e.target.value; setSignText(e.target.value); load(itemId); }} />
              <label className="dim">文字颜色 · {signColor}</label>
              <div className="row2">
                <select value={signColor} onChange={(e) => {
                  signColorRef.current = e.target.value; setSignColor(e.target.value); load(itemId);
                }}>
                  {Object.keys(BANNER_DYE).map((n) => <option key={n} value={n}>{n}</option>)}
                </select>
              </div>
              <label className="dim"><input type="checkbox" checked={signGlow}
                onChange={(e) => { signGlowRef.current = e.target.checked; setSignGlow(e.target.checked); load(itemId); }} /> 发光文字</label>
              <label className="dim">背面文字（可选）</label>
              <textarea value={signBackText} rows={4} style={{ width: '100%' }}
                onChange={(e) => { signBackTextRef.current = e.target.value; setSignBackText(e.target.value); load(itemId); }} />
              <label className="dim">背面颜色 · {signBackColor}</label>
              <div className="row2">
                <select value={signBackColor} onChange={(e) => {
                  signBackColorRef.current = e.target.value; setSignBackColor(e.target.value); load(itemId);
                }}>
                  {Object.keys(BANNER_DYE).map((n) => <option key={n} value={n}>{n}</option>)}
                </select>
              </div>
              <label className="dim"><input type="checkbox" checked={signBackGlow}
                onChange={(e) => { signBackGlowRef.current = e.target.checked; setSignBackGlow(e.target.checked); load(itemId); }} /> 背面发光</label>
            </>
          )}
          {catalog && itemId && catalog.blocks[itemId]?.shapes && (
            <>
              <label className="dim">方块状态 {variant ? `· ${variant}` : ''}</label>
              <div className="row2">
                <select value={variant} onChange={(e) => {
                  variantRef.current = e.target.value;
                  setVariant(e.target.value);
                  load(itemId);
                }}>
                  {Object.keys(catalog.blocks[itemId].shapes).map((k) => <option key={k} value={k}>{k}</option>)}
                </select>
                <select value={facing} onChange={(e) => {
                  facingRef.current = +e.target.value;
                  setFacing(+e.target.value);
                  load(itemId);
                }}>
                  {[0, 1, 2, 3].map((k) => <option key={k} value={k}>{k * 90}°</option>)}
                </select>
              </div>
            </>
          )}
          {catalog && itemId && SKULL_IDS.includes(itemId.replace(/^minecraft:/, '')) && (
            <>
              <label className="dim">头颅状态 · {skullWall ? '墙挂' : '地面'}</label>
              <div className="row2">
                <select value={skullWall ? 'wall' : 'floor'} onChange={(e) => {
                  skullWallRef.current = e.target.value === 'wall';
                  setSkullWall(skullWallRef.current);
                  load(itemId);
                }}>
                  <option value="floor">地面</option>
                  <option value="wall">墙挂</option>
                </select>
                {skullWall ? (
                  <select value={skullFace} onChange={(e) => {
                    skullFaceRef.current = e.target.value;
                    setSkullFace(e.target.value);
                    load(itemId);
                  }}>
                    {['north', 'south', 'west', 'east'].map((k) => <option key={k} value={k}>{k}</option>)}
                  </select>
                ) : (
                  <select value={skullRot} onChange={(e) => {
                    skullRotRef.current = +e.target.value;
                    setSkullRot(+e.target.value);
                    load(itemId);
                  }}>
                    {Array.from({ length: 16 }, (_, k) => <option key={k} value={k}>{k * 22.5}°</option>)}
                  </select>
                )}
              </div>
            </>
          )}
          <div className="tools">
            {[['orbit', '旋转'], ['paint', '上色'], ['face', '面刷'], ['add', '加 TC'], ['erase', '删 TC'], ['pick', '取色'], ['unface', '清面']].map(([k, label]) => (
              <button key={k} className={tool === k ? 'on' : ''} disabled={(readOnly || cardMode) && k !== 'orbit'} onClick={() => setTool(k)}>{label}</button>
            ))}
          </div>
          {cardMode && <p className="dim">全分辨率资产 · 体素工具已停用</p>}
          <div className="row2">
            <input type="color" value={color} disabled={cardMode} onChange={(e) => { colorRef.current = e.target.value; setColor(e.target.value); }} />
            <span className="mono">{color}</span>
          </div>
          <div className="row2">
            <label className="chk"><input type="checkbox" checked={ao} disabled={cardMode} onChange={(e) => setAo(e.target.checked)} />体素 AO</label>
            <label className="chk"><input type="checkbox" checked={cam.ortho} onChange={(e) => { camRef.current.ortho = e.target.checked; draw(); }} />正交</label>
            <label className="chk"><input type="checkbox" checked={glint} onChange={(e) => { setGlint(e.target.checked); }} />附魔光效</label>
          </div>
          <div className="tools">
            <button onClick={() => { camRef.current = { ...camRef.current, yaw: 0, pitch: 0, ortho: true, flat: true }; draw(); }}>正视</button>
            <button onClick={() => { camRef.current = { ...camRef.current, yaw: 0.6, pitch: 0.35, ortho: false, flat: false }; draw(); }}>等轴</button>
            <button onClick={() => { camRef.current = { ...camRef.current, yaw: 0, pitch: 1.4, ortho: false, flat: false }; draw(); }}>俯视</button>
          </div>
        </section>

        <section>
          <h2>厚度（层）</h2>
          <input type="range" min={0} max={Math.max(0, (gridRef.current?.d || 1) - 1)} value={layer} disabled={cardMode} onChange={(e) => setLayer(+e.target.value)} />
          <div className="row2">
            <button onClick={thicken} disabled={cardMode}>加厚 +1</button>
            <button onClick={thin} disabled={cardMode || (gridRef.current?.d || 1) <= 1}>削薄 −1</button>
          </div>
          <div className="row2">
            <button onClick={() => mirror('x')} disabled={cardMode}>镜像 X</button>
            <button onClick={() => mirror('y')} disabled={cardMode}>镜像 Y</button>
            <button onClick={() => mirror('z')} disabled={cardMode}>镜像 Z</button>
            <button onClick={undo} disabled={cardMode || !undoRef.current.length}>撤销</button>
            <button onClick={redo} disabled={cardMode || !redoRef.current.length}>重做</button>
          </div>
        </section>

        <section>
          <h2>MCCS Only 物品</h2>
          <div className="row2">
            <button onClick={() => createBlank(16, 16, 1)}>空白 16×16</button>
            <button onClick={() => createBlank(16, 16, 16)}>空白 16³</button>
          </div>
          <div className="row2">
            <button onClick={duplicateAsNew} disabled={!stats || cardMode}>以此为基础新建</button>
          </div>
          <label className="dim">物品名（mccs:…）</label>
          <input className="name" value={name} onChange={(e) => setName(e.target.value)} spellCheck={false} />
        </section>

        <section>
          <h2>导出</h2>
          <div className="row2">
            <button onClick={() => exportPng(256)} disabled={!stats || cardMode}>图标 PNG</button>
            <button onClick={exportJson} disabled={!stats || cardMode}>.mccsitem</button>
          </div>
          <div className="row2">
            <button className="primary" onClick={() => exportPack()} disabled={!stats || cardMode}>资源包 .zip</button>
            <label className={'filebtn' + (stats ? '' : ' off')}>
              导入
              <input
                type="file"
                accept=".json,.mccsitem"
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  if (!f) return;
                  try { await importItem(f); } catch (err) { setStatus('导入失败：' + err.message); }
                  e.target.value = '';
                }}
              />
            </label>
          </div>
          <p className="dim">{stats ? `${stats.texels} 个 TC / ${stats.quads} 面 · 草稿自动存本地` : '—'}</p>
        </section>
        <section>
          <h2>作品库</h2>
          <div className="row2">
            <button onClick={saveToLibrary} disabled={!stats || cardMode}>存入库</button>
            <button onClick={() => exportAll()} disabled={!library.length}>整包 .zip</button>
          </div>
          <div className="lib">
            {library.map((rec) => (
              <button key={rec.name} className={'cell' + (rec.name === safeName(name) ? ' on' : '')} onClick={() => openFromLibrary(rec)} title={`mccs:${rec.name}`}>
                {rec.thumb ? <img src={rec.thumb} alt="" /> : <span className="ph" />}
                <b>{rec.name}</b>
                <i
                  role="button"
                  tabIndex={-1}
                  onClick={(e) => { e.stopPropagation(); removeFromLibrary(rec.name); }}
                >×</i>
              </button>
            ))}
            {!library.length && <p className="dim">还没有作品。画完点「存入库」，可以攒一包再整包导出。</p>}
          </div>
        </section>

        <section>
          <h2>层片 z={layer}</h2>
          <canvas
            ref={sliceRef}
            className="slice"
            onPointerDown={(e) => { e.currentTarget.setPointerCapture?.(e.pointerId); pushUndo(); paintSlice(e); }}
            onPointerMove={(e) => { if (e.buttons === 1) paintSlice(e); }}
          />
          <div className="row2">
            <button onClick={copyLayer}>复制层</button>
            <button onClick={pasteLayer} disabled={!sliceBuf.current}>粘贴层</button>
            <button onClick={clearLayer}>清空层</button>
          </div>
          <p className="dim">点/拖直接画当前层；「面刷」在 3D 里给单个面单独上色（草方块那种壳）。</p>
        </section>

      </aside>
    </div>
  );
}

/* 包围盒 + 悬停体素的线框 */
function overlay(g, hover, t) {
  const L = [];
  const box = (x0, y0, z0, x1, y1, z1) => {
    const p = [
      [x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1],
      [x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1],
    ];
    const e = [[0, 1], [1, 2], [2, 3], [3, 0], [4, 5], [5, 6], [6, 7], [7, 4], [0, 4], [1, 5], [2, 6], [3, 7]];
    for (const [a, b] of e) L.push(...p[a], ...p[b]);
  };
  box(0, 0, 0, g.w, g.h, g.d);
  if (hover) box(hover.x - 0.02, hover.y - 0.02, hover.z - 0.02, hover.x + 1.02, hover.y + 1.02, hover.z + 1.02);
  void t;
  return new Float32Array(L);
}
