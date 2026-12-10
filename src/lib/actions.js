/* 内置动作：写在时间轴上的几条轨道
 *
 * 坐标约定（和 pose.js 一致）：
 * - 脸朝 +z，所以 rx 为正 = 前倾 / 低头；
 * - 右臂在 x 负侧，rz 为负 = 向外抬；左臂镜像；
 * - 角度全是弧度，只写和静止姿态的差值（叠加在 idle 上）。
 */
//    GitHub@StarsailsClover

const D = Math.PI / 180;

/* 挥手：右臂抬到侧上方来回摆三下再放下。4 s 一循环。
 * 抬到 -139° 时手臂斜上外展，还在「挥手」的范畴里，略微外倾——再往外甩就成「举手投降」了。 */
const wave = {
  id: 'wave',
  name: '挥手',
  nameEn: 'Wave',
  duration: 4,
  loop: true,
  keys: [
    { t: 0.00, pose: { rarm: {} }, face: { gaze: { x: 0.3, y: 0 } } },
    { t: 0.45, pose: { rarm: { rz: -2.30 }, head: { ry: 0.06 } }, face: { gaze: { x: 0.45, y: -0.05 } } },
    { t: 0.80, pose: { rarm: { rz: -2.42 }, head: { ry: 0.07 } }, face: { gaze: { x: 0.45, y: -0.05 } } },
    { t: 1.15, pose: { rarm: { rz: -2.02 }, head: { ry: 0.05 } }, face: { gaze: { x: 0.4, y: -0.05 } } },
    { t: 1.50, pose: { rarm: { rz: -2.42 }, head: { ry: 0.07 } }, face: { gaze: { x: 0.45, y: -0.05 } } },
    { t: 1.85, pose: { rarm: { rz: -2.02 }, head: { ry: 0.05 } }, face: { gaze: { x: 0.4, y: -0.05 } } },
    { t: 2.20, pose: { rarm: { rz: -2.38 }, head: { ry: 0.06 } }, face: { gaze: { x: 0.45, y: -0.05 } } },
    { t: 2.90, pose: { rarm: { rz: -0.30 } }, face: { gaze: { x: 0.2, y: 0 } } },
    { t: 3.40, pose: { rarm: { rz: 0 } }, face: { gaze: { x: 0.1, y: 0 } } },
  ],
};

/* 点头：两下浅点头，第二下稍深并闭一次眼。3 s。 */
const nod = {
  id: 'nod',
  name: '点头',
  nameEn: 'Nod',
  duration: 3,
  loop: true,
  keys: [
    { t: 0.00, pose: { head: {} }, face: {} },
    { t: 0.32, pose: { head: { rx: 0.26 } }, face: {} },
    { t: 0.62, pose: { head: { rx: 0.02 } }, face: {} },
    { t: 0.95, pose: { head: { rx: 0.34 } }, face: { blinkL: 1, blinkR: 1 } },
    { t: 1.30, pose: { head: { rx: 0.02 } }, face: { blinkL: 0.2, blinkR: 0.2 } },
    { t: 1.80, pose: { head: {} }, face: {} },
  ],
};

/* 环视：转头从一边扫到另一边，眼珠先到。6 s。 */
const look = {
  id: 'look',
  name: '环视',
  nameEn: 'Look around',
  duration: 6,
  loop: true,
  keys: [
    { t: 0.0, pose: { head: { ry: 0 } }, face: { gaze: { x: 0, y: 0 } } },
    { t: 1.2, pose: { head: { ry: 0.42 } }, face: { gaze: { x: 0.55, y: -0.1 } } },
    { t: 2.4, pose: { head: { ry: 0.46 } }, face: { gaze: { x: 0.5, y: 0.1 } } },
    { t: 3.6, pose: { head: { ry: -0.40 } }, face: { gaze: { x: -0.55, y: -0.1 } } },
    { t: 4.6, pose: { head: { ry: -0.44 } }, face: { gaze: { x: -0.5, y: 0.1 } } },
    { t: 5.4, pose: { head: { ry: 0 } }, face: { gaze: { x: 0, y: 0 } } },
  ],
};

/* 鞠躬：躯干前倾、头再低一点，起身时带一次闭眼。4 s。 */
const bow = {
  id: 'bow',
  name: '鞠躬',
  nameEn: 'Bow',
  duration: 4,
  loop: true,
  keys: [
    { t: 0.0, pose: {}, face: {} },
    { t: 0.7, pose: { body: { rx: 0.24 }, head: { rx: 0.16 }, rarm: { rz: -0.10 }, larm: { rz: 0.10 } },
      face: { blinkL: 0.7, blinkR: 0.7 } },
    { t: 1.4, pose: { body: { rx: 0.30 }, head: { rx: 0.18 }, rarm: { rz: -0.12 }, larm: { rz: 0.12 } } },
    { t: 2.4, pose: { body: { rx: 0.02 }, head: { rx: 0.04 } }, face: { blinkL: 1, blinkR: 1 } },
    { t: 3.0, pose: {}, face: { blinkL: 0.3, blinkR: 0.3 } },
  ],
};

export const ACTIONS = [wave, nod, look, bow];
export const ACTION_BY_ID = Object.fromEntries(ACTIONS.map((a) => [a.id, a]));

/* 供 UI 用：第一项是「不编排」，回到纯 idle */
export const ACTION_OPTIONS = [
  { id: 'idle', name: '自动待机', nameEn: 'Idle' },
  ...ACTIONS.map((a) => ({ id: a.id, name: a.name, nameEn: a.nameEn })),
];
