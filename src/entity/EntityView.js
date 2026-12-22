/* EntityStudio 的渲染内核：把远端的单页脚本拆成可挂载的类
 *   new EntityView(canvas, { mob, clip, texture })
 *   setMob / setClip / setTime / setAi / stats / dispose
 * 贴图优先走 public/entity/<kind>.png；仓库里没有这些图时回退角色皮肤，
 * 骨架、UV、片段、AI 仍然是真的，方便先把第六工作区接起来。
 */
//    GitHub@StarsailsClover
import { rigFor, HUMANOID, mapPose } from './parts.js';
import { VILLAGER_NO_HAT, BABY_VILLAGER_NO_HAT, VILLAGER_DEFAULT, villagerOverlaySpecs } from './villager.js';
import { buildRig, RIG_ROOT } from './rig.js';
import { poseAt } from './anim.js';
import { CLIPS } from './clips.js';
import { MOBS, simulate } from './ai.js';
import { TRIM_HEX, TRIM_PATTERNS, trimHex } from '../shared/trim.js';
import { backRig, backTexture, isPlayer } from './back.js';
import { HORSE_ARMOR_PARTS } from './animalParts.js';
import { presetToDoc } from './presetToDoc.js';
import { buildEntityMesh, boneBounds } from './modelMesh.js';
import { sampleDocPose } from './docAnim.js';

const VS = `#version 300 es
in vec3 aPos; in vec2 aUV; uniform mat4 uMVP; out vec2 vUV;
void main(){ vUV = aUV; gl_Position = uMVP * vec4(aPos, 1.0); }`;
const FS = `#version 300 es
precision mediump float; in vec2 vUV; out vec4 o; uniform sampler2D uTex; uniform vec4 uTint;
void main(){ vec4 c = texture(uTex, vUV); if (c.a < 0.1) discard; o = vec4(c.rgb * uTint.rgb, c.a * uTint.a); }`;

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

export const ENTITY_TEXTURES = {
  zombie: '/entity/zombie.png',
  husk: '/entity/husk.png',
  drowned: '/entity/drowned.png',
  skeleton: '/entity/skeleton.png',
  stray: '/entity/stray.png',
  wither_skeleton: '/entity/wither_skeleton.png',
  creeper: '/entity/creeper.png',
  villager: '/entity/villager.png',
  player: '/skins/character.png',
  player_slim: '/skins/character.png',
  armor_stand: '/entity/armorstand.png',
  horse: '/entity/horse_brown.png',
};

export const ENTITY_MOBS = [
  { id: 'zombie', name: '僵尸' },
  { id: 'husk', name: '尸壳' },
  { id: 'drowned', name: '溺尸' },
  { id: 'skeleton', name: '骷髅' },
  { id: 'stray', name: '流浪者' },
  { id: 'wither_skeleton', name: '凋灵骷髅' },
  { id: 'creeper', name: '苦力怕' },
  { id: 'villager', name: '村民' },
  { id: 'player', name: '玩家（粗臂）' },
  { id: 'player_slim', name: '玩家（细臂）' },
  { id: 'armor_stand', name: '盔甲架' },
  { id: 'horse', name: '马（皮革马铠）' },
];

/* 26.4 单独烘焙的外层：
 *   流浪者破布衣 / 溺尸外套 —— 同骨架外扩 0.25 texel；
 *   村民类型层（默认平原）—— 基贴图是裸露皮肤，type/plains.png 才把长袍穿回去。
 * 贴图里的透明像素就是没有东西的部分。 */
export const ENTITY_OVERLAYS = {
  stray: [{ src: '/entity/stray_overlay.png', grow: 0.25, tw: 64, th: 32 }],
  drowned: [{ src: '/entity/drowned_outer_layer.png', grow: 0.25, tw: 64, th: 64 }],
  villager: [{ src: '/entity/villager_type_plains.png', grow: 0.02, tw: 64, th: 64 }],
};

