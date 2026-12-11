/* ItemStudio 的体素渲染层：远端 ItemRenderer + catalog / voxelize / mesh / pick
 *
 *   const v = new VoxelItemView(canvas);
 *   await v.load('minecraft:grass_block');   // 方块 / 平板 / 特殊实体都走这里
 *   v.draw('preview' | 'icon');
 *   v.exportPng(128);
 *
 * 旧 createItemView 继续服务 47 个手挑物品；这一层负责方块与 ?block= 深链，
 * 两边共用同一块画布上的上下两层 canvas，互不污染 WebGL 上下文。
 */
//    GitHub@StarsailsClover
import { loadCatalog } from './catalog.js';
import { voxelizeItem, voxelizeBlock } from './voxelize.js';
import { buildMesh } from './mesh.js';
import { ItemRenderer } from './voxelRenderer.js';
import { pick } from './pick.js';
import { tintOf } from '../assets/blocks.js';

let catalogPromise = null;
export function loadVoxelCatalog() {
  if (!catalogPromise) catalogPromise = loadCatalog('/');
  return catalogPromise;
}

const KIND = {
  generated: '平板', handheld: '手持', block: '方块', select: '选择',
  special: '特殊实体', composite: '合成', condition: '条件',
  range_dispatch: '范围', other: '其他', 'block-unresolved': '未解析',
};

export class VoxelItemView {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new ItemRenderer(canvas);
    this.catalog = null;
    this.grid = null;
    this.mesh = null;
    this.stats = null;
    this.yaw = 0.72;
    this.pitch = 0.46;
    this.zoom = 1;
    this.ready = loadVoxelCatalog().then((c) => { this.catalog = c; return c; });
  }

  async load(id) {
    const c = await this.ready;
    const rec = c.items[id] || c.items[`minecraft:${id}`];
    if (!rec) return null;
    const key = c.items[id] ? id : `minecraft:${id}`;
    let grid = null;
    let note = '';
    const blockId = rec.b || key;
    const src = c.blocks[blockId] || (rec.b ? c.blocks[rec.b] : null) || (rec.f ? { faces: rec.f } : null);
    if (rec.k === 'block' || rec.b || rec.f || src?.faces) {
      if (src && src.cross) {
        grid = voxelizeItem({ ...rec, t: [src.tex] }, c.sampler);
        note = ' · 十字模型';
      } else if (src && src.faces) {
        grid = voxelizeBlock(blockId, src.faces, c.sampler, tintOf(blockId));
      }
    }
    if (!grid && (rec.k === 'generated' || rec.k === 'handheld') && rec.t?.length) {
      grid = voxelizeItem(rec, c.sampler);
    }
    if (!grid || !grid.count()) return null;
    const m = buildMesh(grid, { ao: true });
    this.renderer.setMesh(m.data);
    this.grid = grid;
    this.mesh = m.data;
    this.target = [grid.w / 2, grid.h / 2, grid.d / 2];
    this.span = Math.max(grid.w, grid.h, grid.d) + 2;
    this.stats = {
      id: key, kind: rec.k, kindLabel: KIND[rec.k] || rec.k, note,
      size: `${grid.w}×${grid.h}×${grid.d}`, quads: m.quads, texels: grid.count(),
    };
    this.draw('preview');
    return this.stats;
  }

  setCamera(patch = {}) {
    for (const k of ['yaw', 'pitch', 'zoom']) if (patch[k] != null) this[k] = patch[k];
    this.pitch = Math.max(-1.35, Math.min(1.35, this.pitch));
    this.zoom = Math.max(0.35, Math.min(4, this.zoom));
  }

  orbit(dx, dy) {
    this.yaw -= dx * 0.008;
    this.pitch = Math.max(-1.35, Math.min(1.35, this.pitch + dy * 0.008));
  }

  zoomBy(delta) {
    this.zoom = Math.max(0.35, Math.min(4, this.zoom * Math.exp(-delta * 0.0012)));
  }

  draw(mode = 'preview') {
    this.mode = mode;
    if (!this.mesh) { this.renderer.draw({ clear: true, bg: [0, 0, 0, 0] }); return; }
    const icon = mode === 'icon';
    this.renderer.draw({
      ortho: icon,
      flat: icon,
      yaw: this.yaw,
      pitch: this.pitch,
      dist: icon ? this.span * 4 : (this.span * 2.9) / this.zoom,
      span: this.span * (icon ? 2.05 : 1.02),
      target: this.target,
      bg: [0, 0, 0, 0],
    });
  }

  resize(w, h) {
    if (this.canvas.width !== w || this.canvas.height !== h) { this.canvas.width = w; this.canvas.height = h; }
    this.draw(this.mode || 'preview');
  }

  clear() {
    this.mesh = null; this.grid = null; this.stats = null;
    this.renderer.setMesh(new Float32Array(0));
    this.renderer.setLines(null);
    this.renderer.draw({ clear: true, bg: [0, 0, 0, 0] });
  }

  pickAt(sx, sy) {
    if (!this.grid || !this.renderer.vp) return null;
    const r = this.renderer.ray(sx, sy);
    return r ? pick(this.grid, r.o, r.d) : null;
  }

  async exportPng(px = 128) {
    if (!this.mesh) return null;
    const w = Math.max(8, Math.round(px));
    const c = document.createElement('canvas');
    c.width = w; c.height = w;
    const r = new ItemRenderer(c);
    r.setMesh(this.mesh);
    r.draw({
      ortho: true, flat: true, yaw: this.yaw, pitch: this.pitch,
      dist: this.span * 4, span: this.span * 2.05, target: this.target,
      bg: [0, 0, 0, 0],
    });
    const gl = r.gl;
    const buf = new Uint8Array(w * w * 4);
    gl.readPixels(0, 0, w, w, gl.RGBA, gl.UNSIGNED_BYTE, buf);
    r.dispose();
    const out = document.createElement('canvas');
    out.width = w; out.height = w;
    const g = out.getContext('2d');
    const img = g.createImageData(w, w);
    for (let y = 0; y < w; y++) {
      const src = (w - 1 - y) * w * 4;
      img.data.set(buf.subarray(src, src + w * 4), y * w * 4);
    }
    g.putImageData(img, 0, 0);
    return out.toDataURL('image/png');
  }

  dispose() {
    this.renderer.dispose();
    this.grid = null; this.mesh = null; this.stats = null;
  }
}
