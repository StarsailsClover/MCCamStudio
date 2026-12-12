/* HUD 组合 / 定义导出：把当前资产、布局和样例状态收成可复核的 JSON。
 *
 * 这一层不碰 Canvas，也不读 DOM；HUDStudio 只负责把 UI 状态递进来。
 * 槽位顺序、心/饥饿的 full|half|empty 规则都按原版 26.4 的 20 点口径。
 */
//    GitHub@StarsailsClover

export const HUD_COMPOSE_SCHEMA = 'mccs:hud-compose@1';

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, Number(v) || 0));

function heartStates(health) {
  const hp = clamp(health, 0, 20);
  return Array.from({ length: 10 }, (_, i) => {
    const left = hp - i * 2;
    return left >= 2 ? 'full' : left === 1 ? 'half' : 'empty';
  });
}

function foodStates(food) {
  const fp = clamp(food, 0, 20);
  return Array.from({ length: 10 }, (_, i) => {
    const left = fp - i * 2;
    return left >= 2 ? 'full' : left === 1 ? 'half' : 'empty';
  });
}

/** 快捷栏/状态条的纯数据组合；hotbar 允许传 9 个 null 或 {id,count}。 */
export function buildHudCompose({
  asset = null,
  layout = null,
  guiWidth = 320,
  guiHeight = 240,
  scale = 3,
  health = 14,
  food = 16,
  xp = 0.45,
  selectedSlot = 0,
  hotbar = [],
  mainArm = 'right',
} = {}) {
  const slot = clamp(selectedSlot, 0, 8);
  return {
    schema: HUD_COMPOSE_SCHEMA,
    generatedBy: 'MCCamStudio / HudStudio',
    gui: { width: guiWidth, height: guiHeight, scale, mainArm },
    asset: asset ? { id: asset.id, path: asset.path, source: asset.source, size: asset.size } : null,
    status: {
      health: clamp(health, 0, 20),
      food: clamp(food, 0, 20),
      xp: Math.max(0, Math.min(1, Number(xp) || 0)),
      hearts: heartStates(health),
      hunger: foodStates(food),
    },
    hotbar: {
      selectedSlot: slot,
      slots: Array.from({ length: 9 }, (_, i) => hotbar[i] || null),
    },
    layout: layout ? {
      w: layout.w,
      h: layout.h,
      slotCount: layout.all.length,
      slots: layout.all.map((s) => ({ id: s.id, x: s.x, y: s.y, w: s.w, h: s.h })),
    } : null,
  };
}

/** 当前选中资产的九宫格 / 容器 / 动画定义，单独导出给资源包作者对照。 */
export function buildHudDefinition({ asset, layout = null, nine = null, nineWidth = null, nineHeight = null } = {}) {
  if (!asset) throw new Error('buildHudDefinition: asset required');
  return {
    schema: 'mccs:hud-definition@1',
    generatedBy: 'MCCamStudio / HudStudio',
    asset: {
      id: asset.id,
      path: asset.path,
      source: asset.source,
      size: asset.size,
      category: asset.cat || asset.kind || null,
    },
    nineSlice: nine ? {
      border: nine.border,
      textureWidth: asset.size[0],
      textureHeight: asset.size[1],
      previewWidth: nineWidth,
      previewHeight: nineHeight,
      stretch: 'corners fixed / edges one-axis / center both',
    } : null,
    animation: asset.meta?.animation || null,
    layout: layout ? {
      width: layout.w,
      height: layout.h,
      slots: layout.all.map((s) => ({ id: s.id, x: s.x, y: s.y, w: s.w, h: s.h })),
    } : null,
  };
}
