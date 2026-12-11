/* 26.4 容器 GUI 的可见区与槽位坐标（176×166 基准）。
 *
 * 槽位值沿用原版 Slot 的左上角，18×18 步进；截图/蒙版与 GUI 像素同一坐标系，
 * 不按截图量。目前只收口最常用的四个容器，其他 screen 仍可浏览原图。
 */
const grid = (cols, rows, x, y) => {
  const out = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) out.push({ x: x + c * 18, y: y + r * 18 });
  return out;
};
const player = () => [...grid(9, 3, 8, 84), ...grid(9, 1, 8, 142)];

export const SLOT = 18;
export const CONTAINER_LAYOUTS = {
  'mccs:gui/container/inventory': {
    label: '玩家物品栏',
    slots: [
      ...grid(2, 2, 98, 18), { x: 154, y: 28 },
      { x: 8, y: 8 }, { x: 8, y: 26 }, { x: 8, y: 44 }, { x: 8, y: 62 },
      { x: 77, y: 62 },
      ...player(),
    ],
  },
  'mccs:gui/container/generic_54': {
    label: '箱子 / 54 格',
    slots: [...grid(9, 6, 8, 18), ...player()],
  },
  'mccs:gui/container/crafting_table': {
    label: '工作台',
    slots: [...grid(3, 3, 30, 17), { x: 124, y: 35 }, ...player()],
  },
  'mccs:gui/container/furnace': {
    label: '熔炉',
    slots: [{ x: 56, y: 17 }, { x: 56, y: 53 }, { x: 116, y: 31 }, ...player()],
  },
};
