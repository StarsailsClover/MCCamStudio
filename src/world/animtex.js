/* L4 贴图帧动画：原版把多帧竖着排成一张 strip，运行时按 mcmeta 的 frametime 取帧。
 * 这里不重建网格，也不改 UV：把当前帧画回图集里这块 tile，再整张图集上传。
 * 静态方块的 UV 完全不变，所以只有被采样到的动画贴图会动。
 */
//    GitHub@StarsailsClover
import { loadImage } from '../assets/blocks.js';

/* 纯函数：按 20 TPS + frametime + frames 顺序取当前帧，测试不用起 DOM */
export function animFrame(it, time) {
  const tick = Math.floor(time * 20);
  /* 有 frames 时循环长度是 frames 的条数（岩浆是 20 帧 + 反向 18 帧 = 38），
   * 不能拿 count（原图帧数 20）取模，否则后半段永远播不到。 */
  const cycle = it.frames ? it.frames.length : it.count;
  const i = Math.floor(tick / it.frametime) % cycle;
  return it.frames ? it.frames[i] : i;
}

export class AnimAtlas {
  constructor(atlas, anim, base = 'world') {
    this.anim = anim || {};
    this.base = base;
    this.canvas = document.createElement('canvas');
    this.canvas.width = atlas.naturalWidth || atlas.width;
    this.canvas.height = atlas.naturalHeight || atlas.height;
    this.g = this.canvas.getContext('2d', { willReadFrequently: false });
    this.g.imageSmoothingEnabled = false;
    this.g.drawImage(atlas, 0, 0);
    this.items = [];
    this.last = new Map();
  }

  async load() {
    const jobs = Object.entries(this.anim).map(async ([name, a]) => {
      try {
        const img = await loadImage(`${this.base}/${a.file}`);
        const fw = img.naturalWidth || img.width;
        const fh = img.naturalHeight || img.height;
        const count = a.count || Math.max(1, Math.floor(fh / fw));
        this.items.push({ name, a, img, fw, fh, count, frames: a.frames && a.frames.length ? a.frames : null, frametime: a.frametime || 1 });
      } catch { /* 缺一条动画条不影响其它贴图 */ }
    });
    await Promise.all(jobs);
    this.draw(0);
    return this;
  }

  frameOf(it, time) { return animFrame(it, time); }

  draw(time) {
    let changed = false;
    for (const it of this.items) {
      const f = this.frameOf(it, time);
      if (this.last.get(it.name) === f) continue;
      this.last.set(it.name, f);
      /* 原版动画条是竖排，每帧 fw×fw；atlas tile 可能不是 16（书是 64×32），按目标尺寸缩放 */
      this.g.clearRect(it.a.x, it.a.y, it.a.w, it.a.h);
      this.g.drawImage(it.img, 0, f * it.fw, it.fw, it.fw, it.a.x, it.a.y, it.a.w, it.a.h);
      changed = true;
    }
    return changed;
  }
}
