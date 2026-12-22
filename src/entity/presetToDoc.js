/* 原版实体骨架 → ModelDoc（`mccs:model@1`，`model_format: 'modded_entity'`）
 *
 * 坐标沿用 Java ModelPart / 本仓库 `src/entity/*` 的实体模型空间：
 *   - 1/16 方块为单位，y 向下为正（头顶 -8、脚底 +24）；
 *   - 组 = 骨骼：`origin` 是 PartPose 枢轴，`rotation` 是静态 PartPose 旋转（度，Z→Y→X）；
 *   - 组里的立方体坐标是「模型空间绝对坐标」：盒子局部坐标 + 枢轴（宝宝村民的 prePivot 一并烘进去，
 *     盒子的 preRot 存在立方体自己的 `rotation` / `origin` 上）；
 *   - 面 UV 直接按原版 `boxUV({u,v,w,h,d})` 展开表写进六个面（texel），`mirror` 走 `mirror_uv`；
 *     膨胀（盔甲/毛层 grow）已经把 `from/to` 写成膨胀后的几何，UV 仍按原始 `uv` 尺寸算。
 *
 * 骨头与片段：
 *   - 僵尸 / 尸壳 / 溺尸的双臂默认前举 -90° 烘进组静态 rotation，片段只叠增量（与原版
 *     `AnimationUtils.animateZombieArms` 的 base xRot 一致）；
 *   - 苦力怕的片段通道按 `mapPose('creeper', …)` 的对角相位映射到 leg_fl/fr/bl/br；
 *   - 其余片段通道按同名骨骼上屏（村民没有 right_arm/left_arm 的通道自然忽略）。
 *
 * 输出是标准 ModelDoc，可直接 `toBBModel` / `parseBBModel` 往返；`modelMesh.js` 消费它出网格。
 */
//    GitHub@StarsailsClover

import {
  createModel, createGroup, createCube, createFace, createTexture, createAnimation, createKeyframe,
  normalizeModel, FACE_NAMES,
} from '../model/doc.js';
import { boxUV } from './boxUV.js';
import { rigFor } from './parts.js';
import { CLIPS } from './clips.js';

/* 与 `entity/boxUV.js` 的 DIRS 一致（顺序决定网格面顺序，和旧 buildRig 对齐） */
const BOX_DIRS = ['up', 'down', 'west', 'north', 'east', 'south'];

/* 每个实体默认带哪些片段（来自旧 EntityStudio 的可用片段集合） */
const CLIPS_BY_KIND = {
  creeper: ['idle', 'walk', 'run', 'ignite'],
  horse: ['idle', 'horse_walk'],
  armor_stand: ['idle', 'walk', 'run', 'wave'],
  default: ['idle', 'walk', 'run', 'wave', 'shoot', 'ignite', 'look'],
};

const ZOMBIE_KINDS = new Set(['zombie', 'husk', 'drowned']);

/* 苦力怕通道映射：与 parts.js mapPose('creeper') 相同（右臂 → 左后腿，以此类推） */
function mapChannel(kind, channel) {
  if (kind !== 'creeper') return channel;
  if (channel === 'rarm' || channel === 'right_arm') return 'leg_bl';
  if (channel === 'larm' || channel === 'left_arm') return 'leg_br';
  if (channel === 'rleg' || channel === 'right_leg') return 'leg_fl';
  if (channel === 'lleg' || channel === 'left_leg') return 'leg_fr';
  return channel;
}

/* 一个片段 → ModelDoc animation（rotation 通道，linear 关键帧，与旧 clips 的 [[t,rx,ry,rz]] 一一对应） */
export function clipToDocAnimation(clipName, clip, { kind = 'zombie', bones = null } = {}) {
  const animators = {};
  const parts = clip?.parts || {};
  const add = (bone, time, a) => {
    if (bones && !bones.has(bone)) return;
    if (!animators[bone]) animators[bone] = { name: bone, keyframes: [] };
    animators[bone].keyframes.push(createKeyframe({
      channel: 'rotation', time: +(+time).toFixed(6), interpolation: 'linear',
      data_points: [{ x: a[0] || 0, y: a[1] || 0, z: a[2] || 0 }],
    }));
  };
  /* 一个目标骨骼可能来自多个源通道（苦力怕同时给 right_arm 与 rarm 才会撞，正常不会）；
   * 按目标骨骼聚合，时间升序去重。
   * 僵尸 / 尸壳 / 溺尸：和旧 mapPose 一样，双臂片段值先叠 -90° 默认前举（原版 animateZombieArms）。 */
  const zombieArms = ZOMBIE_KINDS.has(kind);
  const tracks = new Map();
  for (const [channel, track] of Object.entries(parts)) {
    const target = mapChannel(kind, channel);
    if (bones && !bones.has(target)) continue;
    const armBase = zombieArms && (target === 'right_arm' || target === 'left_arm') ? -90 : 0;
    for (const row of track) {
      const [t, x = 0, y = 0, z = 0] = row;
      const key = `${target}@${(+t).toFixed(6)}`;
      const cur = tracks.get(key) || { bone: target, time: +t, v: [0, 0, 0] };
      cur.v = [x + armBase, y, z];
      tracks.set(key, cur);
    }
  }
  if (zombieArms && (!bones || bones.has('right_arm') || bones.has('left_arm'))) {
    const len = +(clip?.length || 1).toFixed(6);
    for (const arm of ['right_arm', 'left_arm']) {
      if (bones && !bones.has(arm)) continue;
      if (tracks.has(`${arm}@0.000000`) || tracks.has(`${arm}@${len.toFixed(6)}`) || [...tracks.values()].some((t) => t.bone === arm)) continue;
      /* 片段里没有手臂通道：Constant -90° 静态保持 */
      tracks.set(`${arm}@0`, { bone: arm, time: 0, v: [-90, 0, 0] });
      tracks.set(`${arm}@${len}`, { bone: arm, time: len, v: [-90, 0, 0] });
    }
  }
  for (const { bone, time, v } of tracks.values()) add(bone, time, v);
  /* 苦力怕没有手臂通道时，原版 mapPose 的兜底：leg_br 跟 leg_fl 同相、leg_bl 跟 leg_fr 同相 */
  if (kind === 'creeper') {
    const hasR = !!(parts.rarm || parts.right_arm);
    const hasL = !!(parts.larm || parts.left_arm);
    const copy = (from, to) => {
      if (!animators[from]) return;
      animators[to] = {
        name: to,
        keyframes: animators[from].keyframes.map((k) => ({ ...k, uuid: createKeyframe({}).uuid, data_points: k.data_points.map((p) => ({ ...p })) })),
      };
    };
    if (!hasL) copy('leg_fl', 'leg_br');
    if (!hasR) copy('leg_fr', 'leg_bl');
  }
  for (const bone of Object.keys(animators)) animators[bone].keyframes.sort((a, b) => a.time - b.time);
  return createAnimation({
    name: clipName,
    loop: 'loop',
    override: false,
    length: clip?.length || 1,
    snapping: 24,
    animators,
  });
}

