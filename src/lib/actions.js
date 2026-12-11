/* 内置动作：写在时间轴上的几条轨道
 *
 * 坐标约定（和 pose.js 一致）：
 * - 脸朝 +z，所以 rx 为正 = 前倾 / 低头；
 * - 右臂在 x 负侧，rz 为负 = 向外抬；左臂镜像；
 * - 角度全是弧度，只写和静止姿态的差值（叠加在 idle 上）。
 */
//    GitHub@StarsailsClover
import { speakPitch } from './speak.js';

const D = Math.PI / 180;

/* 说话：不是上面那条「点头」（两下礼貌点头，有始有终），而是**持续的说话节奏**——
 * 每个音节点一下头、幅度错落、逗号处停一拍（Blockbuster 那一代的做法，不用嘴形）。
 * 6 s 一循环，20 fps 采样：和烘焙出来的轨道同一个网格，改成自定义轨道后能直接接着手改。
 * 这里只在头上做，手臂留给用户自己叠（说话时手怎么动是表演问题，不是模板问题）。 */
function makeTalk() {
  const dur = 6, fps = 20, keys = [];
  for (let i = 0; i <= Math.round(dur * fps); i++) {
    const t = i / fps;
    /* 3.7 s 的慢漂移让头不是直勾勾钉在正面；眨眼 3.2 s 一次，落在两拍之间 */
    const ry = 0.05 * Math.sin((Math.PI * 2 * t) / 3.7);
    const blink = (t % 3.2) < 0.2 ? 1 : 0;
    keys.push({
      t: +t.toFixed(3),
      pose: { head: { rx: speakPitch(t, { rate: 4.2, amount: 0.11, seed: 12 }), ry } },
      face: { blinkL: blink, blinkR: blink },
    });
  }
  return { id: 'talk', name: '说话', nameEn: 'Talk', duration: dur, loop: true, keys };
}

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
    { t: 0.45, pose: { rarm: { rz: -2.30, bend: -0.34 }, head: { ry: 0.06 } }, face: { gaze: { x: 0.45, y: -0.05 } } },
    { t: 0.80, pose: { rarm: { rz: -2.42, bend: -0.52 }, head: { ry: 0.07 } }, face: { gaze: { x: 0.45, y: -0.05 } } },
    { t: 1.15, pose: { rarm: { rz: -2.02, bend: -0.30 }, head: { ry: 0.05 } }, face: { gaze: { x: 0.4, y: -0.05 } } },
    { t: 1.50, pose: { rarm: { rz: -2.42, bend: -0.52 }, head: { ry: 0.07 } }, face: { gaze: { x: 0.45, y: -0.05 } } },
    { t: 1.85, pose: { rarm: { rz: -2.02, bend: -0.30 }, head: { ry: 0.05 } }, face: { gaze: { x: 0.4, y: -0.05 } } },
    { t: 2.20, pose: { rarm: { rz: -2.38, bend: -0.46 }, head: { ry: 0.06 } }, face: { gaze: { x: 0.45, y: -0.05 } } },
    { t: 2.90, pose: { rarm: { rz: -0.30, bend: -0.10 } }, face: { gaze: { x: 0.2, y: 0 } } },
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

/* 小跳：整体升起靠 body 和双腿同时写 ty —— 六个骨都是根骨，
 * 只有一起抬才是「跳」，单写 body 会把人拉长。2 s 一循环。 */
const jump = {
  id: 'jump',
  name: '小跳',
  nameEn: 'Jump',
  duration: 2,
  loop: true,
  keys: [
    { t: 0.00, pose: {}, face: {} },
    { t: 0.30, pose: { body: { ty: -0.35 }, rleg: { ty: -0.35, bend: 0.85 }, lleg: { ty: -0.35, bend: 0.85 },
      rarm: { rz: 0.35, rx: -0.25 }, larm: { rz: -0.35, rx: -0.25 } }, face: {} },
    { t: 0.55, pose: { body: { ty: 0.85 }, rleg: { ty: 0.85, bend: -0.12 }, lleg: { ty: 0.85, bend: -0.12 },
      rarm: { rz: -2.35, bend: -0.20 }, larm: { rz: 2.35, bend: 0.20 } }, face: { blinkL: 0.6, blinkR: 0.6 } },
    { t: 0.78, pose: { body: { ty: 1.05 }, rleg: { ty: 1.05, bend: 0.30 }, lleg: { ty: 1.05, bend: 0.42 },
      rarm: { rz: -2.45, bend: -0.20 }, larm: { rz: 2.45, bend: 0.20 } }, face: {} },
    { t: 1.05, pose: { body: { ty: -0.42 }, rleg: { ty: -0.42, bend: 0.70 }, lleg: { ty: -0.42, bend: 0.70 },
      rarm: { rz: -0.5 }, larm: { rz: 0.5 } }, face: { blinkL: 0.8, blinkR: 0.8 } },
    { t: 1.40, pose: {}, face: {} },
  ],
};