/* 26.4 equipment/humanoid 的材质；盔甲架也挂 HumanoidArmorLayer，只是骨架不同。 */
export const ARMOR_MATS = ['leather', 'chainmail', 'copper', 'diamond', 'gold', 'iron', 'netherite', 'turtle_scute'];
/* 26.4 equipment/horse_body；皮革马铠是皮革底 + 缝线 overlay。 */
export const HORSE_ARMOR_MATS = ['leather', 'copper', 'diamond', 'gold', 'iron', 'netherite'];
export const ARMOR_MOBS = new Set(['zombie', 'husk', 'drowned', 'skeleton', 'stray', 'wither_skeleton', 'player', 'player_slim', 'armor_stand']);
/* 有行为机数据的实体；盔甲架/玩家不走 AI 演示。 */
export const AI_MOBS = new Set(['zombie', 'husk', 'drowned', 'skeleton', 'stray', 'wither_skeleton', 'creeper', 'villager']);
const ARMOR_PIECES = [
  { key: 'helmet', parts: ['head', 'hat'], grow: 1, leggings: false },
  { key: 'chest', parts: ['body', 'right_arm', 'left_arm'], grow: 1, leggings: false },
  { key: 'leggings', parts: ['body', 'right_leg', 'left_leg'], grow: 0.5, leggings: true },
  { key: 'boots', parts: ['right_leg', 'left_leg'], grow: 1, leggings: false },
];
const WHITE = [1, 1, 1, 1];
const LEATHER_UNDYED = [160 / 255, 101 / 255, 64 / 255, 1];
const hexTint = (hex) => [parseInt(hex.slice(1, 3), 16) / 255, parseInt(hex.slice(3, 5), 16) / 255, parseInt(hex.slice(5, 7), 16) / 255, 1];

export class EntityView {
  constructor(canvas, { mob = 'zombie', clip = 'idle', texture = ENTITY_TEXTURES[mob] || ENTITY_TEXTURES.zombie, ai = false, yaw, pitch, dist } = {}) {
    this.canvas = canvas;
    this.gl = canvas.getContext('webgl2', { preserveDrawingBuffer: true, antialias: true, alpha: false });
    if (!this.gl) throw new Error('EntityView: WebGL2 unavailable');
    this.state = { mob, clip, time: 0, ai, tex: texture };
    this.cam = { yaw: yaw ?? Math.PI, pitch: pitch ?? -0.08, dist: dist ?? 4.0, target: [0, 0.95, 0] };
    this.texW = 64; this.texH = 64;
    this.faces = 0;
    this.vbuf = new Float32Array(42 * 30);
    this.last = performance.now();
    this.aiT = 0;
    this.clipDef = CLIPS[clip] || CLIPS.idle;
    this.gear = { mat: '', trim: '', pattern: '', dye: '#a06540' };
    /* 背部装备是独立层：不改玩家皮肤/骨架，只按 PlayerCapeModel / ElytraModel 叠几何。 */
    this.back = { item: '', cape: 'migrator', open: false };
    this.backTex = new Map();
    /* 马铠是独立装备层：默认皮革，切马时自动挂上；几何用 HORSE_ARMOR_PARTS（0.1 外扩）。 */
    this.horseArmor = 'leather';
    this.horseDye = '#a06540';
    this.horseArmorTex = new Map();
    this._horseArmorSerial = 0;
    this.villager = { ...VILLAGER_DEFAULT };
    /* B3：本体改为消费 ModelDoc（presetToDoc → modelMesh）；外层/盔甲/背部仍是独立的 legacy 层 */
    this.doc = presetToDoc(mob, { baby: false });
    this.edit = { enabled: false, selected: null };
    this.playing = true;
    this.armorMain = new Map();
    this.armorLegs = new Map();
    this.overlayMain = new Map();
    this.overlayLegs = new Map();
    this.trimTex = new Map();
    this.imgCache = new Map();
    this.overlayLayers = [];
    this._overlaySerial = 0;
    this._texSerial = 0;
    this._gearSerial = 0;
    this._initGL();
    this._bindCamera();
    this._loadTexture(texture);
    this._loadOverlays(mob);
    this._loop = this._loop.bind(this);
    this.raf = requestAnimationFrame(this._loop);
  }