/* parts（rigFor 的输出）→ ModelDoc
 * options: { kind = 'zombie', baby = false, parts = null, clips = null, clipNames = null }
 */
export function presetToDoc(kind = 'zombie', options = {}) {
  const baby = !!options.baby;
  const parts = options.parts || rigFor(kind, { baby });
  const name = kind === 'villager' && baby ? 'villager_baby' : kind;
  const doc = createModel({
    name,
    model_format: 'modded_entity',
    resolution: { width: 64, height: 64 },
    box_uv: false,
  });
  const texture = createTexture({
    name: `${kind}.png`, width: 64, height: 64, uv_width: 64, uv_height: 64, particle: true, source: null,
  });
  doc.textures = [texture];
  doc.elements = [];
  doc.outliner = [];

  const bones = new Set(parts.map((p) => p.name));
  const zombieArms = ZOMBIE_KINDS.has(kind);

  for (const p of parts) {
    const pose = (p.pose || [0, 0, 0]).slice();
    const rot = (p.rot || [0, 0, 0]).slice();
    const group = createGroup({ name: p.name, origin: pose, rotation: rot, children: [] });
    const rawBoxes = p.boxes || [{ tex: p.tex, box: p.box, mirror: p.mirrorLike ? false : !!p.mirror }];
    /* mirrorLike 是旧 parts 表的标记但旧 buildRig 不消费它（只认 b.mirror）——这里保持一致 */
    rawBoxes.forEach((b, bi) => {
      const [u, v] = b.tex || [0, 0];
      const [bx, by, bz, bw, bh, bd] = b.box;
      const uvDim = { w: b.uv?.w ?? bw, h: b.uv?.h ?? bh, d: b.uv?.d ?? bd };
      const rects = boxUV({ u, v, w: uvDim.w, h: uvDim.h, d: uvDim.d });
      const pv = b.prePivot ? b.prePivot.slice() : [0, 0, 0];
      const preRot = b.preRot ? b.preRot.slice() : [0, 0, 0];
      /* 绝对坐标：盒局部 + 枢轴（+ 宝宝村民 prePivot） */
      const from = [bx + pose[0] + pv[0], by + pose[1] + pv[1], bz + pose[2] + pv[2]];
      const to = [from[0] + bw, from[1] + bh, from[2] + bd];
      const origin = [pose[0] + pv[0], pose[1] + pv[1], pose[2] + pv[2]];
      const faces = {};
      for (const dir of BOX_DIRS) {
        const r = rects[dir];
        faces[dir] = createFace({ uv: [r[0], r[1], r[2], r[3]], texture: texture.uuid });
      }
      const cube = createCube({
        name: rawBoxes.length > 1 ? `${p.name}_${b.tag || bi + 1}` : p.name,
        box_uv: false,
        from, to, origin, rotation: preRot,
        inflate: 0, mirror_uv: !!b.mirror,
        faces,
      });
      doc.elements.push(cube);
      group.children.push(cube.uuid);
    });
    doc.outliner.push(group);
  }

  /* 片段 → 动画 */
  const sourceClips = options.clips || CLIPS;
  const names = options.clipNames || CLIPS_BY_KIND[kind] || CLIPS_BY_KIND.default;
  for (const clipName of names) {
    if (!sourceClips[clipName]) continue;
    doc.animations.push(clipToDocAnimation(clipName, sourceClips[clipName], { kind, bones }));
  }
  return normalizeModel(doc);
}

/* 便捷：按实体取预设并保留贴图 data URL / URL（不写进 ModelDoc.source 的语义由调用方决定） */
export function entityDocName(kind, { baby = false } = {}) {
  return kind === 'villager' && baby ? 'villager_baby' : kind;
}