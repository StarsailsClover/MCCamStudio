/* 骨架：7 个刚体关节，各自绕枢轴转，子骨继承父骨位移
 *
 * 这是「真骨骼树」的前身：现在的层级只有一层（躯干 → 头 / 双臂），
 * 腿挂在根上（原版行为：躯干浮沉时腿不动）。
 * 后续接 Bedrock geometry 时，把 PIVOT / PARENT 换成解析结果，
 * buildBoneMatrices 的累乘逻辑和着色器的 uBones 数组都不用动。
 */
//    GitHub@StarsailsClover
import { mat } from './mat4.js';
import { BONES, BEND_POINT } from './charGeom.js';

export { BONES };

/* 枢轴（模型单位：1 texel = 1 单位，y 向上，脚底 y = 0）
 * head / 手臂取原版 Java 模型的肩颈位置，腿在胯 (y = 12)；
 * 手臂 x = ±5 而不是臂盒中心 ±6，这是原版设定，摆臂时臂会向内收一点。
 */
export const PIVOT = {
  head: [0, 24, 0],
  body: [0, 12, 0],
  rarm: [-5, 22, 0],
  larm: [5, 22, 0],
  rleg: [-2, 12, 0],
  lleg: [2, 12, 0],
  /* 手掌的枢轴在腕口（臂盒底边 y = 12），x 与肩同一条线，
   * 这样绕任何轴转手掌都是绕腕部转，不会绕着掌心外的空气转 */
  rhand: [-5, 12, 0],
};

/* 父骨：null = 挂在根上 */
export const PARENT = {
  head: 'body',
  body: null,
  rarm: 'body',
  larm: 'body',
  rleg: null,
  lleg: null,
  rhand: 'rarm',
};

/* 求值顺序必须是拓扑序（父在子前） */
const EVAL_ORDER = ['body', 'head', 'rarm', 'rhand', 'larm', 'rleg', 'lleg'];

const SLOT = Object.fromEntries(BONES.map((n, i) => [n, i]));
const STRIDE = 16;

/* 手掌在弯折之后的位置：臂的下半段是顶点着色器绕折点折的，手掌作为一块
 * 独立的几何不带那个折角，只能把同一个变换乘进它自己的矩阵里 —— 否则一弯肘，
 * 手掌就留在原地、和腕口断开。矩阵 = 臂 · 绕折点转 · 手掌局部。 */
const BENDS_WITH = { rhand: { bone: 'rarm', pivotY: BEND_POINT.arm } };

/* 一个骨的局部变换：三轴旋转（弧度）+ 模型空间绝对平移 */
/* bend 不参与骨矩阵：它由顶点着色器在模型空间里折肢体下半段，见 BEND_POINT。
 * 放进 FIELDS 只是为了让 normalizePose / mergePose 别把它丢掉。 */
const FIELDS = ['rx', 'ry', 'rz', 'tx', 'ty', 'tz', 'bend'];

function localMatrix(name, p) {
  if (!p) return mat.pivotTrs(PIVOT[name]);
  return mat.pivotTrs(
    PIVOT[name],
    p.rx || 0, p.ry || 0, p.rz || 0,
    [p.tx || 0, p.ty || 0, p.tz || 0],
  );
}

/* 把 pose 求值成一排 6 个 mat4（列主序，每个 16 float），直接喂给后端 */
export function buildBoneMatrices(pose, out = new Float32Array(BONES.length * STRIDE)) {
  const world = {};
  for (const name of EVAL_ORDER) {
    const local = localMatrix(name, pose && pose[name]);
    const parent = PARENT[name];
    let m = parent ? mat.mul(world[parent], local) : local;
    const bend = BENDS_WITH[name];
    if (bend) {
      const ang = (pose && pose[bend.bone] && pose[bend.bone].bend) || 0;
      if (ang) m = mat.mul(mat.mul(world[bend.bone], mat.pivotTrs([0, bend.pivotY, 0], ang)), local);
    }
    world[name] = m;
    out.set(m, SLOT[name] * STRIDE);
  }
  return out;
}

/* 静止姿态：每骨零变换 */
export function restPose() {
  const p = {};
  for (const n of BONES) p[n] = { rx: 0, ry: 0, rz: 0, tx: 0, ty: 0, tz: 0, bend: 0 };
  return p;
}

/* 把扁平参数（旧接口的 headPitch / headYaw）合成一份 pose */
export function poseFromHead(headPitch = 0, headYaw = 0) {
  const p = restPose();
  p.head.rx = headPitch;
  p.head.ry = headYaw;
  return p;
}

/* 归一化：允许调用方只给部分骨、只给部分轴 */
export function normalizePose(pose) {
  const out = restPose();
  if (!pose) return out;
  for (const n of BONES) {
    const src = pose[n];
    if (!src) continue;
    for (const f of FIELDS) if (src[f]) out[n][f] = src[f];
  }
  return out;
}

/* 合成多个 pose（后面的覆盖前面的），用于「基础站姿 + 叠加动作」 */
export function mergePose(...poses) {
  const out = restPose();
  for (const p of poses) {
    if (!p) continue;
    for (const n of BONES) {
      const src = p[n];
      if (!src) continue;
      for (const f of FIELDS) if (src[f]) out[n][f] += src[f];
    }
  }
  return out;
}

/* ── idle：呼吸式微动，消掉「标本感」 ──
 * 幅度取自参考片实测（角色本体几乎不动），所以都压得很小：
 * 手臂肩关节 ±1.8°、相位错开 0.4π、周期 4.2s；
 * 躯干上下 ±0.12 单位、周期 2.8s，与手臂错相；
 * 头叠加 ±0.6° 微摆、周期 5.5s，外加一个可调歪头。
 */
const DEG = Math.PI / 180;

export function idlePose(t, o = {}) {
  const armAmp = (o.armDeg ?? 1.8) * DEG;
  const bobAmp = o.bob ?? 0.12;
  const headAmp = (o.headDeg ?? 0.6) * DEG;
  const tilt = o.tilt ?? 0;
  const wA = (Math.PI * 2) / (o.armPeriod ?? 4.2);
  const wB = (Math.PI * 2) / (o.bobPeriod ?? 2.8);
  const wH = (Math.PI * 2) / (o.headPeriod ?? 5.5);
  const p = restPose();
  /* 躯干上下浮沉，头与双臂通过层级继承跟上去，腿留在原地 */
  p.body.ty = bobAmp * Math.sin(wB * t);
  /* pitch：基准低头角（度），导出成片时用得上；再叠 ±headAmp 的微摆 */
  p.head.rx = (o.pitch ?? 0) * DEG + headAmp * Math.sin(wH * t);
  p.head.ry = headAmp * 0.8 * Math.sin(wH * t * 0.7 + 1.1);
  p.head.rz = tilt;
  /* rz 外张一点点，既让手臂离开躯干侧面（共面会 z-fight），也带点生气 */
  p.rarm.rx = armAmp * Math.sin(wA * t);
  p.rarm.rz = -0.02;
  p.larm.rx = armAmp * Math.sin(wA * t + 0.4 * Math.PI);
  p.larm.rz = 0.02;
  return p;
}