  _initGL() {
    const gl = this.gl;
    const mk = (t, src) => { const s = gl.createShader(t); gl.shaderSource(s, src); gl.compileShader(s); return s; };
    const prog = gl.createProgram();
    gl.attachShader(prog, mk(gl.VERTEX_SHADER, VS));
    gl.attachShader(prog, mk(gl.FRAGMENT_SHADER, FS));
    gl.linkProgram(prog);
    this.prog = prog;
    this.uMVP = gl.getUniformLocation(prog, 'uMVP');
    this.uTint = gl.getUniformLocation(prog, 'uTint');
    this.vao = gl.createVertexArray();
    gl.bindVertexArray(this.vao);
    this.vbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 20, 0);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 20, 12);
    this.tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([110, 100, 130, 255]));
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.enable(gl.DEPTH_TEST);
  }

  _bindCamera() {
    const cv = this.canvas;
    let drag = null;
    this._down = (e) => {
      /* 编辑模式左键不动相机：留给 UI 层做选择/拖拽（右键仍可旋转视角） */
      if (this.edit.enabled && e.button === 0) return;
      drag = { x: e.clientX, y: e.clientY, button: e.button };
      cv.setPointerCapture?.(e.pointerId);
    };
    this._up = () => { drag = null; };
    this._move = (e) => {
      if (!drag) return;
      this.cam.yaw -= (e.clientX - drag.x) * 0.01;
      this.cam.pitch = Math.max(-1.2, Math.min(1.2, this.cam.pitch - (e.clientY - drag.y) * 0.01));
      drag = { x: e.clientX, y: e.clientY };
    };
    this._wheel = (e) => { e.preventDefault(); this.cam.dist = Math.max(1.6, Math.min(12, this.cam.dist + e.deltaY * 0.002)); };
    cv.addEventListener('pointerdown', this._down);
    cv.addEventListener('pointerup', this._up);
    cv.addEventListener('pointermove', this._move);
    cv.addEventListener('wheel', this._wheel, { passive: false });
  }

  _loadTexture(url, fallback = true) {
    const gl = this.gl;
    const serial = ++this._texSerial;
    const i = new Image();
    i.onload = () => {
      if (serial !== this._texSerial) return;
      this.texW = i.naturalWidth || 64;
      this.texH = i.naturalHeight || 64;
      gl.bindTexture(gl.TEXTURE_2D, this.tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, i);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      this.texOk = true;
    };
    i.onerror = () => {
      if (serial !== this._texSerial) return;
      if (fallback && url !== ENTITY_TEXTURES.player) { this._loadTexture(ENTITY_TEXTURES.player, false); return; }
      this.texOk = false;
    };
    this.texOk = undefined;
    i.src = url;
  }

  _loadImage(src) {
    if (this.imgCache.has(src)) return this.imgCache.get(src);
    const p = new Promise((res) => {
      const img = new Image();
      img.onload = () => res(img);
      img.onerror = () => res(null);
      img.src = src;
    });
    this.imgCache.set(src, p);
    return p;
  }

  _makeTexture(img) {
    const gl = this.gl;
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    return t;
  }

  _loadOverlays(mob) {
    const infos = mob === 'villager' ? villagerOverlaySpecs(this.villager) : (ENTITY_OVERLAYS[mob] || []);
    const serial = ++this._overlaySerial;
    for (const layer of this.overlayLayers) this.gl.deleteTexture(layer.tex);
    this.overlayLayers = [];
    if (!infos.length) return;
    Promise.all(infos.map((info) => this._loadImage(info.src))).then((imgs) => {
      if (serial !== this._overlaySerial) return;
      this.overlayLayers = infos
        .map((info, i) => (imgs[i] ? { info, tex: this._makeTexture(imgs[i]) } : null))
        .filter(Boolean);
    });
  }

  _tintMask(img, material, armorMat) {
    const c = document.createElement('canvas');
    c.width = img.naturalWidth; c.height = img.naturalHeight;
    const g = c.getContext('2d');
    g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, c.width, c.height);
    const pal = trimHex(material, armorMat).map((h) => [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)]);
    const levels = [224, 192, 160, 128, 96, 64, 32, 0];
    for (let i = 0; i < d.data.length; i += 4) {
      if (!d.data[i + 3]) continue;
      const v = d.data[i];
      let best = 0, bd = 1e9;
      for (let k = 0; k < levels.length; k++) {
        const dd = Math.abs(v - levels[k]);
        if (dd < bd) { bd = dd; best = k; }
      }
      d.data[i] = pal[best][0]; d.data[i + 1] = pal[best][1]; d.data[i + 2] = pal[best][2];
    }
    g.putImageData(d, 0, 0);
    return c;
  }

  async _prepareGear(g) {
    const jobs = [];
    if (g.mat) {
      if (!this.armorMain.has(g.mat)) jobs.push(this._loadImage(`/entity/armor/${g.mat}.png`).then((img) => {
        if (img) this.armorMain.set(g.mat, this._makeTexture(img));
      }));
      if (!this.armorLegs.has(g.mat)) jobs.push(this._loadImage(`/entity/armor/${g.mat}_leggings.png`).then((img) => {
        if (img) this.armorLegs.set(g.mat, this._makeTexture(img));
      }));
      if (g.mat === 'leather') {
        for (const leggings of [false, true]) {
          const map = leggings ? this.overlayLegs : this.overlayMain;
          const key = 'leather';
          if (!map.has(key)) jobs.push(this._loadImage(`/entity/armor/leather_overlay${leggings ? '_leggings' : ''}.png`).then((img) => {
            if (img) map.set(key, this._makeTexture(img));
          }));
        }
      }
    }
    if (g.mat && g.trim && g.pattern) {
      for (const leggings of [false, true]) {
        const key = `${g.pattern}__${g.trim}__${g.mat}${leggings ? '_l' : ''}`;
        if (this.trimTex.has(key)) continue;
        const src = `/entity/trim/${g.pattern}${leggings ? '_leggings' : ''}.png`;
        jobs.push(this._loadImage(src).then((img) => {
          if (img) this.trimTex.set(key, this._makeTexture(this._tintMask(img, g.trim, g.mat)));
        }));
      }
    }
    await Promise.all(jobs);
  }

  setGear(patch = {}) {
    this.gear = { ...this.gear, ...patch };
    const serial = ++this._gearSerial;
    this._prepareGear({ ...this.gear }).then(() => {
      if (serial === this._gearSerial) this._draw();
    });
    return this.gear;
  }

  /* 背部装备：披风（4 个官方样式）/ 鞘翅。贴图按 item+capeStyle 缓存，切换不重载。 */
  _backKey() {
    return this.back.item === 'cape' ? `cape:${this.back.cape}` : this.back.item;
  }

  _prepareBack() {
    const item = this.back.item;
    if (!item) return Promise.resolve();
    const key = this._backKey();
    if (this.backTex.has(key)) return Promise.resolve();
    const src = backTexture(item, this.back.cape);
    return this._loadImage(src).then((img) => {
      if (!img || this._backKey() !== key) return;
      this.backTex.set(key, this._makeTexture(img));
      this._draw();
    });
  }

  setBack(patch = {}) {
    this.back = { ...this.back, ...patch };
    this._prepareBack();
    return this.back;
  }

  /* 马铠：26.4 HorseRenderer 用 SimpleEquipmentLayer(HORSE_BODY)，模型是
   * HORSE_ARMOR 层（HorseModel + CubeDeformation 0.1）。皮革底是灰阶染色图，
   * leather_overlay 是独立缝线层；两者和本体共面，绘制时用 polygon offset 防闪烁。 */
  async _prepareHorseArmor() {
    const mat = this.horseArmor;
    if (!mat || this.state.mob !== 'horse') return;
    const jobs = [];
    if (!this.horseArmorTex.has(mat)) {
      jobs.push(this._loadImage(`/entity/horse_armor/${mat}.png`).then((img) => {
        if (img) this.horseArmorTex.set(mat, this._makeTexture(img));
      }));
    }
    if (mat === 'leather' && !this.horseArmorTex.has('leather:overlay')) {
      jobs.push(this._loadImage('/entity/horse_armor/leather_overlay.png').then((img) => {
        if (img) this.horseArmorTex.set('leather:overlay', this._makeTexture(img));
      }));
    }
    await Promise.all(jobs);
  }

  setHorseArmor(mat = '', dye) {
    this.horseArmor = HORSE_ARMOR_MATS.includes(mat) ? mat : '';
    if (this.horseArmor === 'leather' && /^#[0-9a-f]{6}$/i.test(dye || '')) this.horseDye = dye;
    const serial = ++this._horseArmorSerial;
    this._prepareHorseArmor().then(() => {
      if (serial === this._horseArmorSerial) this._draw();
    });
    return this.horseArmor;
  }

  _horseArmorFaces() {
    if (this.state.mob !== 'horse' || !this.horseArmor) return null;
    return buildRig(HORSE_ARMOR_PARTS, this._angles || {});
  }

  _drawHorseArmor() {
    if (this.state.mob !== 'horse' || !this.horseArmor) return;
    const base = this.horseArmorTex.get(this.horseArmor);
    const rig = this._horseArmorFaces();
    if (!base || !rig) return;
    const gl = this.gl;
    const tint = this.horseArmor === 'leather'
      ? (this.horseDye && this.horseDye.toLowerCase() !== '#a06540' ? hexTint(this.horseDye) : LEATHER_UNDYED)
      : WHITE;
    gl.enable(gl.POLYGON_OFFSET_FILL);
    gl.polygonOffset(-1, -1);
    this._drawMesh(rig, base, 64, 64, false, tint);
    if (this.horseArmor === 'leather') {
      const ov = this.horseArmorTex.get('leather:overlay');
      if (ov) {
        gl.polygonOffset(-2, -2);
        this._drawMesh(rig, ov, 64, 64, false);
      }
    }
    gl.disable(gl.POLYGON_OFFSET_FILL);
  }

  _backFaces(pose) {
    if (!this.back.item || !isPlayer(this.state.mob)) return null;
    return backRig(this.back.item, {
      bodyPose: pose.body,
      time: this.state.time,
      open: !!this.back.open,
    });
  }

  _drawBack(pose) {
    if (!this.back.item || !isPlayer(this.state.mob)) return;
    const tex = this.backTex.get(this._backKey());
    const r = this._backFaces(pose);
    if (!tex || !r) return;
    this._drawMesh(r.faces, tex, r.tw, r.th, false);
  }

  _mobTexture(id) {
    if (id === 'villager' && this.villager.baby) return '/entity/villager_baby.png';
    return ENTITY_TEXTURES[id] || ENTITY_TEXTURES.zombie;
  }

  _isBaby() {
    return this.state.mob === 'villager' && !!this.villager.baby;
  }

  _setDoc(doc) {
    this.doc = doc;
    this._draw();
  }

  /* 外部编辑（Entity 工作区）：更新当前编辑的 ModelDoc 并立刻重绘 */
  setDoc(doc) {
    if (!doc) return;
    this.doc = doc;
    this._draw();
  }

  setEditMode(enabled, selected = null) {
    this.edit = { enabled: !!enabled, selected: selected || this.edit?.selected || null };
  }

  setPlaying(on) {
    this.playing = !!on;
  }

  /* 模型空间点（1/16 格，y 向下）→ 画布 CSS 像素 */
  projectModelPoint(p) {
    const [mx, my, mz] = p;
    const TY = RIG_ROOT.translate[1];
    const wx = mx / 16, wy = TY - my / 16, wz = mz / 16;
    const M = this._mvp();
    const cx = M[0] * wx + M[4] * wy + M[8] * wz + M[12];
    const cy = M[1] * wx + M[5] * wy + M[9] * wz + M[13];
    const cw = M[3] * wx + M[7] * wy + M[11] * wz + M[15] || 1;
    const nx = cx / cw, ny = cy / cw;
    const r = this.canvas.getBoundingClientRect();
    return { x: (nx * 0.5 + 0.5) * r.width, y: (0.5 - ny * 0.5) * r.height, visible: cw > 0 };
  }

  /* 屏幕像素位移 → 模型空间位移（沿相机平面；UI 拖 pivot 用） */
  screenDeltaToModel(dx, dy) {
    const cv = this.canvas;
    const r = cv.getBoundingClientRect();
    const [tx, ty, tz] = this.cam.target;
    const cp = Math.cos(this.cam.pitch), sp = Math.sin(this.cam.pitch);
    const eye = [tx + this.cam.dist * cp * Math.sin(this.cam.yaw), ty + this.cam.dist * sp, tz + this.cam.dist * cp * Math.cos(this.cam.yaw)];
    const z = norm([eye[0] - tx, eye[1] - ty, eye[2] - tz]);
    const x = norm(cross([0, 1, 0], z));
    const y = cross(z, x);
    const wpp = (2 * Math.tan(0.36) * this.cam.dist) / Math.max(1, r.height);
    const wx = (dx * x[0] - dy * y[0]) * wpp;
    const wy = (dx * x[1] - dy * y[1]) * wpp;
    const wz = (dx * x[2] - dy * y[2]) * wpp;
    return [wx * 16, -wy * 16, wz * 16];
  }

  setMob(id) {
    const wasHorse = this.state.mob === 'horse';
    this.state.mob = id;
    this.doc = presetToDoc(id, { baby: false });
    this.edit = { enabled: this.edit?.enabled || false, selected: null };
    this.state.time = 0;
    this.state.tex = this._mobTexture(id);
    this._loadTexture(this.state.tex);
    this._loadOverlays(id);
    this.aiT = 0;
    if (!AI_MOBS.has(id)) { this.state.ai = false; this.aiState = ''; this.aiDist = null; }
    if (id === 'horse') {
      this.cam.target = [0, 1.05, 0];
      this.cam.dist = Math.max(this.cam.dist, 5.2);
      this._prepareHorseArmor().then(() => this._draw());
    } else if (wasHorse) {
      this.cam.target = [0, 0.95, 0];
      this.cam.dist = 4.0;
    }
    if (id !== 'horse' && this.state.clip === 'horse_walk') this.state.clip = 'idle';
    this.clipDef = CLIPS[this.state.clip] || CLIPS.idle;
  }

  /* 村民变体：type / profession / level 三层同时换，不走 setMob 的贴图重置。 */
  setVillager(patch = {}) {
    const wasBaby = !!this.villager.baby;
    this.villager = { ...this.villager, ...patch };
    if (this.state.mob === 'villager') {
      if (!!this.villager.baby !== wasBaby) {
        this._loadTexture(this._mobTexture('villager'));
        this.doc = presetToDoc('villager', { baby: !!this.villager.baby });
      }
      this._loadOverlays('villager');
    }
    return this.villager;
  }

  setClip(name) {
    const docAnim = this.doc?.animations?.find((a) => a.name === name);
    if (!CLIPS[name] && !docAnim) return;
    this.state.clip = name;
    this.clipDef = CLIPS[name] || { length: docAnim.length, parts: {} };
    this.state.time = 0;
  }

  setTime(t) {
    this.state.time = Math.max(0, Math.min(this._clipLength(), t));
  }

  _clipLength() {
    const a = this.doc?.animations?.find((x) => x.name === this.state.clip);
    return a ? a.length : (this.clipDef?.length || 1);
  }

  setAi(on) {
    this.state.ai = !!on && AI_MOBS.has(this.state.mob);
    this.aiT = 0;
    if (!this.state.ai) { this.aiState = ''; this.aiDist = null; }
  }

  /* 盔甲几何在 HUD 里也要算面数：每件盔甲是 parts.length 个盒子 × 6 面。
   * 只看贴图是否已载入，不重复 buildRig；纹饰/皮革 overlay 复用同一几何，不另计面。 */
  _armorFaceCount() {
    if (!this.gear.mat || !ARMOR_MOBS.has(this.state.mob)) return 0;
    let n = 0;
    for (const piece of ARMOR_PIECES) {
      if (piece.leggings ? this.armorLegs.has(this.gear.mat) : this.armorMain.has(this.gear.mat)) n += piece.parts.length * 6;
    }
    return n;
  }

  stats() {
    const armorFaces = this._armorFaceCount();
    const horseArmorFaces = this.state.mob === 'horse' && this.horseArmor
      ? HORSE_ARMOR_PARTS.reduce((n, p) => n + (p.boxes?.length || 1), 0) * 6 : 0;
    return {
      mob: this.state.mob, clip: this.state.clip, time: +this.state.time.toFixed(2),
      length: +this._clipLength().toFixed(3), faces: this.faces + armorFaces + horseArmorFaces, baseFaces: this.faces, armorFaces,
      docName: this.doc?.name || '', docBones: (this.doc?.outliner || []).length, docCubes: (this.doc?.elements || []).length,
      docAnimations: (this.doc?.animations || []).map((a) => a.name),
      texOk: !!this.texOk, texW: this.texW, texH: this.texH,
      ai: this.state.ai, aiState: this.aiState || '', aiDist: this.aiDist ?? null,
      angles: this._angles || {},
      gear: { ...this.gear }, back: { ...this.back }, backFaces: (this._backFaces(this._angles || {})?.faces.length || 0),
      canBack: isPlayer(this.state.mob), canArmor: ARMOR_MOBS.has(this.state.mob),
      canHorseArmor: this.state.mob === 'horse', horseArmor: this.horseArmor, horseDye: this.horseDye, horseArmorFaces,
      villager: { ...this.villager },
    };
  }

  _mvp() {
    const cv = this.canvas;
    const [tx, ty, tz] = this.cam.target;
    const cp = Math.cos(this.cam.pitch), sp = Math.sin(this.cam.pitch);
    const eye = [tx + this.cam.dist * cp * Math.sin(this.cam.yaw), ty + this.cam.dist * sp, tz + this.cam.dist * cp * Math.cos(this.cam.yaw)];
    const z = norm([eye[0] - tx, eye[1] - ty, eye[2] - tz]);
    const x = norm(cross([0, 1, 0], z));
    const y = cross(z, x);
    const V = new Float32Array([x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0,
      -dot(x, eye), -dot(y, eye), -dot(z, eye), 1]);
    const asp = cv.width / cv.height, f = 1 / Math.tan(0.36), n = 0.05, ff = 100;
    const P = new Float32Array([f / asp, 0, 0, 0, 0, f, 0, 0, 0, 0, (ff + n) / (n - ff), -1, 0, 0, 2 * ff * n / (n - ff), 0]);
    const M = new Float32Array(16);
    for (let c = 0; c < 4; c++)
      for (let r = 0; r < 4; r++)
        M[c * 4 + r] = P[r] * V[c * 4] + P[4 + r] * V[c * 4 + 1] + P[8 + r] * V[c * 4 + 2] + P[12 + r] * V[c * 4 + 3];
    return M;
  }

  _packFaces(rig, tw, th) {
    if (this.vbuf.length < rig.length * 30) this.vbuf = new Float32Array(rig.length * 30);
    const data = this.vbuf;
    const S = RIG_ROOT.scale, TY = RIG_ROOT.translate[1];
    let o = 0;
    for (const f of rig) {
      const [u0, v0, u1, v1] = f.uv;
      const cs = f.corners;
      const xs = cs.map((c) => c[0]), ys = cs.map((c) => c[1]), zs = cs.map((c) => c[2]);
      const mnx = Math.min(...xs), mxx = Math.max(...xs);
      const mny = Math.min(...ys), mxy = Math.max(...ys);
      const mnz = Math.min(...zs), mxz = Math.max(...zs);
      const uvOf = (c) => {
        const [x, y, z] = c;
        let un = 0, vn = (y - mny) / (mxy - mny || 1);
        switch (f.dir) {
          case 'north': un = (mxx - x) / (mxx - mnx || 1); break;
          case 'south': un = (x - mnx) / (mxx - mnx || 1); break;
          case 'east': un = (z - mnz) / (mxz - mnz || 1); break;
          case 'west': un = (mxz - z) / (mxz - mnz || 1); break;
          case 'up': un = (x - mnx) / (mxx - mnx || 1); vn = (z - mnz) / (mxz - mnz || 1); break;
          case 'down': un = (x - mnx) / (mxx - mnx || 1); vn = (mxz - z) / (mxz - mnz || 1); break;
        }
        return [u0 + un * (u1 - u0), v0 + vn * (v1 - v0)].map((v, i) => (i ? v / th : v / tw));
      };
      const q = f.uvs ? f.uvs.map(([u, v]) => [u / tw, v / th]) : cs.map(uvOf);
      for (const k of [0, 1, 2, 0, 2, 3]) {
        const c = cs[k];
        data[o++] = c[0] * S; data[o++] = TY - c[1] * S; data[o++] = c[2] * S;
        data[o++] = q[k][0]; data[o++] = q[k][1];
      }
    }
    return data.subarray(0, o);
  }

  _bindVbo(data) {
    const gl = this.gl;
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
  }

  _upload(pose) {
    /* B3：本体网格来自 ModelDoc 动画采样（与旧 buildRig 逐顶点等价，见 entity-model-test） */
    const docPose = this.doc ? sampleDocPose(this.doc, this.state.clip, this.state.time) : {};
    const rig = this.doc ? buildEntityMesh(this.doc, docPose) : buildRig(rigFor(this.state.mob, { baby: this._isBaby() }), mapPose(this.state.mob, pose));
    this._bindVbo(this._packFaces(rig, this.texW, this.texH));
    this.faces = rig.length;
    return rig.length * 6;
  }

  /* 外层衣物：同骨架、盒体外扩，UV 仍按原始盒展开，避免贴图被拉伸。
   * 26.4 的 StrayClothingLayer / DrownedOuterLayer 都是 0.25 texel。 */
  _growPart(p, grow) {
    const growOne = (b) => {
      if (!b.box) return b;
      const [x, y, z, w, h, d] = b.box;
      return { ...b, box: [x - grow, y - grow, z - grow, w + grow * 2, h + grow * 2, d + grow * 2], uv: b.uv || { w, h, d } };
    };
    return { ...p, boxes: p.boxes ? p.boxes.map(growOne) : [growOne({ tex: p.tex, box: p.box })] };
  }

  _overlayFaces(pose, info) {
    const baby = this._isBaby();
    const base = info.noHat && this.state.mob === 'villager'
      ? (baby ? BABY_VILLAGER_NO_HAT : VILLAGER_NO_HAT)
      : rigFor(this.state.mob, { baby });
    const parts = base.map((p) => this._growPart(p, info.grow));
    return buildRig(parts, mapPose(this.state.mob, pose));
  }

  /* 盔甲：只放大几何，UV 仍按原 8×12×4 的展开盒取图；纹饰再外扩 0.2 texel 防共面。
   * 盔甲架用的是 HumanoidArmorModel 的盒子，但头枢轴 y=1、腿枢轴 y=11。 */
  _armorFaces(piece, pose, extra = 0) {
    const stand = this.state.mob === 'armor_stand';
    const parts = HUMANOID.filter((p) => piece.parts.includes(p.name)).map((p) => {
      const g = piece.grow + (p.name === 'hat' ? 0.5 : 0) + extra;
      const [x, y, z, w, h, d] = p.box;
      let pose2 = p.pose;
      if (stand && (p.name === 'head' || p.name === 'hat')) pose2 = [0, 1, 0];
      if (stand && (p.name === 'right_leg' || p.name === 'left_leg')) pose2 = [p.name === 'left_leg' ? 1.9 : -1.9, 11, 0];
      return {
        ...p,
        pose: pose2,
        box: [x - g, y - g, z - g, w + g * 2, h + g * 2, d + g * 2],
        uvBox: { x, y, z, w, h, d },
      };
    });
    return buildRig(parts, pose);
  }

  _drawMesh(rig, texture, tw, th, blend, tint = WHITE) {
    const gl = this.gl;
    this._bindVbo(this._packFaces(rig, tw, th));
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.uniform4f(this.uTint, tint[0], tint[1], tint[2], tint[3]);
    if (blend) { gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); }
    gl.drawArrays(gl.TRIANGLES, 0, rig.length * 6);
    if (blend) gl.disable(gl.BLEND);
  }

  _drawGear(pose) {
    const g = this.gear;
    if (!g.mat || !ARMOR_MOBS.has(this.state.mob)) return;
    for (const piece of ARMOR_PIECES) {
      const tex = piece.leggings ? this.armorLegs.get(g.mat) : this.armorMain.get(g.mat);
      if (!tex) continue;
      const pieced = piece.leggings || piece.key === 'boots' ? -0.1 : 0;
      const tint = g.mat === 'leather' ? (g.dye && g.dye !== '#a06540' ? hexTint(g.dye) : LEATHER_UNDYED) : WHITE;
      this._drawMesh(this._armorFaces(piece, pose, pieced), tex, 64, 32, false, tint);
      if (g.mat === 'leather') {
        const ov = piece.leggings ? this.overlayLegs.get('leather') : this.overlayMain.get('leather');
        if (ov) this._drawMesh(this._armorFaces(piece, pose, pieced), ov, 64, 32, false);
      }
      if (g.trim && g.pattern) {
        const tt = this.trimTex.get(`${g.pattern}__${g.trim}__${g.mat}${piece.leggings ? '_l' : ''}`);
        if (tt) this._drawMesh(this._armorFaces(piece, pose, 0.2), tt, 64, 32, true);
      }
    }
  }

  _draw() {
    const gl = this.gl, cv = this.canvas;
    const w = Math.max(1, Math.round(cv.clientWidth * (window.devicePixelRatio || 1)));
    const h = Math.max(1, Math.round(cv.clientHeight * (window.devicePixelRatio || 1)));
    if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
    const pose = poseAt(this.clipDef, this.state.time);
    this._angles = pose;
    const n = this._upload(pose);
    gl.useProgram(this.prog);
    gl.uniformMatrix4fv(this.uMVP, false, this._mvp());
    gl.viewport(0, 0, cv.width, cv.height);
    gl.clearColor(0.075, 0.085, 0.105, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.uniform4f(this.uTint, 1, 1, 1, 1);
    gl.drawArrays(gl.TRIANGLES, 0, n);
    for (const layer of this.overlayLayers) {
      const ov = this._overlayFaces(pose, layer.info);
      this._drawMesh(ov, layer.tex, layer.info.tw, layer.info.th, false);
    }
    this._drawGear(pose);
    this._drawHorseArmor();
    this._drawBack(pose);
  }

  _loop(now) {
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    if (this.state.ai && AI_MOBS.has(this.state.mob)) {
      this.aiT += dt;
      const base = MOBS[this.state.mob] || MOBS.zombie;
      const r = simulate(base, this.aiT % 24);
      this.aiState = r.state; this.aiDist = r.dist;
      this.state.clip = CLIPS[r.clip] ? r.clip : 'idle';
      this.clipDef = CLIPS[this.state.clip];
      this.state.time = r.time % this.clipDef.length;
    } else if (!this.playing) {
      this.state.time = Math.min(this._clipLength(), Math.max(0, this.state.time));
    } else if (this.state.time >= this._clipLength()) {
      this.state.time = 0;
    } else {
      this.state.time = Math.min(this._clipLength(), this.state.time + dt);
    }
    this._draw();
    this.raf = requestAnimationFrame(this._loop);
  }

  dispose() {
    cancelAnimationFrame(this.raf);
    const cv = this.canvas;
    cv.removeEventListener('pointerdown', this._down);
    cv.removeEventListener('pointerup', this._up);
    cv.removeEventListener('pointermove', this._move);
    cv.removeEventListener('wheel', this._wheel);
    const extra = new Set([...this.armorMain.values(), ...this.armorLegs.values(), ...this.overlayMain.values(), ...this.overlayLegs.values(), ...this.trimTex.values(), ...this.backTex.values(), ...this.horseArmorTex.values()]);
    for (const t of extra) this.gl.deleteTexture(t);
    for (const layer of this.overlayLayers) this.gl.deleteTexture(layer.tex);
    this.gl.deleteTexture(this.tex);
    this.gl.deleteBuffer(this.vbo);
    this.gl.deleteVertexArray(this.vao);
  }
}