/* 指：右臂向前平举停在身前，头跟着看过去。2.5 s，停住的时间比动的长。 */
const point = {
  id: 'point',
  name: '指',
  nameEn: 'Point',
  duration: 2.5,
  loop: true,
  keys: [
    { t: 0.00, pose: {}, face: {} },
    { t: 0.35, pose: { rarm: { rx: 1.36, rz: -0.38 }, head: { ry: -0.18 } },
      face: { gaze: { x: 0.15, y: -0.05 } } },
    { t: 1.70, pose: { rarm: { rx: 1.39, rz: -0.40 }, head: { ry: -0.20 } },
      face: { gaze: { x: 0.2, y: -0.05 } } },
    { t: 2.10, pose: {}, face: {} },
  ],
};

/* 拍手：双臂向中线收拢再分开。没有肘关节，只能靠 rz 让两只手在胸前相遇，
 * 幅度给大了会插进躯干，0.9 是看着刚好碰上的位置。0.6 s 一次。 */
const clap = {
  id: 'clap',
  name: '拍手',
  nameEn: 'Clap',
  duration: 0.6,
  loop: true,
  keys: [
    { t: 0.00, pose: { rarm: { rx: 0.55, rz: 0.52 }, larm: { rx: 0.55, rz: -0.52 } }, face: {} },
    { t: 0.16, pose: { rarm: { rx: 0.55, rz: 0.90 }, larm: { rx: 0.55, rz: -0.90 } }, face: { blinkL: 0.35, blinkR: 0.35 } },
    { t: 0.34, pose: { rarm: { rx: 0.55, rz: 0.52 }, larm: { rx: 0.55, rz: -0.52 } }, face: {} },
  ],
};

/* 歪头：只动头，幅度小但最像「有反应」。2.5 s 里大半时间保持歪着。 */
const tilt = {
  id: 'tilt',
  name: '歪头',
  nameEn: 'Head tilt',
  duration: 2.5,
  loop: true,
  keys: [
    { t: 0.00, pose: { head: {} }, face: {} },
    { t: 0.40, pose: { head: { rz: 0.30, ry: 0.10 } }, face: { gaze: { x: 0.12, y: 0.05 } } },
    { t: 1.85, pose: { head: { rz: 0.34, ry: 0.13 } }, face: { gaze: { x: 0.16, y: 0.02 } } },
    { t: 2.20, pose: { head: {} }, face: {} },
  ],
};

/* 原地走：腿前后交替、手臂反相摆。一个周期两步，1.2 s。 */
const strut = {
  id: 'strut',
  name: '原地走',
  nameEn: 'Walk in place',
  duration: 1.2,
  loop: true,
  keys: [
    { t: 0.00, pose: {}, face: {} },
    { t: 0.30, pose: { rleg: { rx: 0.42, bend: -0.10 }, lleg: { rx: -0.38, bend: 0.78 }, rarm: { rx: -0.30 }, larm: { rx: 0.30 }, body: { ry: 0.05 } }, face: {} },
    { t: 0.60, pose: { rleg: { bend: 0.35 }, lleg: { bend: 0.45 } }, face: {} },
    { t: 0.90, pose: { rleg: { rx: -0.38, bend: 0.78 }, lleg: { rx: 0.42, bend: -0.10 }, rarm: { rx: 0.30 }, larm: { rx: -0.30 }, body: { ry: -0.05 } }, face: {} },
  ],
};

export const talk = makeTalk();
export const ACTIONS = [wave, talk, nod, look, bow, jump, point, clap, tilt, strut];
export const ACTION_BY_ID = Object.fromEntries(ACTIONS.map((a) => [a.id, a]));

/* 供 UI 用：第一项是「不编排」，回到纯 idle */
export const ACTION_OPTIONS = [
  { id: 'idle', name: '自动待机', nameEn: 'Idle' },
  ...ACTIONS.map((a) => ({ id: a.id, name: a.name, nameEn: a.nameEn })),
];
