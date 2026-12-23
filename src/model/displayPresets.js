/* ModelStudio B6 · Java 物品展示（display）原版预设
 *
 * 数值逐项抄自 Blockbench v5.2.4 `js/display_mode/display_mode.js:125-281` 的 display_presets
 * （item / block / handheld / rod / armor_stand 五套）；
 * applyPreset 行为对齐 display_mode.js:1005-1029：
 *   - 只应用当前槽位；当前槽位不在预设 areas 中时报 preset_no_info（不动文档）
 *   - all=true 时对预设覆盖到的所有槽位应用（缺省槽位不动）
 *   - 预设未给 rotation_pivot / scale_pivot 时把该槽两位枢轴重置为 0
 *   - 其余字段按 DisplaySlot.extend 覆盖（rotation/translation/scale 取预设值；mirror/fit_to_frame 保留）
 */
//    GitHub@StarsailsClover

import { DISPLAY_SLOTS, normalizeDisplaySlot, patchDisplay } from './display.js';

export const DISPLAY_PRESETS = Object.freeze([
  {
    id: 'item', label: '物品 item', fixed: true,
    areas: {
      ground: { rotation: [0, 0, 0], translation: [0, 2, 0], scale: [0.5, 0.5, 0.5] },
      head: { rotation: [0, 180, 0], translation: [0, 13, 7], scale: [1, 1, 1] },
      on_shelf: { rotation: [0, 180, 0], translation: [0, 0, 0], scale: [1, 1, 1] },
      thirdperson_righthand: { rotation: [0, 0, 0], translation: [0, 3, 1], scale: [0.55, 0.55, 0.55] },
      thirdperson_lefthand: { rotation: [0, 0, 0], translation: [0, 3, 1], scale: [0.55, 0.55, 0.55] },
      firstperson_righthand: { rotation: [0, -90, 25], translation: [1.13, 3.2, 1.13], scale: [0.68, 0.68, 0.68] },
      firstperson_lefthand: { rotation: [0, -90, 25], translation: [1.13, 3.2, 1.13], scale: [0.68, 0.68, 0.68] },
      fixed: { rotation: [0, 180, 0], translation: [0, 0, 0], scale: [1, 1, 1] },
    },
  },
  {
    id: 'block', label: '方块 block', fixed: true,
    areas: {
      gui: { rotation: [30, 225, 0], translation: [0, 0, 0], scale: [0.625, 0.625, 0.625] },
      ground: { rotation: [0, 0, 0], translation: [0, 3, 0], scale: [0.25, 0.25, 0.25] },
      fixed: { rotation: [0, 0, 0], translation: [0, 0, 0], scale: [0.5, 0.5, 0.5] },
      on_shelf: { rotation: [0, 180, 0], translation: [0, 0, 0], scale: [1, 1, 1] },
      head: { rotation: [0, 0, 0], translation: [0, 0, 0], scale: [1, 1, 1] },
      thirdperson_righthand: { rotation: [75, 45, 0], translation: [0, 2.5, 0], scale: [0.375, 0.375, 0.375] },
      thirdperson_lefthand: { rotation: [75, 45, 0], translation: [0, 2.5, 0], scale: [0.375, 0.375, 0.375] },
      firstperson_righthand: { rotation: [0, 45, 0], translation: [0, 0, 0], scale: [0.4, 0.4, 0.4] },
      firstperson_lefthand: { rotation: [0, 225, 0], translation: [0, 0, 0], scale: [0.4, 0.4, 0.4] },
    },
  },
  {
    id: 'handheld', label: '手持 handheld', fixed: true,
    areas: {
      thirdperson_righthand: { rotation: [0, -90, 55], translation: [0, 4.0, 0.5], scale: [0.85, 0.85, 0.85] },
      thirdperson_lefthand: { rotation: [0, 90, -55], translation: [0, 4.0, 0.5], scale: [0.85, 0.85, 0.85] },
      firstperson_righthand: { rotation: [0, -90, 25], translation: [1.13, 3.2, 1.13], scale: [0.68, 0.68, 0.68] },
      firstperson_lefthand: { rotation: [0, 90, -25], translation: [1.13, 3.2, 1.13], scale: [0.68, 0.68, 0.68] },
    },
  },
  {
    id: 'rod', label: '长杆 rod', fixed: true,
    areas: {
      thirdperson_righthand: { rotation: [0, 90, 55], translation: [0, 4.0, 2.5], scale: [0.85, 0.85, 0.85] },
      thirdperson_lefthand: { rotation: [0, -90, -55], translation: [0, 4.0, 2.5], scale: [0.85, 0.85, 0.85] },
      firstperson_righthand: { rotation: [0, 90, 25], translation: [0, 1.6, 0.8], scale: [0.68, 0.68, 0.68] },
      firstperson_lefthand: { rotation: [0, -90, -25], translation: [0, 1.6, 0.8], scale: [0.68, 0.68, 0.68] },
    },
  },
  {
    id: 'armor_stand', label: '盔甲架 armor_stand', fixed: true,
    areas: {
      thirdperson_righthand: { rotation: [90, 0, 0], translation: [-6, -2, -4], scale: [1, 1, 1] },
      thirdperson_lefthand: { rotation: [90, 0, 0], translation: [-6, -2, -4], scale: [1, 1, 1] },
      head: { rotation: [0, 0, 0], translation: [0, -30.4, 0], scale: [1.6, 1.6, 1.6] },
    },
  },
]);

export function getDisplayPreset(id) {
  return DISPLAY_PRESETS.find((p) => p.id === id) || null;
}

export function displayPresetSlots(id) {
  const p = getDisplayPreset(id);
  if (!p) return [];
  return DISPLAY_SLOTS.filter((s) => !!p.areas[s]);
}

export function displayPresetHasSlot(id, slotId) {
  const p = getDisplayPreset(id);
  return !!(p && p.areas[slotId]);
}

/* 应用预设；返回 { display, applied, slots, error }（display 为不可变新对象）
 * error: 'unknown_preset' | 'no_slot' | null */
export function applyDisplayPreset(display, id, opts = {}) {
  const preset = getDisplayPreset(id);
  const src = display && typeof display === 'object' && !Array.isArray(display) ? display : {};
  if (!preset) return { display: src, applied: 0, slots: [], error: 'unknown_preset' };
  const all = !!opts.all;
  const slotId = opts.slotId || '';
  if (!all && !preset.areas[slotId]) return { display: src, applied: 0, slots: [], error: 'no_slot' };
  const slots = all ? displayPresetSlots(id) : [slotId];
  let out = src;
  for (const sl of slots) {
    const vals = preset.areas[sl];
    if (!vals) continue;
    /* Blockbench applyPreset：预设没给枢轴时重置该槽枢轴为 0，再 extend 其余预设字段 */
    const patch = { ...vals };
    if (!vals.rotation_pivot) patch.rotation_pivot = [0, 0, 0];
    if (!vals.scale_pivot) patch.scale_pivot = [0, 0, 0];
    /* DisplaySlot.extend 会把负 scale 转成 mirror + 正值；默认预设全为正，这里也兼容 */
    if (patch.scale) {
      const cur = normalizeDisplaySlot(out[sl]);
      if (patch.scale.some((v) => v < 0)) {
        patch.mirror = cur.mirror.map((m, i) => m || patch.scale[i] < 0);
      }
    }
    out = patchDisplay(out, sl, patch);
  }
  return { display: out, applied: slots.length, slots, error: null };
}