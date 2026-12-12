/* HUDStudio · 原版 GUI 资产浏览器
 *
 * 资产真源是 public/hud/assets.json（scripts/bake-hud.mjs 从 26.4 client.jar 抽出）。
 * 本组件只做索引、整数倍像素预览和快捷栏组合，不接管玩法状态。
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AreaHeader } from './AreaTree.jsx';
import { HUD_ASSETS } from '../hud/catalog.js';
import { CONTAINER_IDS, containerSize, inventoryLayout, containerLayout, bundleTooltipLayout } from '../hud/layout.js';
import { loadHudAssets, H2_ASSETS, H3_ASSETS, H4_ASSETS } from '../hud/assets.js';
import { drawWidgetShowcase } from '../hud/widgets.js';
import { drawHud, drawBundleTooltip, drawTooltip, drawActivePlayersTooltip } from '../hud/draw.js';
import { itemNameLine, enchantmentLine, effectLine, whenAppliedLine, attributeLine, emptyLine } from '../hud/text.js';
import { itemIcon } from '../world/icons.js';
import { buildHudCompose, buildHudDefinition } from '../hud/compose.js';
import { buildHudPack, downloadBytes } from '../hud/pack.js';
import CreativeInventory from './CreativeInventory.jsx';
import {
  Check, Copy, Download, FileText, Gauge, Grid3x3, Image as ImageIcon, Layers, Maximize2, Package, Search, SlidersHorizontal, ZoomIn,
} from './icons.jsx';

const LAYOUT_LABELS = {
  chest_1: '箱子 1 行', chest_2: '箱子 2 行', chest_3: '箱子 3 行',
  chest_4: '箱子 4 行', chest_5: '箱子 5 行', chest_6: '箱子 6 行',
  dropper: '投掷器', merchant: '村民交易',
};

const CATS = [
  { id: 'hud', name: 'HUD', hint: '快捷栏 / 状态 / 准星' },
  { id: 'container', name: '容器', hint: '物品栏 / 箱子 / 工作台' },
  { id: 'widget', name: '控件', hint: '按钮 / 输入框 / 滑块 / 图标' },
  { id: 'misc', name: '其他', hint: '标题 / 进度 / 杂项' },
  { id: 'effect', name: '效果', hint: '状态效果图标' },
];

const catOf = (a) => {
  const p = a.path;
  if (a.kind === 'effect' || /\/mob_effect\//.test(p)) return 'effect';
  if (/\/sprites\/hud\//.test(p)) return 'hud';
  if (/\/container\//.test(p) || /\/sprites\/container\//.test(p)) return 'container';
  if (/\/sprites\/(widget|icon|toast|recipe_book|advancements)\//.test(p)) return 'widget';
  return 'misc';
};

const base = (p) => p.split('/').pop().replace(/\.png$/, '');
const EFFECT_NAMES = {
  absorption: '伤害吸收', bad_omen: '不祥之兆', blindness: '失明', breath_of_the_nautilus: '鹦鹉螺之息',
  conduit_power: '潮涌能量', darkness: '黑暗', dolphins_grace: '海豚的恩惠', fire_resistance: '抗火',
  freezing: '冻结', glowing: '发光', haste: '急迫', health_boost: '生命提升', hero_of_the_village: '村庄英雄',
  hunger: '饥饿', infested: '寄生', instant_damage: '瞬间伤害', instant_health: '瞬间治疗', invisibility: '隐身',
  jump_boost: '跳跃提升', levitation: '飘浮', luck: '幸运', mining_fatigue: '挖掘疲劳', nausea: '反胃',
  night_vision: '夜视', oozing: '渗浆', poison: '中毒', raid_omen: '袭击之兆', regeneration: '生命恢复',
  resistance: '抗性提升', saturation: '饱和', slow_falling: '缓降', slowness: '缓慢', speed: '迅捷',
  strength: '力量', trial_omen: '试炼之兆', unluck: '霉运', water_breathing: '水下呼吸', weakness: '虚弱',
  weaving: '织网', wind_charged: '蓄风', wither: '凋零',
};
const label = (a) => a.nice || (a.kind === 'effect' ? EFFECT_NAMES[base(a.path)] : null) || base(a.path).replace(/_/g, ' ');

/* catalog.js 里有 29 条人工命名；按 jar 内 source 对齐到全量 manifest。 */
const CURATED = new Map(HUD_ASSETS.map((a) => [a.source.replace(/（.*$/, ''), a]));
const curatedOf = (a) => CURATED.get(a.source.replace(/^assets\/minecraft\//, '')) || null;
const upstreamPath = (a) => {
  const src = a.source.replace(/（.*$/, '').replace(/^textures\//, '');
  return `hud/gui/${src.replace(/^gui\//, '')}`;
};

const FALLBACK = HUD_ASSETS.map((a) => ({
  id: a.id,
  kind: a.cat,
  path: upstreamPath(a),
  source: `assets/minecraft/${a.source.replace(/（.*$/, '')}`,
  size: [a.w, a.h],
  meta: null,
}));

const px = (n) => `${n}px`;

function Checker({ children, mode = 'checker' }) {
  return <div className={`hud-canvas hud-bg-${mode}`}>{children}</div>;
}

let statusAssetsPromise = null;
function statusAssets() {
  if (!statusAssetsPromise) {
    statusAssetsPromise = loadHudAssets().then((a) => a.preload([...H2_ASSETS, ...H3_ASSETS]));
  }
  return statusAssetsPromise;
}

/* 快捷栏 + 状态条直接走 drawHud()：护甲 / 吸收 / 氧气 / 中毒 / 凋零 /
 * 冻结 / 硬核心形都由 H3 绘制层决定，UI 只把样例 state 传进去。
 * 裁到 320×240 底部 182×52，避免整张画布在右栏里缩得太小。 */
function HotbarComposite({ health, absorption, armor, food, air, xp, selectedSlot, effect }) {
  const ref = useRef(null);
  const [state, setState] = useState('loading');
  useEffect(() => {
    let alive = true;
    statusAssets().then((assets) => {
      if (!alive || !ref.current) return;
      const cv = ref.current;
      cv.width = 182;
      cv.height = 52;
      const ctx = cv.getContext('2d');
      ctx.clearRect(0, 0, 182, 52);
      ctx.imageSmoothingEnabled = false;
      ctx.save();
      ctx.translate(-69, -188);
      drawHud(ctx, {
        assets, guiWidth: 320, guiHeight: 240,
        health, absorption, armor, food,
        airSupply: air, maxAir: 300,
        xpProgress: xp, xpLevel: 7,
        selectedSlot,
        poison: effect === 'poison',
        wither: effect === 'wither',
        frozen: effect === 'frozen',
        hardcore: effect === 'hardcore',
      });
      ctx.restore();
      setState('ready');
    }).catch((e) => {
      statusAssetsPromise = null;
      if (alive) setState(`error: ${e?.message || e}`);
    });
    return () => { alive = false; };
  }, [health, absorption, armor, food, air, xp, selectedSlot, effect]);
  return (
    <div className="hud-compose">
      <canvas ref={ref} className="hud-status-canvas" width={182} height={52} aria-label="快捷栏与状态条组合预览" />
      {state !== 'ready' ? <span className="hud-compose-state">{state === 'loading' ? '绘制状态条…' : state}</span> : null}
      <div className="hud-compose-hint">
        9 格快捷栏 · {Math.round(health / 2)}/10 心 · 护甲 {armor}/20 · 吸收 {Math.round(absorption / 2)} 心 · 氧气 {air}/300 · 饥饿 {Math.round(food / 2)}/10 · 经验 {Math.round(xp * 100)}%
      </div>
    </div>
  );
}


/* H4.7 的真实文本样例；行模型来自 hud/text.js，样式由 drawTooltip 按 26.4
 * 的 rarity / enchantment / potion 规则绘制，不在 DOM 里另写一套近似字色。 */
const TOOLTIP_SAMPLES = {
  plain: {
    title: 'Enchanted Golden Apple',
    lines: [
      'When eaten, grants Resistance,',
      'Fire Resistance, Regeneration,',
      'Absorption and Night Vision.',
      '',
    ],
  },
  enchanted: {
    title: itemNameLine('Excalibur', { rarity: 'epic', custom: true }),
    lines: [
      enchantmentLine('Sharpness', 5, { maxLevel: 5 }),
      enchantmentLine('Unbreaking', 3, { maxLevel: 3 }),
      enchantmentLine('Mending', 1, { maxLevel: 1 }),
      enchantmentLine('Curse of Vanishing', 1, { maxLevel: 1, curse: true }),
    ],
  },
  potion: {
    title: itemNameLine('Potion of Strength'),
    lines: [
      effectLine('Strength (3:00)', 'beneficial'),
      emptyLine(),
      whenAppliedLine(),
      attributeLine('+3 Attack Damage'),
    ],
  },
};

const ACTIVE_PLAYER_SAMPLES = [
  { name: 'Alex', skin: './skins/character.png' },
  { name: 'Steve', skin: './skins/default.png' },
  { name: 'Noor', skin: './skins/test_a.png' },
];

let previewSkinsPromise = null;
function previewSkins() {
  if (!previewSkinsPromise) {
    const load = (src) => new Promise((resolve) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = src;
    });
    previewSkinsPromise = Promise.all([...new Set(ACTIVE_PLAYER_SAMPLES.map((p) => p.skin))].map(load));
  }
  return previewSkinsPromise;
}

/* 480×320、不裁切的整层画布：坐标直接交给上游 layout/draw，缩放交给 CSS。
 * 这样 H4.6/H4.7 的位置、九宫格和字色都与 hud.html?mode=overlays 同源。 */
function OverlayLayerPreview({ kind }) {
  const ref = useRef(null);
  const [state, setState] = useState('loading');
  useEffect(() => {
    let alive = true;
    const skins = kind === 'activeplayers';
    const fonts = typeof document !== 'undefined' && document.fonts ? document.fonts.ready : Promise.resolve();
    Promise.all([widgetAssets(), fonts, skins ? previewSkins() : Promise.resolve([])])
      .then(([assets, , loadedSkins]) => {
        if (!alive || !ref.current) return;
        const cv = ref.current;
        cv.width = 480;
        cv.height = 320;
        const full = cv.getContext('2d');
        full.clearRect(0, 0, 480, 320);
        full.imageSmoothingEnabled = false;
        const paint = (ctx) => {
          if (kind === 'activeplayers') {
            const bySrc = new Map([...new Set(ACTIVE_PLAYER_SAMPLES.map((p) => p.skin))]
              .map((src, i) => [src, loadedSkins[i]]));
            return drawActivePlayersTooltip(ctx, {
              assets, guiWidth: 480, guiHeight: 320, mouseX: 168, mouseY: 92,
              players: ACTIVE_PLAYER_SAMPLES.map((p) => ({ name: p.name, skin: bySrc.get(p.skin) })),
            });
          }
          const sample = TOOLTIP_SAMPLES[kind] || TOOLTIP_SAMPLES.plain;
          return drawTooltip(ctx, {
            assets, guiWidth: 480, guiHeight: 320,
            mouseX: 168, mouseY: kind === 'enchanted' ? 78 : 92,
            title: sample.title, lines: sample.lines, extraAfterTitle: true,
          });
        };
        /* 先整层画一次拿到 26.4 的背景框，再裁到框内放大；框的位置仍由
         * tooltipLayout 决定，右栏只负责把这一块显示到可读尺寸。 */
        const laid = paint(full);
        const box = laid?.background;
        if (box) {
          cv.width = Math.max(1, Math.ceil(box.w));
          cv.height = Math.max(1, Math.ceil(box.h));
          const ctx = cv.getContext('2d');
          ctx.translate(-box.x, -box.y);
          ctx.imageSmoothingEnabled = false;
          paint(ctx);
        }
        setState('ready');
      })
      .catch((e) => { if (alive) setState(`error: ${e?.message || e}`); });
    return () => { alive = false; };
  }, [kind]);
  return (
    <>
      <canvas
        ref={ref}
        className={`hud-ov-layer-canvas ${kind === 'activeplayers' ? 'hud-ov-activeplayers-canvas' : 'hud-ov-tooltip-canvas'} hud-ov-${kind}-canvas`}
        aria-label={kind === 'activeplayers' ? '活跃玩家工具提示预览' : '26.4 工具提示文本预览'}
      />
      {state !== 'ready' ? <span className="hud-ov-layer-state">{state === 'loading' ? '绘制叠层…' : state}</span> : null}
    </>
  );
}


/* 全屏叠层：Boss 条 / 状态效果 / Toast / 定位条都用 26.4 jar 内的真实 sprite 拼，
 * 不是另画一套“概念图”。坐标按原版 GUI 习惯：Boss 居中偏上、效果列右对齐、Toast 右上、定位条底部居中。 */
function HudOverlayPreview({ ov, tooltipKind }) {
  const HUD = './hud/gui/sprites';
  return (
    <div className="hud-overlay-demo" aria-label="HUD 全屏叠层预览">
      <div className="hud-ov-sky" />
      {ov.boss ? (
        <div className="hud-ov-boss">
          <span className="hud-ov-boss-name">末影龙</span>
          <span className="hud-ov-boss-bar">
            <img src={`${HUD}/boss_bar/red_background.png`} alt="" draggable={false} />
            <i style={{ width: '63%' }}><img src={`${HUD}/boss_bar/red_progress.png`} alt="" draggable={false} /></i>
          </span>
        </div>
      ) : null}
      {ov.effects ? (
        <div className="hud-ov-effects">
          <span className="hud-ov-effect"><img src={`${HUD}/hud/effect_background.png`} alt="" draggable={false} /><img className="hud-ov-effect-icon" src="./hud/mob_effect/speed.png" alt="" draggable={false} /></span>
          <span className="hud-ov-effect"><img src={`${HUD}/hud/effect_background.png`} alt="" draggable={false} /><img className="hud-ov-effect-icon" src="./hud/mob_effect/regeneration.png" alt="" draggable={false} /></span>
          <span className="hud-ov-effect-txt">迅捷 II · 1:32<br />生命恢复 I · 0:18</span>
        </div>
      ) : null}
      {ov.toast ? (
        <div className="hud-ov-toast">
          <img className="hud-ov-toast-bg" src={`${HUD}/toast/tutorial.png`} alt="" draggable={false} />
          <img className="hud-ov-toast-icon" src={`${HUD}/toast/recipe_book.png`} alt="" draggable={false} />
          <span className="hud-ov-toast-txt"><b>新的配方</b><em>工作台配方已解锁</em></span>
        </div>
      ) : null}
      {ov.locator ? (
        <div className="hud-ov-locator">
          <span className="hud-ov-locator-bg" style={{ backgroundImage: `url(${HUD}/hud/locator_bar_background.png)` }} />
          <img className="hud-ov-dot" style={{ left: 58 }} src={`${HUD}/hud/locator_bar_dot/default_0.png`} alt="" draggable={false} />
          <img className="hud-ov-dot" style={{ left: 104 }} src={`${HUD}/hud/locator_bar_dot/default_1.png`} alt="" draggable={false} />
          <img className="hud-ov-arrow" src={`${HUD}/hud/locator_bar_arrow_up.png`} alt="" draggable={false} />
        </div>
      ) : null}
      {ov.tooltip ? <OverlayLayerPreview kind={tooltipKind} /> : null}
      {ov.active ? <OverlayLayerPreview kind="activeplayers" /> : null}
      {ov.bundle ? <BundleTooltipPreview /> : null}
      {ov.players ? (
        <div className="hud-ov-players">
          {[['Steve', 20, 'character.png', '', 'ping_5'], ['Alex', 15, 'character.png', 'alt', 'ping_4'], ['Herobrine', 7, 'default.png', 'alt2', 'ping_unknown']].map(([name, hp, skin, faceClass, ping]) => (
            <span className="hud-ov-player" key={name}>
              <i className={`hud-ov-face ${faceClass}`} style={{ backgroundImage: `url(./skins/${skin})` }} />
              <span className="hud-ov-player-main">
                <b>{name}</b>
                <span className="hud-ov-hp">
                  {Array.from({ length: 10 }).map((_, i) => {
                    const left = Math.max(0, Math.min(20, hp) - i * 2);
                    const state = left >= 2 ? 'full' : left === 1 ? 'half' : 'container';
                    return <img key={i} src={`${HUD}/hud/heart/${state}.png`} alt="" draggable={false} />;
                  })}
                </span>
              </span>
              <img src={`${HUD}/icon/${ping}.png`} alt="" />
            </span>
          ))}
        </div>
      ) : null}
      {ov.jump ? (
        <div className="hud-ov-jump">
          <img src={`${HUD}/hud/jump_bar_background.png`} alt="" draggable={false} />
          <i style={{ width: '57%' }}><img src={`${HUD}/hud/jump_bar_progress.png`} alt="" draggable={false} /></i>
        </div>
      ) : null}
      {ov.spectator ? (
        <div className="hud-ov-spectator">
          <img className="hud-ov-sp-hotbar" src={`${HUD}/hud/hotbar.png`} alt="" draggable={false} />
          <img className="hud-ov-sp-sel" src={`${HUD}/hud/hotbar_selection.png`} alt="" draggable={false} />
          <img className="hud-ov-sp-icon" style={{ left: 4 }} src={`${HUD}/spectator/teleport_to_player.png`} alt="" draggable={false} />
          <img className="hud-ov-sp-icon" style={{ left: 24 }} src={`${HUD}/spectator/teleport_to_team.png`} alt="" draggable={false} />
          <img className="hud-ov-sp-icon" style={{ left: 44 }} src={`${HUD}/spectator/scroll_left.png`} alt="" draggable={false} />
          <img className="hud-ov-sp-icon" style={{ left: 64 }} src={`${HUD}/spectator/scroll_right.png`} alt="" draggable={false} />
          <span className="hud-ov-sp-label">传送至玩家</span>
        </div>
      ) : null}
      <span className="hud-ov-scaletag mono">HUD 叠层预览 · 非玩法状态</span>
    </div>
  );
}


function ContainerImage({ asset, layout, screenKey, scale }) {
  const ref = useRef(null);
  useEffect(() => {
    const cv = ref.current;
    if (!cv) return undefined;
    let alive = true;
    const img = new Image();
    img.onload = () => {
      if (!alive) return;
      cv.width = layout.w * scale;
      cv.height = layout.h * scale;
      const g = cv.getContext('2d');
      g.imageSmoothingEnabled = false;
      g.clearRect(0, 0, cv.width, cv.height);
      if (screenKey.startsWith('chest_') && screenKey !== 'chest_6') {
        /* generic_54 是 6 行整图；少于 6 行时按 Screen 两段 blit，不能直接裁整图。 */
        const topH = layout.rows * 18 + 17;
        const bottomH = layout.h - topH;
        g.drawImage(img, 0, 0, layout.w, topH, 0, 0, layout.w * scale, topH * scale);
        g.drawImage(img, 0, 126, layout.w, bottomH, 0, topH * scale, layout.w * scale, bottomH * scale);
      } else {
        g.drawImage(img, 0, 0, layout.w, layout.h, 0, 0, layout.w * scale, layout.h * scale);
      }
    };
    img.src = `./${asset.path}`;
    return () => { alive = false; };
  }, [asset.path, layout.w, layout.h, layout.rows, screenKey, scale]);
  return <canvas ref={ref} className="hud-container-canvas" />;
}

function NineSlice({ asset, w, h, border }) {
  const ref = useRef(null);
  useEffect(() => {
    const cv = ref.current;
    if (!cv || !asset) return undefined;
    let alive = true;
    const img = new Image();
    img.onload = () => {
      if (!alive) return;
      const S = 2;
      const b = typeof border === 'number'
        ? { left: border, top: border, right: border, bottom: border }
        : (border || { left: 0, top: 0, right: 0, bottom: 0 });
      const W = w * S, H = h * S;
      cv.width = W; cv.height = H;
      const g = cv.getContext('2d');
      g.imageSmoothingEnabled = false;
      g.clearRect(0, 0, W, H);
      const sw = img.naturalWidth, sh = img.naturalHeight;
      const left = Math.min(b.left || 0, Math.floor(w / 2));
      const right = Math.min(b.right || 0, Math.floor(w / 2));
      const top = Math.min(b.top || 0, Math.floor(h / 2));
      const bottom = Math.min(b.bottom || 0, Math.floor(h / 2));
      const xs = [0, left, sw - right, sw];
      const ys = [0, top, sh - bottom, sh];
      const dxs = [0, left * S, (w - right) * S, W];
      const dys = [0, top * S, (h - bottom) * S, H];
      for (let row = 0; row < 3; row++) {
        for (let col = 0; col < 3; col++) {
          const sx = xs[col], sy = ys[row], sWidth = xs[col + 1] - sx, sHeight = ys[row + 1] - sy;
          const dx = dxs[col], dy = dys[row], dWidth = dxs[col + 1] - dx, dHeight = dys[row + 1] - dy;
          if (sWidth > 0 && sHeight > 0 && dWidth > 0 && dHeight > 0) {
            g.drawImage(img, sx, sy, sWidth, sHeight, dx, dy, dWidth, dHeight);
          }
        }
      }
    };
    img.src = `./${asset.path}`;
    return () => { alive = false; };
  }, [asset, w, h, border]);
  return <canvas ref={ref} className="hud-nine" />;
}

function AnimatedAsset({ asset, scale }) {
  const ref = useRef(null);
  useEffect(() => {
    const cv = ref.current;
    if (!cv) return undefined;
    const anim = asset.meta?.animation;
    const frames = anim?.frames?.length ? anim.frames : [{ index: 0, time: 1 }];
    const frameH = anim?.height || Math.max(1, Math.floor(asset.size[1] / frames.length));
    cv.width = asset.size[0] * scale;
    cv.height = frameH * scale;
    const img = new Image();
    let raf = 0;
    let i = 0;
    let acc = 0;
    let last = 0;
    const draw = () => {
      const g = cv.getContext('2d');
      g.imageSmoothingEnabled = false;
      g.clearRect(0, 0, cv.width, cv.height);
      const frame = frames[i] || frames[0];
      const sy = (frame.index ?? 0) * frameH;
      g.drawImage(img, 0, sy, asset.size[0], frameH, 0, 0, cv.width, cv.height);
    };
    const loop = (now) => {
      if (!last) last = now;
      acc += now - last;
      last = now;
      const wait = Math.max(1, frames[i]?.time || 1) * 50;
      if (acc >= wait) {
        acc %= wait;
        i = (i + 1) % frames.length;
        draw();
      }
      raf = requestAnimationFrame(loop);
    };
    img.onload = () => {
      draw();
      raf = requestAnimationFrame(loop);
    };
    img.src = `./${asset.path}`;
    return () => { cancelAnimationFrame(raf); img.onload = null; };
  }, [asset.path, asset.size, asset.meta, scale]);
  return <canvas ref={ref} className="hud-anim" />;
}

let widgetAssetsPromise = null;
function widgetAssets() {
  if (!widgetAssetsPromise) widgetAssetsPromise = loadHudAssets().then((a) => a.preload(H4_ASSETS));
  return widgetAssetsPromise;
}

/* 旧 hud.html widgets 模式搬进统一外壳：320×240 原版控件组合，2× 背板。 */
function WidgetPreview({ width, focused }) {
  const ref = useRef(null);
  const [state, setState] = useState('loading');
  useEffect(() => {
    let alive = true;
    widgetAssets().then((assets) => {
      if (!alive || !ref.current) return;
      const ctx = ref.current.getContext('2d');
      ctx.setTransform(2, 0, 0, 2, 0, 0);
      ctx.clearRect(0, 0, 320, 240);
      ctx.imageSmoothingEnabled = false;
      drawWidgetShowcase(ctx, { assets, guiWidth: 320, guiHeight: 240, width, focused });
      setState('ready');
    }).catch((e) => {
      widgetAssetsPromise = null;
      if (alive) setState(`error: ${e?.message || e}`);
    });
    return () => { alive = false; };
  }, [width, focused]);
  return (
    <div className="hud-widget-wrap">
      <canvas ref={ref} width={640} height={480} className="hud-widget-canvas" aria-label="26.4 原版控件预览" />
      {state !== 'ready' ? <span className="hud-widget-state">{state === 'loading' ? '加载 sprite…' : state}</span> : null}
    </div>
  );
}

const BUNDLE_ITEMS = [
  'diamond_sword', 'iron_ingot', 'gold_nugget', 'redstone', 'coal', 'apple',
  'oak_planks', 'stick', 'string', 'gunpowder', 'iron_sword', 'bread',
];

function BundleTooltipPreview() {
  const ref = useRef(null);
  const [state, setState] = useState('loading');
  useEffect(() => {
    let alive = true;
    Promise.all([widgetAssets(), Promise.all(BUNDLE_ITEMS.map((id) => itemIcon(id, 16)))])
      .then(([assets, icons]) => {
        if (!alive || !ref.current) return;
        const items = BUNDLE_ITEMS.flatMap((id, i) => (icons[i]
          ? [{ id, count: i === 0 ? 1 : (i % 3) + 1, icon: icons[i] }]
          : []));
        const W = 120;
        const probe = bundleTooltipLayout(W, 500, { mouseX: 0, mouseY: 24, items, selectedIndex: 1, progress: 0.67 });
        const H = probe.h + 24;
        const cv = ref.current;
        cv.width = W; cv.height = H;
        const ctx = cv.getContext('2d');
        ctx.imageSmoothingEnabled = false;
        drawBundleTooltip(ctx, {
          assets, guiWidth: W, guiHeight: H, mouseX: 0, mouseY: 24,
          items, selectedIndex: 1, progress: 0.67,
        });
        setState('ready');
      })
      .catch((e) => { if (alive) setState(`error: ${e?.message || e}`); });
    return () => { alive = false; };
  }, []);
  return (
    <div className="hud-ov-bundle" aria-label="收纳袋工具提示预览">
      <canvas ref={ref} className="hud-ov-bundle-canvas" />
      {state !== 'ready' ? <span className="hud-ov-bundle-state">{state === 'loading' ? '加载物品图标…' : state}</span> : null}
    </div>
  );
}

export default function HudStudio({ node, ctx }) {
  const [manifest, setManifest] = useState(null);
  const [cat, setCat] = useState('hud');
  const [q, setQ] = useState('');
  const [selPath, setSelPath] = useState('hud/gui/sprites/hud/hotbar.png');
  const [scale, setScale] = useState(2);
  const [bg, setBg] = useState('checker');
  const [crop, setCrop] = useState(true);
  const [showSlots, setShowSlots] = useState(true);
  const [layoutId, setLayoutId] = useState('');
  const [nineW, setNineW] = useState(140);
  const [nineH, setNineH] = useState(40);
  const [copied, setCopied] = useState(false);
  const [health, setHealth] = useState(14);
  const [absorption, setAbsorption] = useState(0);
  const [armor, setArmor] = useState(0);
  const [food, setFood] = useState(16);
  const [air, setAir] = useState(300);
  const [xp, setXp] = useState(0.45);
  const [selectedSlot, setSelectedSlot] = useState(0);
  const [effect, setEffect] = useState('normal');
  const [lit, setLit] = useState(0.65);
  const [burn, setBurn] = useState(0.45);
  const [storageColumns, setStorageColumns] = useState(5);
  const [widgetWidth, setWidgetWidth] = useState(200);
  const [widgetFocused, setWidgetFocused] = useState(true);
  const [ov, setOv] = useState({ boss: true, effects: true, toast: true, locator: true, tooltip: false, active: false, players: false, jump: false, spectator: false, bundle: false });
  const [tooltipKind, setTooltipKind] = useState('plain');
  const [creativeOpen, setCreativeOpen] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportMsg, setExportMsg] = useState('');

  useEffect(() => {
    let alive = true;
    fetch('./hud/assets.json')
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((j) => { if (alive) setManifest(j); })
      .catch(() => { if (alive) setManifest({ count: FALLBACK.length, assets: FALLBACK, fallback: true }); });
    return () => { alive = false; };
  }, []);

  const all = useMemo(() => {
    const raw = manifest ? [...(manifest.assets || []), ...(manifest.effects || [])] : FALLBACK;
    return raw.map((a) => {
      const c = curatedOf(a);
      return {
        ...a,
        cat: catOf(a),
        nice: c?.name,
        note: c?.note,
        scale: c?.scale || (a.size[0] >= 176 ? 1 : a.size[0] <= 24 ? 4 : 2),
      };
    });
  }, [manifest]);

  const counts = useMemo(() => Object.fromEntries(CATS.map((c) => [c.id, all.filter((a) => a.cat === c.id).length])), [all]);
  const assets = useMemo(() => {
    const s = q.trim().toLowerCase();
    return all.filter((a) => a.cat === cat && (!s || `${label(a)} ${a.id} ${a.source}`.toLowerCase().includes(s)));
  }, [all, cat, q]);

  const selected = all.find((a) => a.path === selPath) || all[0] || FALLBACK[0];
  const pick = (a) => { setSelPath(a.path); setLayoutId(''); setScale(a.scale || 2); setBg('checker'); setCrop(true); setShowSlots(true); };
  const chooseCat = (id) => {
    setCat(id);
    const first = all.find((a) => a.cat === id);
    if (first) pick(first);
  };
  const copySource = async () => {
    try { await navigator.clipboard.writeText(selected.source); } catch { /* 无剪贴板权限时只提示 */ }
    setCopied(true);
    setTimeout(() => setCopied(false), 1200);
  };

  const exportPack = async (scope) => {
    if (exporting) return;
    const list = scope === 'category' ? all.filter((a) => a.cat === cat) : [selected];
    if (!list.length) return;
    setExporting(true);
    setExportMsg('打包中…');
    try {
      const out = await buildHudPack(list, { name: scope === 'category' ? `mccs-hud-${cat}` : `mccs-hud-${base(selected.path)}` });
      downloadBytes(out.zip, `${out.name}.zip`);
      setExportMsg(`已生成 ${out.count} 个资产 · ${(out.bytes / 1024).toFixed(1)} KB`);
    } catch (e) {
      setExportMsg(`导出失败：${e.message || e}`);
    } finally {
      setExporting(false);
    }
  };

  const exportDefinition = () => {
    const def = buildHudDefinition({ asset: selected, layout, nine, nineWidth: nineW, nineHeight: nineH });
    downloadBytes(new TextEncoder().encode(JSON.stringify(def, null, 2)), `mccs-hud-${base(selected.path)}.json`, 'application/json');
    setExportMsg('已导出九宫格 / 槽位定义 JSON');
  };

  const exportCompose = () => {
    const compose = buildHudCompose({ asset: selected, layout, health, food, xp, selectedSlot });
    downloadBytes(new TextEncoder().encode(JSON.stringify(compose, null, 2)), 'mccs-hud-compose.json', 'application/json');
    setExportMsg('已导出 9 格快捷栏 / 状态条组合 JSON');
  };

  useEffect(() => {
    window.__hudStudio = {
      count: all.length,
      selected: () => selected.path,
      slots: () => document.querySelectorAll('.hud-slot').length,
      layout: () => (layout ? { w: layout.w, h: layout.h, slots: layout.all.length } : null),
      selectLayout: (id) => {
        if (!layoutOptions.includes(id)) return false;
        setLayoutId(id);
        return true;
      },
      select: (id) => {
        const a = all.find((x) => x.id === id);
        if (!a) return false;
        pick(a);
        return true;
      },
      openCreative: () => { setCreativeOpen(true); return true; },
      closeCreative: () => { setCreativeOpen(false); return true; },
      creativeOpen: () => creativeOpen,
      containerState: () => ({ lit, burn, storageColumns, progress: !!layout?.progress }),
      widgetState: () => ({ width: widgetWidth, focused: widgetFocused }),
      statusState: () => ({ health, absorption, armor, food, air, xp, selectedSlot, effect }),
      overlayState: () => ({ ...ov, tooltipKind }),
      setTooltipKind: (kind) => {
        if (!['plain', 'enchanted', 'potion'].includes(kind)) return false;
        setTooltipKind(kind);
        return true;
      },
      exportSelected: async () => {
        const out = await buildHudPack([selected], { name: `mccs-hud-${base(selected.path)}` });
        return { count: out.count, bytes: out.bytes };
      },
    };
    return () => { delete window.__hudStudio; };
  }, [all, selected.path, layoutId, creativeOpen, lit, burn, storageColumns, widgetWidth, widgetFocused, health, absorption, armor, food, air, xp, selectedSlot, effect, ov, tooltipKind]); // eslint-disable-line react-hooks/exhaustive-deps

  const guiCount = manifest?.count || (manifest?.assets || all).length;
  const effectCount = manifest?.effectCount || (manifest?.effects || []).length;
  const total = guiCount + effectCount;
  const nine = selected.meta?.gui?.scaling;
  const nineBorder = nine ? (typeof nine.border === 'number'
    ? { left: nine.border, top: nine.border, right: nine.border, bottom: nine.border }
    : (nine.border ? { left: nine.border.left || 0, top: nine.border.top || 0, right: nine.border.right || 0, bottom: nine.border.bottom || 0 } : null)) : null;
  const borderMax = nineBorder ? Math.max(nineBorder.left, nineBorder.top, nineBorder.right, nineBorder.bottom) : 0;
  const anim = selected.meta?.animation;
  useEffect(() => {
    if (!nine) return;
    setNineW(Math.max(borderMax * 2 + 2, Math.min(140, selected.size[0] + 24)));
    setNineH(Math.max(borderMax * 2 + 2, Math.min(64, selected.size[1] + 18)));
  }, [selected.id, borderMax, selected.size[0], selected.size[1]]);
  const rawKey = selected.id.startsWith('mccs:gui/container/') ? selected.id.slice('mccs:gui/container/'.length) : '';
  const screenKey = rawKey === 'villager' ? 'merchant' : rawKey;
  const layoutOptions = useMemo(() => {
    if (rawKey === 'inventory') return ['inventory'];
    if (rawKey === 'generic_54') return CONTAINER_IDS.filter((id) => id.startsWith('chest_'));
    if (rawKey === 'dispenser') return ['dispenser', 'dropper'];
    if (rawKey === 'villager') return ['merchant'];
    return CONTAINER_IDS.includes(screenKey) ? [screenKey] : [];
  }, [rawKey, screenKey]);
  const fallbackKey = screenKey === 'generic_54' ? 'chest_6' : screenKey;
  const activeKey = layoutOptions.includes(layoutId)
    ? layoutId
    : (layoutOptions.includes(fallbackKey) ? fallbackKey : layoutOptions[0] || screenKey);
  const size = CONTAINER_IDS.includes(activeKey) ? containerSize(activeKey) : null;
  const layout = activeKey === 'inventory'
    ? inventoryLayout(176, 166)
    : (size ? containerLayout(activeKey, size.w, size.h, { storageColumns }) : null);
  const isScreen = selected.kind === 'screen' && (!!layout || (selected.size[0] === 256 && selected.size[1] === 256));
  const cropW = layout?.w || 176;
  const cropH = layout?.h || 166;
  const animH = anim?.height || (anim ? Math.max(1, Math.floor(selected.size[1] / (anim.frames?.length || 1))) : selected.size[1]);
  const previewW = isScreen && crop ? cropW : selected.size[0];
  const previewH = isScreen && crop ? cropH : (anim ? animH : selected.size[1]);
  const shotW = previewW * scale;
  const shotH = previewH * scale;

  return (
    <div className="hud-studio">
      <AreaHeader
        node={node}
        ctx={ctx}
        icon={<Grid3x3 size={12} />}
        right={(
          <>
            <span className="hud-hd-note mono">{guiCount} GUI · {effectCount} 效果 · 26.4</span>
            <button type="button" className="area-icon" title="复制 jar 内路径" onClick={copySource}>
              {copied ? <Check size={13} /> : <Copy size={13} />}
            </button>
          </>
        )}
      >
        <span className="hud-title">界面</span>
        <span className="hud-sub">HUD / GUI</span>
      </AreaHeader>

      <div className="hud-body">
        <aside className="hud-rail">
          <div className="hud-find">
            <Search size={12} />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="搜索资产 / 路径" spellCheck={false} />
          </div>

          <div className="hud-cats">
            {CATS.map((c) => (
              <button key={c.id} type="button" className={`hud-cat ${cat === c.id ? 'on' : ''}`} onClick={() => chooseCat(c.id)} title={c.hint}>
                <Grid3x3 size={11} />
                <span>{c.name}</span>
                <b className="mono">{counts[c.id] || 0}</b>
              </button>
            ))}
          </div>

          <div className="hud-listhd">
            <span>{CATS.find((c) => c.id === cat)?.name}</span>
            <span className="mono">{assets.length}</span>
          </div>
          <div className="hud-list">
            {assets.map((a) => (
              <button key={a.id} type="button" className={`hud-item ${a.path === selected.path ? 'on' : ''}`} onClick={() => pick(a)} title={a.id}>
                <span className="hud-thumb"><img src={`./${a.path}`} alt="" draggable={false} /></span>
                <span className="hud-item-txt">
                  <span>{label(a)}</span>
                  <em className="mono">{a.size[0]}×{a.size[1]}</em>
                </span>
              </button>
            ))}
            {!assets.length ? <div className="hud-empty">{manifest ? '没有匹配的 GUI 资产' : '载入资产清单…'}</div> : null}
          </div>
          <div className="hud-railfoot mono">
            {manifest?.fallback ? 'catalog.js · 29 精选（manifest 未载入）' : `assets.json · ${guiCount} GUI + ${effectCount} 效果`}
          </div>
        </aside>

        <main className="hud-stage">
          <div className="hud-stagehd">
            <span className="hud-stage-name">{label(selected)}</span>
            <span className="hud-chip">{CATS.find((c) => c.id === selected.cat)?.name || selected.cat}</span>
            <span className="mono hud-stage-dim">{selected.size[0]}×{anim ? animH : selected.size[1]}px{anim ? ` · ${anim.frames?.length || '?'} 帧` : ''}</span>
            <span className="grow" />
            <div className="hud-zoom">
              <button type="button" title="缩小" onClick={() => setScale((s) => Math.max(1, s - 1))}>−</button>
              <span className="mono">{scale}×</span>
              <button type="button" title="放大" onClick={() => setScale((s) => Math.min(8, s + 1))}>+</button>
              <button type="button" title="适应画布" onClick={() => setScale(selected.scale)}><Maximize2 size={11} /></button>
            </div>
            {isScreen ? (
              <div className="hud-bgseg">
                <button type="button" className={crop ? 'on' : ''} onClick={() => setCrop(true)} title={`原版 blit 区域 ${cropW}×${cropH}`}>裁 {cropW}×{cropH}</button>
                <button type="button" className={!crop ? 'on' : ''} onClick={() => setCrop(false)} title="完整 256×256 图集">全景</button>
                {layout ? (
                  <button type="button" className={showSlots ? 'on' : ''} onClick={() => setShowSlots((v) => !v)} title={`${label(selected)} · ${layout.all.length} 个槽位`}>
                    槽位 {layout.all.length}
                  </button>
                ) : null}
              </div>
            ) : null}
            <div className="hud-bgseg">
              {['checker', 'dark', 'light'].map((m) => (
                <button key={m} type="button" className={bg === m ? 'on' : ''} onClick={() => setBg(m)} title={m === 'checker' ? '透明棋盘' : m === 'dark' ? '深色底' : '浅色底'}>
                  {m === 'checker' ? '棋盘' : m === 'dark' ? '深' : '浅'}
                </button>
              ))}
            </div>
          </div>

          <Checker mode={bg}>
            <div className="hud-preview">
              <div className="hud-shot" style={{ width: px(shotW), height: px(shotH) }}>
                {isScreen && crop && activeKey.startsWith('chest_') && layout ? (
                  <ContainerImage asset={selected} layout={layout} screenKey={activeKey} scale={scale} />
                ) : anim ? (
                  <AnimatedAsset asset={selected} scale={scale} />
                ) : (
                  <img
                    src={`./${selected.path}`}
                    alt={label(selected)}
                    draggable={false}
                    style={{ width: px(selected.size[0] * scale), height: px(selected.size[1] * scale), imageRendering: 'pixelated' }}
                  />
                )}
                {layout?.progress && crop ? (() => {
                  const p = layout.progress;
                  const litPx = lit > 0 ? Math.min(14, Math.ceil(lit * 13) + 1) : 0;
                  const burnPx = burn > 0 ? Math.min(24, Math.ceil(burn * 24)) : 0;
                  const base = `./hud/gui/sprites/container/${p.kind}`;
                  return (
                    <>
                      {litPx > 0 ? (
                        <span className="hud-progress-lit" style={{ left: (p.lit.x - layout.x) * scale, top: (p.lit.y - layout.y + 14 - litPx) * scale, width: 14 * scale, height: litPx * scale }}>
                          <img src={`${base}/lit_progress.png`} alt="" draggable={false} style={{ width: 14 * scale, height: 14 * scale }} />
                        </span>
                      ) : null}
                      {burnPx > 0 ? (
                        <span className="hud-progress-burn" style={{ left: (p.burn.x - layout.x) * scale, top: (p.burn.y - layout.y) * scale, width: burnPx * scale, height: 16 * scale }}>
                          <img src={`${base}/burn_progress.png`} alt="" draggable={false} style={{ width: 24 * scale, height: 16 * scale }} />
                        </span>
                      ) : null}
                    </>
                  );
                })() : null}
                {layout && showSlots && crop ? (
                  <div className="hud-slots" aria-hidden="true">
                    {layout.all.map((sl) => (
                      <i
                        key={sl.id}
                        className="hud-slot"
                        title={sl.id}
                        style={{
                          left: px((sl.x - 1) * scale),
                          top: px((sl.y - 1) * scale),
                          width: px(18 * scale),
                          height: px(18 * scale),
                        }}
                      />
                    ))}
                  </div>
                ) : null}
              </div>
            </div>
            <div className="hud-axis"><span>0</span><span>{previewW} × {previewH}</span></div>
          </Checker>

          <div className="hud-stagefoot">
            <ImageIcon size={11} />
            <span className="mono hud-path">{selected.source}</span>
            <span className="grow" />
            <span className="mono">{isScreen && crop ? `blit ${cropW}×${cropH} · ` : ''}{layout && showSlots && crop ? `${layout.all.length} 槽 · ` : ''}{selected.scale}× 默认</span>
          </div>
        </main>

        <aside className="hud-props">
          <section className="hud-sec">
            <h4><SlidersHorizontal size={11} /> 资产属性</h4>
            <div className="hud-kv"><span>名称</span><b>{label(selected)}</b></div>
            <div className="hud-kv"><span>ID</span><code>{selected.id}</code></div>
            <div className="hud-kv"><span>尺寸</span><code>{selected.size[0]} × {selected.size[1]} px</code></div>
            <div className="hud-kv"><span>类别</span><span>{CATS.find((c) => c.id === selected.cat)?.name}</span></div>
            <div className="hud-kv"><span>默认倍率</span><code>{selected.scale}×</code></div>
            <div className="hud-kv"><span>九宫格</span><code>{nineBorder ? `${nineBorder.left}/${nineBorder.top}/${nineBorder.right}/${nineBorder.bottom}px` : '—'}</code></div>
            <div className="hud-kv"><span>动画</span><code>{anim ? `${anim.frames?.length || '?'} 帧` : '单帧'}</code></div>
            <div className="hud-kv"><span>槽位</span><code>{layout ? `${layout.all.length} 个` : '—'}</code></div>
            {layoutOptions.length > 1 ? (
              <div className="hud-kv"><span>布局</span>
                <select className="hud-select" value={activeKey} onChange={(e) => setLayoutId(e.target.value)}>
                  {layoutOptions.map((id) => <option key={id} value={id}>{LAYOUT_LABELS[id] || id}</option>)}
                </select>
              </div>
            ) : null}
            <div className="hud-note">{selected.note || (selected.kind === 'screen' ? `${selected.size[0]}×${selected.size[1]} 图集；原版只 blit 左上 ${cropW}×${cropH} 可见区` : '来自 26.4 client.jar，未重绘、未换色。')}</div>
          </section>

          {layout?.progress || activeKey === 'horse' ? (
            <section className="hud-sec">
              <h4><Gauge size={11} /> 容器状态</h4>
              {layout?.progress ? (
                <div className="hud-compose-fields hud-container-fields">
                  <label>燃烧 <input type="range" min={0} max={1} step={0.01} value={lit} onChange={(e) => setLit(+e.target.value)} /><b className="mono">{lit.toFixed(2)}</b></label>
                  <label>烧炼 <input type="range" min={0} max={1} step={0.01} value={burn} onChange={(e) => setBurn(+e.target.value)} /><b className="mono">{burn.toFixed(2)}</b></label>
                </div>
              ) : null}
              {activeKey === 'horse' ? (
                <div className="hud-compose-fields hud-container-fields">
                  <label>储物列 <input type="range" min={0} max={5} step={1} value={storageColumns} onChange={(e) => setStorageColumns(+e.target.value)} /><b className="mono">{storageColumns}</b></label>
                </div>
              ) : null}
              <p className="hud-hint">{layout?.progress ? '火焰 14×14 自下而上裁切，烧炼 24×16 自左向右裁切；只画样例进度，不跑熔炉规则。' : '马/羊驼储物列 0–5；0 列时隐藏 chest_slots 覆盖层。'}</p>
            </section>
          ) : null}

          <section className="hud-sec">
            <h4><SlidersHorizontal size={11} /> 控件预览</h4>
            <WidgetPreview width={widgetWidth} focused={widgetFocused} />
            <div className="hud-compose-fields hud-widget-fields">
              <label>宽 <input type="range" min={80} max={280} step={10} value={widgetWidth} onChange={(e) => setWidgetWidth(+e.target.value)} /><b className="mono">{widgetWidth}</b></label>
              <label className="hud-widget-focus"><input type="checkbox" checked={widgetFocused} onChange={(e) => setWidgetFocused(e.target.checked)} /> 聚焦</label>
            </div>
            <p className="hud-hint">按钮 normal/hovered/disabled、输入框、滑杆、复选框按 26.4 widget sprite + nine_slice 绘制；只预览，不接管点击和文本编辑。</p>
          </section>

          {nine ? (
            <section className="hud-sec">
              <h4><Maximize2 size={11} /> 九宫格拉伸</h4>
              <div className="hud-nine-fields">
                <label>W <input className="mono" type="number" min={borderMax * 2 + 2} max={360} value={nineW} onChange={(e) => setNineW(Math.max(nine.border * 2 + 2, Math.min(360, +e.target.value || 0)))} /></label>
                <label>H <input className="mono" type="number" min={borderMax * 2 + 2} max={160} value={nineH} onChange={(e) => setNineH(Math.max(nine.border * 2 + 2, Math.min(160, +e.target.value || 0)))} /></label>
              </div>
              <div className="hud-nine-wrap"><NineSlice asset={selected} w={nineW} h={nineH} border={nineBorder} /></div>
              <div className="hud-hint">border {nineBorder.left}/{nineBorder.top}/{nineBorder.right}/{nineBorder.bottom}px · 四角不拉伸，四边单轴拉伸，中间双向拉伸；2× 最近邻预览。</div>
            </section>
          ) : null}

          <section className="hud-sec">
            <h4><Layers size={11} /> 快捷栏组合</h4>
            <HotbarComposite health={health} absorption={absorption} armor={armor} food={food} air={air} xp={xp} selectedSlot={selectedSlot} effect={effect} />
            <div className="hud-compose-fields">
              <label>心 <input type="range" min={0} max={20} step={1} value={health} onChange={(e) => setHealth(+e.target.value)} /><b className="mono">{health}</b></label>
              <label>吸收 <input type="range" min={0} max={20} step={1} value={absorption} onChange={(e) => setAbsorption(+e.target.value)} /><b className="mono">{absorption}</b></label>
              <label>护甲 <input type="range" min={0} max={20} step={1} value={armor} onChange={(e) => setArmor(+e.target.value)} /><b className="mono">{armor}</b></label>
              <label>氧气 <input type="range" min={0} max={300} step={10} value={air} onChange={(e) => setAir(+e.target.value)} /><b className="mono">{air}</b></label>
              <label>饥饿 <input type="range" min={0} max={20} step={1} value={food} onChange={(e) => setFood(+e.target.value)} /><b className="mono">{food}</b></label>
              <label>经验 <input type="range" min={0} max={1} step={0.01} value={xp} onChange={(e) => setXp(+e.target.value)} /><b className="mono">{Math.round(xp * 100)}%</b></label>
              <label>选中 <input type="range" min={0} max={8} step={1} value={selectedSlot} onChange={(e) => setSelectedSlot(+e.target.value)} /><b className="mono">{selectedSlot + 1}</b></label>
              <label className="hud-status-effect">心形 <select value={effect} onChange={(e) => setEffect(e.target.value)}>
                <option value="normal">普通</option>
                <option value="poison">中毒</option>
                <option value="wither">凋零</option>
                <option value="frozen">冻结</option>
                <option value="hardcore">硬核</option>
              </select></label>
            </div>
          </section>

          <section className="hud-sec">
            <h4><Grid3x3 size={11} /> 创造物品栏</h4>
            <button type="button" className="hud-open-creative hud-creative-open" onClick={() => setCreativeOpen(true)}>
              <Maximize2 size={11} /> 打开 320×240 预览
            </button>
            <p className="hud-hint">14 个 tab、5×9 物品格、快捷栏和滚动条按 H3.8 坐标；打开后可把物品格拖进快捷栏。</p>
          </section>

          <section className="hud-sec">
            <h4><Layers size={11} /> 全屏叠层</h4>
            <div className="hud-ovtoggles">
              {[['boss', 'Boss 条'], ['effects', '状态效果'], ['toast', 'Toast'], ['locator', '定位条'], ['tooltip', '工具提示'], ['active', '活跃玩家'], ['bundle', '收纳袋'], ['players', '玩家列表'], ['jump', '跳跃条'], ['spectator', '旁观者']].map(([k, name]) => (
                <button key={k} type="button" className={`hud-ov-toggle ${ov[k] ? 'on' : ''}`} onClick={() => setOv((v) => ({ ...v, [k]: !v[k] }))}>{name}</button>
              ))}
            </div>
            {ov.tooltip ? (
              <label className="hud-ov-kind">
                <span>工具提示文本</span>
                <select className="hud-ov-tooltip-kind" value={tooltipKind} onChange={(e) => setTooltipKind(e.target.value)}>
                  <option value="plain">普通物品</option>
                  <option value="enchanted">附魔 · Rarity</option>
                  <option value="potion">药水 · 效果行</option>
                </select>
              </label>
            ) : null}
            <HudOverlayPreview ov={ov} tooltipKind={tooltipKind} />
            <div className="hud-hint">26.4 原版 sprite 叠层：Boss 条 182×5、效果背景 24×24 / 图标 18×18、Toast 160×32、定位条 12×5 平铺。工具提示按 H4.7 直接绘制 rarity / 附魔 / 药水文本，活跃玩家按 H4.6 画 10×10 头像与 12px 行高。开关只改预览。</div>
          </section>

          <section className="hud-sec">
            <h4><Package size={11} /> 导出</h4>
            <div className="hud-export-row">
              <button type="button" className="hud-export primary" onClick={() => exportPack('selected')} disabled={exporting}>
                <Download size={11} /> 所选 zip
              </button>
              <button type="button" className="hud-export" onClick={() => exportPack('category')} disabled={exporting || !counts[cat]}>
                <Package size={11} /> 当前分类
              </button>
            </div>
            <div className="hud-export-row">
              <button type="button" className="hud-export" onClick={exportCompose}>
                <Layers size={11} /> 组合 JSON
              </button>
              <button type="button" className="hud-export" onClick={exportDefinition}>
                <FileText size={11} /> 定义 JSON
              </button>
            </div>
            <p className="hud-hint">{exportMsg || '资源包按 jar 内 assets/minecraft/textures/gui 路径写回；mcmeta 一并带上。'}</p>
          </section>

          <section className="hud-sec">
            <h4><ZoomIn size={11} /> 使用约定</h4>
            <div className="hud-hint">
              9-slice 控件按左右 4px 固定、中间拉伸；容器图按可见区裁切（176×166 / 176×222 / 276×166 等）后再预览。
              这里只读资产，不写玩法状态。
            </div>
          </section>
        </aside>
      </div>
      {creativeOpen ? <CreativeInventory manifest={manifest} onClose={() => setCreativeOpen(false)} /> : null}
    </div>
  );
}
