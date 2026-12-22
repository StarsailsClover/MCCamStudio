/* B3 实体骨骼 ModelDoc 回归（纯 node）
 *
 * 覆盖：
 *   1. presetToDoc：人形 / 骷髅 / 苦力怕 / 村民 / 幼年村民 / 玩家粗细臂 / 盔甲架 / 马 / 猪牛鸡 → 组树=骨骼、origin=pivot、boxUV 面 UV、镜像、inflate、动画表；
 *   2. modelMesh vs 旧 buildRig：所有实体 × 所有内置片段 × 9 个时间点，面数/顺序/角点/UV 逐字段相等（max diff = 0）；
 *      并做一次软件光栅化 RMSE（isometric 正交、flat shading），阈值 ≤ 0.01；
 *   3. docAnim：linear / step / catmullrom / bezier（自定义手柄） / loop / hold / position / scale；
 *   4. docEdit：renameBone 迁移动画键、patchBone、重命名保留动画、addBone/addCubeToGroup/removeNode/reparentNode（含防环）、
 *      setKeyframe/patchKeyframe/removeKeyframe/clearBoneChannel、addAnimation/removeAnimation/patchAnimation、不可变性；
 *   5. bbmodel 5.0 往返（组/立方体 UV/贴图 uuid/动画键名迁移/关键帧插值手柄/name/model_format）；
 *   6. exportMcse：Java 模型类源码（PartPose / CubeListBuilder / addBox / inflate / mirror / 子骨骼）、动画 JSON 表、PNG 贴图、patch-lines、zip。
 */
//    GitHub@StarsailsClover
import { presetToDoc } from '../src/entity/presetToDoc.js';
import { buildEntityMesh, meshBounds, applyBone } from '../src/entity/modelMesh.js';
import { sampleDocPose, animationTime, boneTrack, findAnimation } from '../src/entity/docAnim.js';
import * as DE from '../src/entity/docEdit.js';
import { buildRig } from '../src/entity/rig.js';
import { rigFor, mapPose } from '../src/entity/parts.js';
import { CLIPS } from '../src/entity/clips.js';
import { poseAt } from '../src/entity/anim.js';
import { toBBModel, parseBBModel } from '../src/model/bbmodel.js';
import { exportAnimationTable, exportEntityJavaClass, buildEntityMcsePack, cubeUvBox, javaIdent, entityClassName } from '../src/entity/exportMcse.js';
import { normalizeModel, outlinerGroups, outlinerCubes } from '../src/model/doc.js';

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('  FAIL', m); } };
const eq = (a, b, m) => ok(Object.is(a, b), `${m}: ${JSON.stringify(a)} !== ${JSON.stringify(b)}`);
const close = (a, b, eps = 1e-6, m = '') => ok(Math.abs(a - b) <= eps, `${m}: ${a} vs ${b}`);
const maxDiffFaces = (A, B) => {
  if (A.length !== B.length) return { count: A.length, b: B.length, diff: Infinity };
  let d = 0;
  for (let i = 0; i < A.length; i++) {
    if (A[i].part !== B[i].part || A[i].dir !== B[i].dir) return { order: i, diff: Infinity };
    for (let k = 0; k < 4; k++) {
      for (let j = 0; j < 3; j++) d = Math.max(d, Math.abs(A[i].corners[k][j] - B[i].corners[k][j]));
      for (let j = 0; j < 2; j++) d = Math.max(d, Math.abs((A[i].uvs[k]?.[j] ?? 0) - (B[i].uvs[k]?.[j] ?? 0)));
    }
  }
  return { diff: d };
};

/* ── 软件光栅器：把面数组画到 RGBA 缓冲，算两幅图的 RMSE ── */
const DIR_COLOR = {
  up: [255, 240, 200], down: [110, 100, 90], north: [200, 90, 90], south: [90, 160, 210], east: [90, 200, 120], west: [210, 190, 90],
};
function rasterize(faces, W = 96, H = 96) {
  const buf = new Uint8Array(W * H * 4);
  const TY = 1.5;
  const proj = (c) => {
    const wx = c[0] / 16, wy = TY - c[1] / 16, wz = c[2] / 16;
    return [W / 2 + (wx * 0.78 - wz * 0.62) * 36, H * 0.62 - (wy - 0.95) * 64 + (wx * 0.35 + wz * 0.3) * 16, wz * 0.3 + wx * 0.4];
  };
  const sorted = faces.map((f) => {
    const p = f.corners.map(proj);
    return { f, p, depth: p.reduce((s, q) => s + q[2], 0) / 4 };
  }).sort((a, b) => b.depth - a.depth);
  const fillTri = (a, b, c, col) => {
    const minx = Math.max(0, Math.floor(Math.min(a[0], b[0], c[0])));
    const maxx = Math.min(W - 1, Math.ceil(Math.max(a[0], b[0], c[0])));
    const miny = Math.max(0, Math.floor(Math.min(a[1], b[1], c[1])));
    const maxy = Math.min(H - 1, Math.ceil(Math.max(a[1], b[1], c[1])));
    const d = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1]);
    if (Math.abs(d) < 1e-9) return;
    for (let y = miny; y <= maxy; y++) for (let x = minx; x <= maxx; x++) {
      const w0 = ((b[1] - c[1]) * (x + 0.5 - c[0]) + (c[0] - b[0]) * (y + 0.5 - c[1])) / d;
      const w1 = ((c[1] - a[1]) * (x + 0.5 - c[0]) + (a[0] - c[0]) * (y + 0.5 - c[1])) / d;
      const w2 = 1 - w0 - w1;
      if (w0 < 0 || w1 < 0 || w2 < 0) continue;
      const i = (y * W + x) * 4;
      buf[i] = col[0]; buf[i + 1] = col[1]; buf[i + 2] = col[2]; buf[i + 3] = 255;
    }
  };
  for (const { f, p } of sorted) {
    const col = DIR_COLOR[f.dir] || [180, 180, 180];
    fillTri(p[0], p[1], p[2], col); fillTri(p[0], p[2], p[3], col);
  }
  return buf;
}
function rmse(a, b) {
  let s = 0;
  for (let i = 0; i < a.length; i++) { const d = a[i] - b[i]; s += d * d; }
  return Math.sqrt(s / a.length);
}

/* ─────────────────────────── 1) 预设结构 ─────────────────────────── */
{
  const doc = presetToDoc('zombie');
  eq(doc.name, 'zombie', 'doc.name');
  eq(doc.model_format, 'modded_entity', 'model_format');
  eq(doc.outliner.length, 7, '僵尸 7 根骨骼');
  eq(doc.elements.length, 7, '僵尸 7 个立方体（含 hat）');
  eq(doc.textures.length, 1, '一张贴图');
  eq(doc.textures[0].name, 'zombie.png', '贴图名');
  const head = outlinerGroups(doc).find((g) => g.name === 'head');
  const body = outlinerGroups(doc).find((g) => g.name === 'body');
  const rArm = outlinerGroups(doc).find((g) => g.name === 'right_arm');
  ok(head && body && rArm, '有 head/body/right_arm');
  eq(JSON.stringify(head.origin), '[0,0,0]', '头枢轴 (0,0,0)');
  eq(JSON.stringify(rArm.origin), '[-5,2,0]', '右臂枢轴 (-5,2,0)');
  eq(JSON.stringify(rArm.rotation), '[0,0,0]', '僵尸右臂静态 rotation 0（-90° 前举属于动画通道）');
  const headCube = outlinerCubes(doc).find((c) => c.name === 'head');
  eq(JSON.stringify(headCube.from), '[-4,-8,-4]', '头盒绝对 from');
  eq(JSON.stringify(headCube.to), '[4,0,4]', '头盒绝对 to');
  eq(headCube.faces.north.texture, doc.textures[0].uuid, '面绑定贴图 uuid');
  eq(JSON.stringify(headCube.faces.north.uv), '[8,8,16,16]', '头 north 面 UV (8,8)-(16,16)');
  eq(JSON.stringify(headCube.faces.up.uv), '[8,0,16,8]', '头 up 面 UV');
  eq(doc.animations.map((a) => a.name).join(','), 'idle,walk,run,wave,shoot,ignite,look', '僵尸片段表');
  const walk = doc.animations.find((a) => a.name === 'walk');
  eq(walk.loop, 'loop', '片段 loop');
  eq(walk.length, 1, 'walk 1s');
  eq(walk.animators.right_arm.keyframes.length, 3, 'walk right_arm 3 个关键帧');
  eq(walk.animators.right_arm.keyframes[1].time, 0.5, 'walk 中点 0.5s');
  eq(JSON.stringify(walk.animators.right_arm.keyframes[0].data_points[0]), '{"x":-60,"y":0,"z":0}', 'walk 首帧 x=-60（前举 -90 + 摆臂 30）');
  /* 玩家粗细臂 */
  const slim = presetToDoc('player_slim');
  const slimRA = outlinerCubes(slim).find((c) => c.name === 'right_arm');
  close(slimRA.to[0] - slimRA.from[0], 3, 1e-9, '细臂宽 3');
  const classic = presetToDoc('player');
  const classicRA = outlinerCubes(classic).find((c) => c.name === 'right_arm');
  close(classicRA.to[0] - classicRA.from[0], 4, 1e-9, '粗臂宽 4');
  const leftSlim = outlinerCubes(slim).find((c) => c.name === 'left_arm');
  close(leftSlim.from[0], 4, 1e-9, '细臂左臂内缘 x=4（贴住身体）');
  /* 骷髅 / 苦力怕 / 村民 / 幼年 / 马 */
  eq(presetToDoc('skeleton').outliner.length, 6, '骷髅 6 骨（无 hat）');
  eq(presetToDoc('creeper').animations.map((a) => a.name).join(','), 'idle,walk,run,ignite', '苦力怕片段表');
  const cr = presetToDoc('creeper');
  const crRun = cr.animations.find((a) => a.name === 'run');
  eq(JSON.stringify(crRun.animators.leg_bl.keyframes[0].data_points[0]), '{"x":55,"y":0,"z":0}', '苦力怕 right_arm→leg_bl');
  const crIgn = cr.animations.find((a) => a.name === 'ignite');
  eq(JSON.stringify(crIgn.animators.leg_br.keyframes[1].data_points[0]), '{"x":5,"y":0,"z":0}', '苦力怕 ignite leg_br 跟 leg_fl 同相');
  const vil = presetToDoc('villager');
  eq(vil.animations.find((a) => a.name === 'look').animators.head.keyframes.length, 5, '村民 look 5 帧');
  const baby = presetToDoc('villager', { baby: true });
  eq(baby.name, 'villager_baby', '幼年村民文档名');
  eq(baby.outliner.length, 6, '幼年村民 6 骨（含 bb_main）');
  const bArms = outlinerCubes(baby).filter((c) => c.name.startsWith('arms_'));
  ok(bArms.length === 3 && bArms.every((c) => Math.abs(c.rotation[0] + 60) < 1e-9), '宝宝村民手臂 3 盒 preRot -60°');
  const b0 = bArms.find((c) => c.name === 'arms_1');
  eq(JSON.stringify(b0.origin), '[-3,18.9025,-0.9599]', '宝宝村民 prePivot + arms 枢轴');
  const horse = presetToDoc('horse');
  eq(horse.outliner.length, 7, '马 7 骨');
  eq(horse.animations.map((a) => a.name).join(','), 'idle,horse_walk', '马片段表');
  const hBody = outlinerCubes(horse).find((c) => c.name === 'body');
  close(hBody.to[0] - hBody.from[0], 10.1, 1e-9, '马身几何 10+0.05×2');
  eq(JSON.stringify(hBody.faces.north.uv), JSON.stringify([22, 54, 32, 64]), '马身 north UV 用原始 10×10×22 展开');
  const hHead = outlinerCubes(horse).filter((c) => c.name.startsWith('head_parts_'));
  ok(hHead.length === 6, '马头 6 个盒子');
  eq(hHead.filter((c) => c.mirror_uv).length, 0, '马头无 mirror（只有左腿 mirror）');
  const hLeg = outlinerCubes(horse).find((c) => c.name === 'left_hind_leg');
  ok(hLeg.mirror_uv === true, '马左后腿 mirror_uv');
  for (const kind of ['pig', 'cow', 'sheep', 'chicken']) {
    const d = presetToDoc(kind);
    ok(d.outliner.length >= 5 && d.elements.length >= 5, `${kind} 预设 ${d.outliner.length} 骨 / ${d.elements.length} 盒`);
  }
}

/* ─────────────────────────── 2) 网格 vs 旧 buildRig + RMSE ─────────────────────────── */
{
  let worst = 0, worstName = '';
  let rmseMax = 0, rmseCases = 0;
  const kinds = ['zombie', 'husk', 'drowned', 'skeleton', 'stray', 'wither_skeleton', 'creeper', 'villager', 'player', 'player_slim', 'armor_stand', 'horse', 'pig', 'cow', 'chicken'];
  for (const kind of kinds) {
    const doc = presetToDoc(kind);
    for (const anim of doc.animations) {
      const clip = CLIPS[anim.name];
      if (!clip) continue;
      for (let ti = 0; ti <= 8; ti++) {
        const t = anim.length * ti / 8;
        const a = buildEntityMesh(doc, sampleDocPose(doc, anim.name, t));
        const b = buildRig(rigFor(kind), mapPose(kind, poseAt(clip, t)));
        const r = maxDiffFaces(a, b);
        if (r.diff > worst) { worst = r.diff; worstName = `${kind}/${anim.name}@${t.toFixed(3)} ${JSON.stringify(r)}`; }
        /* 软件光栅 RMSE：抽每个片段 1 个中间时刻 */
        if (ti === 3) {
          const ra = rasterize(a), rb = rasterize(b);
          let nonzero = 0; for (let i = 3; i < ra.length; i += 4) if (ra[i]) nonzero++;
          ok(nonzero > 300, `${kind}/${anim.name} 光栅有像素 ${nonzero}`);
          const e = rmse(ra, rb);
          rmseMax = Math.max(rmseMax, e); rmseCases++;
        }
      }
    }
  }
  ok(worst < 1e-9, `所有实体×片段×时间点 modelMesh == buildRig（worst=${worst} ${worstName}）`);
  ok(rmseMax <= 0.01, `光栅化 RMSE 最大 ${rmseMax.toFixed(4)}（${rmseCases} 个片段时刻，阈值 0.01）`);
  /* 宝宝村民（legacy 走 buildRig(BABY_VILLAGER) 没有 mapPose 特殊） */
  {
    const doc = presetToDoc('villager', { baby: true });
    for (let ti = 0; ti <= 4; ti++) {
      const t = ti * 0.25;
      const a = buildEntityMesh(doc, {});
      const b = buildRig(rigFor('villager', { baby: true }), {});
      close(maxDiffFaces(a, b).diff, 0, 1e-9, `幼年村民静态网格 t=${t}`);
      break;
    }
    ok(buildEntityMesh(doc, {}).length === 66, '幼年村民 66 面');
  }
  /* 每根骨骼绕自己 pivot 转 90°：新骨骼绕 pivot 顶点断言 */
  {
    const doc = presetToDoc('zombie');
    const base = buildEntityMesh(doc, {});
    const turned = buildEntityMesh(doc, { head: { rotation: [0, 90, 0], position: [0, 0, 0], scale: [1, 1, 1] } });
    const hb = base.filter((f) => f.part === 'head').flatMap((f) => f.corners);
    const ht = turned.filter((f) => f.part === 'head').flatMap((f) => f.corners);
    const bb = base.filter((f) => f.part !== 'head').flatMap((f) => f.corners);
    const bt = turned.filter((f) => f.part !== 'head').flatMap((f) => f.corners);
    /* 头绕 (0,0,0) 转 90°：原来 x∈[-4,4], z∈[-4,4] 的盒子 → 仍占同样方形，但脸上某角点 (x=4,z=-4) → (x=-4,z=-4)（按 rotateAboutPivot y 轴公式） */
    const p = [4, -8, -4];
    const r = applyBone(p, outlinerGroups(doc).find((g) => g.name === 'head'), { rotation: [0, 90, 0], position: [0, 0, 0], scale: [1, 1, 1] });
    close(r[0], -4, 1e-6, '头绕 pivot 90° 后 x=-4'); close(r[2], -4, 1e-6, '头绕 pivot 90° 后 z=-4');
    ok(ht.some((c) => Math.hypot(c[0] - r[0], c[1] - r[1], c[2] - r[2]) < 1e-6), '网格里出现旋转后的头顶点');
    eq(JSON.stringify(bb), JSON.stringify(bt), '转头不影响身体其它骨骼顶点');
    /* 右臂绕自己枢轴 (-5,2,0) 转 90°：臂底边从下方摆到 z 方向 */
    const g = outlinerGroups(doc).find((x) => x.name === 'right_arm');
    const armBase = base.filter((f) => f.part === 'right_arm').flatMap((f) => f.corners);
    const armTurn = buildEntityMesh(doc, { right_arm: { rotation: [0, 90, 0], position: [0, 0, 0], scale: [1, 1, 1] } }).filter((f) => f.part === 'right_arm').flatMap((f) => f.corners);
    ok(armTurn.every((c, i) => Math.hypot(c[0] - armBase[i][0], c[1] - armBase[i][1], c[2] - armBase[i][2]) < 22), '右臂绕自己枢轴转动（不绕世界原点飞走）');
    const hg = outlinerGroups(doc).find((x) => x.name === 'head');
    const idPt = applyBone([4, -8, -4], hg, { rotation: [0, 0, 0], position: [0, 0, 0], scale: [1, 1, 1] });
    eq(idPt.join(','), '4,-8,-4', 'applyBone 恒等');
    /* 右臂静态 -90° 后绕枢轴再转动画 Y 90°：相对枢轴 (2,-4,-2) → Rx(-90) → (2,-2,4) → Ry(90) → (4,-2,-2) + 枢轴(-5,2,0) = (-1,0,-2) */
    const rot90 = applyBone([-3, -2, -2], g, { rotation: [0, 90, 0], position: [0, 0, 0], scale: [1, 1, 1] });
    close(rot90[0], -7, 1e-9, '右臂绕枢轴 Y90 后 x=-7'); close(rot90[1], -2, 1e-9, '右臂 y=-2'); close(rot90[2], -2, 1e-9, '右臂 z=-2');
    eq(hb.length, ht.length, '头顶点数不变');
  }
  /* 隐藏骨骼 / 隐藏立方体 / 位置与缩放通道 */
  {
    const doc = presetToDoc('zombie');
    const hidDoc = DE.patchBone(doc, outlinerGroups(doc).find((g) => g.name === 'hat').uuid, { visibility: false });
    eq(buildEntityMesh(hidDoc, {}).length, 36, '隐藏 hat 后 36 面');
    const cubeUuid = outlinerCubes(doc).find((c) => c.name === 'hat').uuid;
    const hidCube = DE.patchEntityCube(doc, cubeUuid, { visibility: false });
    eq(buildEntityMesh(hidCube, {}).length, 36, '隐藏 hat 立方体后 36 面');
    /* 位置通道：body 沿 x 平移 4 texel → body 全部顶点 +4，其它骨骼不动 */
    const a = buildEntityMesh(doc, {}).filter((f) => f.part === 'body').flatMap((f) => f.corners);
    const b = buildEntityMesh(doc, { body: { rotation: [0, 0, 0], position: [4, 0, 0], scale: [1, 1, 1] } }).filter((f) => f.part === 'body').flatMap((f) => f.corners);
    ok(a.every((c, i) => Math.abs(b[i][0] - c[0] - 4) < 1e-9 && Math.abs(b[i][1] - c[1]) < 1e-9), 'position 通道平移整根骨骼');
    /* 缩放通道：body 绕枢轴 (0,0,0) 放大 2 倍 */
    const sc = buildEntityMesh(doc, { body: { rotation: [0, 0, 0], position: [0, 0, 0], scale: [2, 2, 2] } }).filter((f) => f.part === 'body').flatMap((f) => f.corners);
    ok(a.every((c, i) => Math.abs(sc[i][0] - c[0] * 2) < 1e-9 && Math.abs(sc[i][1] - c[1] * 2) < 1e-9 && Math.abs(sc[i][2] - c[2] * 2) < 1e-9), 'scale 通道绕枢轴放大');
    const bounds = meshBounds(buildEntityMesh(doc, {}));
    ok(bounds.min[1] === -8 && bounds.max[1] === 24, '全身包围盒 y -8..24');
  }
  /* 镜像是带互换 + 面内翻 u（左腿与右腿同段 UV 不跳带） */
  {
    const doc = presetToDoc('zombie');
    const leftLeg = outlinerCubes(doc).filter((c) => c.name === 'left_leg')[0];
    ok(leftLeg.mirror_uv === false, '僵尸左腿（原版无 mirror 标记）');
    const pig = presetToDoc('pig');
    const lh = outlinerCubes(pig).find((c) => c.name === 'left_hind_leg');
    ok(lh.mirror_uv === true, '猪左后腿 mirror_uv');
    const faces = buildEntityMesh(pig, {}).filter((f) => f.part === 'left_hind_leg');
    const east = faces.find((f) => f.dir === 'east'), west = faces.find((f) => f.dir === 'west');
    eq(JSON.stringify(east.uv), JSON.stringify([0, 20, 4, 26]), 'mirror: east 取原 west 带 [0,20,4,26]');
    eq(JSON.stringify(west.uv), JSON.stringify([8, 20, 12, 26]), 'mirror: west 取原 east 带 [8,20,12,26]');
  }
}

/* ─────────────────────────── 3) 动画采样 ─────────────────────────── */
{
  const doc = presetToDoc('zombie');
  const idle = doc.animations.find((a) => a.name === 'idle');
  close(animationTime(idle, 1.2), 1.2, 1e-9, 'loop: t=1.2');
  close(animationTime(idle, 3.0), 0.6, 1e-9, 'loop: t=3.0 → 0.6');
  close(animationTime(idle, -0.6), 1.8, 1e-9, 'loop: 负时间回卷');
  /* 线性：walk right_arm [0:30, 0.5:-30] → t=0.25 = 0 */
  const p = sampleDocPose(doc, 'walk', 0.25);
  close(p.right_arm.rotation[0], -90, 1e-9, 'linear 中点 -90°（前举 + 摆臂 0）');
  close(sampleDocPose(doc, 'walk', 0.125).right_arm.rotation[0], -75, 1e-9, 'linear 1/4 点 -75°');
  /* 采样与旧 poseAt 在任意时刻一致（zombie walk/shoot/idle/wave） */
  for (const name of ['idle', 'walk', 'run', 'wave', 'shoot', 'ignite', 'look']) {
    const clip = CLIPS[name]; if (!clip || !doc.animations.some((a) => a.name === name)) continue;
    for (const t of [0, 0.13, 0.37, 0.71, clip.length * 0.99]) {
      const dp = sampleDocPose(doc, name, t);
      const lp = mapPose('zombie', poseAt(clip, t));
      for (const bone of Object.keys(dp)) {
        if (!lp[bone]) continue;
        for (let j = 0; j < 3; j++) close(dp[bone].rotation[j], lp[bone][j] || 0, 1e-6, `${name}/${bone}/${t}/axis${j}`);
      }
    }
  }
  /* step / catmullrom / bezier / hold */
  let d = presetToDoc('zombie');
  const uuid = d.animations.find((a) => a.name === 'idle').uuid;
  d = DE.addAnimation(d, { name: 'test', length: 1, loop: 'once' }).doc;
  d = DE.setKeyframe(d, 'test', 'head', 'rotation', 0, [0, 0, 0], 'step');
  d = DE.setKeyframe(d, 'test', 'head', 'rotation', 0.5, [10, 0, 0], 'linear');
  d = DE.setKeyframe(d, 'test', 'head', 'rotation', 1, [20, 0, 0], 'linear');
  close(sampleDocPose(d, 'test', 0.25).head.rotation[0], 0, 1e-9, 'step 保持左键值');
  close(sampleDocPose(d, 'test', 0.5).head.rotation[0], 10, 1e-9, 'step 到下一键');
  close(sampleDocPose(d, 'test', 0.75).head.rotation[0], 15, 1e-9, 'linear 段 15');
  eq(animationTime(findAnimation(d, 'test'), 3), 1, 'once 停在末帧');
  ok(sampleDocPose(d, 'test', 3).head.rotation[0] === 20, 'once 末帧值 20');
  /* hold / hold_on_last_frame */
  let dh = DE.patchAnimation(d, 'test', { loop: 'hold_on_last_frame' });
  eq(animationTime(findAnimation(dh, 'test'), 2.5), 1, 'hold_on_last_frame 停在末帧');
  dh = DE.patchAnimation(d, 'test', { loop: 'hold' });
  eq(animationTime(findAnimation(dh, 'test'), 2.5), 1, 'hold 停在末帧');
  /* catmullrom：三点 [0,0],[0.5,10],[1,0] 中点后 0.25 应 > 线性 5 且终段平滑；端切线为 0 */
  let dc = DE.addAnimation(d, { name: 'cr', length: 1, loop: 'once' }).doc;
  dc = DE.setKeyframe(dc, 'cr', 'head', 'rotation', 0, [0, 0, 0], 'catmullrom');
  dc = DE.setKeyframe(dc, 'cr', 'head', 'rotation', 0.5, [10, 0, 0], 'linear');
  dc = DE.setKeyframe(dc, 'cr', 'head', 'rotation', 1, [0, 0, 0], 'linear');
  const cr25 = sampleDocPose(dc, 'cr', 0.25).head.rotation[0];
  ok(cr25 > 5, `catmullrom 0.25 处 ${cr25.toFixed(3)} > 线性 5（起步切线来自邻键）`);
  const cr0 = sampleDocPose(dc, 'cr', 0).head.rotation[0], cr1 = sampleDocPose(dc, 'cr', 1).head.rotation[0];
  close(cr0, 0, 1e-9, 'catmullrom 端点 0'); close(cr1, 0, 1e-9, 'catmullrom 端点 1');
  close(sampleDocPose(dc, 'cr', 0.5).head.rotation[0], 10, 1e-9, 'catmullrom 命中关键帧');
  /* bezier：默认手柄缓入缓出；自定义手柄把控制值拉高 */
  let db = DE.addAnimation(d, { name: 'bz', length: 1, loop: 'once' }).doc;
  db = DE.setKeyframe(db, 'bz', 'head', 'rotation', 0, [0, 0, 0], 'bezier');
  db = DE.setKeyframe(db, 'bz', 'head', 'rotation', 1, [10, 0, 0], 'linear');
  const mid = sampleDocPose(db, 'bz', 0.5).head.rotation[0];
  close(mid, 5, 1e-3, 'bezier 默认对称手柄中点 = 5');
  const q = sampleDocPose(db, 'bz', 0.25).head.rotation[0];
  ok(q < 2.5, `bezier 默认缓入 0.25 处 ${q.toFixed(3)} < 线性 2.5`);
  let db2 = DE.patchKeyframe(db, 'bz', 'head', 'rotation', 0, { bezier_right_time: [0.33, 0.33, 0.33], bezier_right_value: [10, 10, 10] });
  const q2 = sampleDocPose(db2, 'bz', 0.25).head.rotation[0];
  ok(q2 > 5, `bezier 抬高右手柄后 0.25 处 ${q2.toFixed(3)} > 5（手柄生效）`);
  ok(q2 > sampleDocPose(db, 'bz', 0.25).head.rotation[0], '自定义手柄值高于默认');
  const kf0 = findAnimation(db2, 'bz').animators.head.keyframes.find((k) => k.time === 0);
  eq(kf0.interpolation, 'bezier', 'patchKeyframe 写回 interpolation');
  eq(kf0.bezier_right_value.join(','), '10,10,10', 'patchKeyframe 写回右手柄值');
  /* 未知动画返回空 pose */
  eq(JSON.stringify(sampleDocPose(doc, 'nope', 0.5)), '{}', '未知动画返回空');
  /* 位置/缩放通道也能从动画里采样出来 */
  let dps = DE.addAnimation(d, { name: 'ps', length: 1, loop: 'loop' }).doc;
  dps = DE.setKeyframe(dps, 'ps', 'head', 'position', 0, [0, 0, 0]);
  dps = DE.setKeyframe(dps, 'ps', 'head', 'position', 1, [4, 0, 0]);
  dps = DE.setKeyframe(dps, 'ps', 'head', 'scale', 0, [1, 1, 1]);
  dps = DE.setKeyframe(dps, 'ps', 'head', 'scale', 1, [2, 2, 2]);
  const pp = sampleDocPose(dps, 'ps', 0.5);
  close(pp.head.position[0], 2, 1e-9, 'position 通道线性 2'); close(pp.head.scale[0], 1.5, 1e-9, 'scale 通道线性 1.5');
  const onlyRot = sampleDocPose(dps, 'ps', 0.5, { channels: ['rotation'] });
  eq(JSON.stringify(Object.keys(onlyRot.head)), '["rotation"]', 'channels 选项可裁通道');
  eq(boneTrack(walkAnim(doc), 'right_arm', 'rotation').length, 3, 'boneTrack 取轨道');
}
function walkAnim(doc) { return doc.animations.find((a) => a.name === 'walk'); }

/* ─────────────────────────── 4) docEdit ─────────────────────────── */
{
  const doc = presetToDoc('zombie');
  const headUuid = outlinerGroups(doc).find((g) => g.name === 'head').uuid;
  /* 不可变性：改之前快照 */
  const snap = JSON.stringify(doc);
  let d = DE.renameBone(doc, headUuid, 'skull');
  eq(JSON.stringify(doc), snap, 'renameBone 不改原文档');
  eq(outlinerGroups(d).find((g) => g.uuid === headUuid).name, 'skull', 'renameBone 改名');
  ok(!!d.animations.find((a) => a.name === 'look').animators.skull, 'renameBone 迁移 animator 键');
  ok(!d.animations.find((a) => a.name === 'look').animators.head, '旧 animator 键已删');
  eq(d.animations.find((a) => a.name === 'look').animators.skull.name, 'skull', 'animator.name 迁移');
  ok(JSON.stringify(d.animations.map((a) => a.animators)).indexOf('"name":"head"') < 0, '所有动画里没有旧 name:head');
  eq(DE.renameBone(d, headUuid, '   '), d, '空白新名字忽略');
  /* patchBone */
  let p = DE.patchBone(doc, headUuid, { origin: [1, 2, 3], rotation: [10, 20, 30], visibility: false, export: false, locked: true });
  const pg = outlinerGroups(p).find((g) => g.uuid === headUuid);
  eq(JSON.stringify(pg.origin), '[1,2,3]', 'patchBone origin');
  eq(JSON.stringify(pg.rotation), '[10,20,30]', 'patchBone rotation');
  ok(pg.visibility === false && pg.export === false && pg.locked === true, 'patchBone flags');
  /* addBone */
  let r = DE.addBone(doc, { name: 'tail', origin: [0, 12, 4] });
  eq(r.name, 'tail', 'addBone 名字');
  eq(r.doc.outliner.length, 8, 'addBone 根下 +1');
  let r2 = DE.addBone(r.doc, { name: 'tail_tip', origin: [0, 14, 6], parentUuid: r.uuid });
  ok(r2.name === 'tail_tip' && outlinerGroups(r2.doc).find((g) => g.uuid === r.uuid).children.some((c) => c.uuid === r2.uuid), 'addBone 挂到父骨骼');
  /* addCubeToGroup */
  let rc = DE.addCubeToGroup(r2.doc, r2.uuid);
  const newCube = outlinerCubes(rc.doc).find((c) => c.uuid === rc.uuid);
  ok(newCube && newCube.name === 'tail_tip_cube', 'addCubeToGroup 立方体');
  ok(newCube.faces.north.texture === rc.doc.textures[0].uuid, '新立方体绑第一张贴图');
  ok(newCube.faces.north.uv.some((v) => v !== 0), '新立方体 UV 按 boxUV 展开');
  eq(buildEntityMesh(rc.doc, {}).length, 42 + 6, '新建立方体进网格 +6 面');
  /* reparent：把 right_arm 挪到 body 下，再挪回根 */
  const armG = outlinerGroups(doc).find((g) => g.name === 'right_arm');
  const bodyG = outlinerGroups(doc).find((g) => g.name === 'body');
  let rp = DE.reparentNode(doc, armG.uuid, bodyG.uuid);
  ok(outlinerGroups(rp).find((g) => g.uuid === bodyG.uuid).children.some((c) => c.uuid === armG.uuid), 'reparent 到 body 下');
  ok(!rp.outliner.some((g) => g.uuid === armG.uuid), 'reparent 后不在根');
  eq(DE.reparentNode(rp, armG.uuid, bodyG.uuid), rp, '已在目标下不变');
  /* 防环：把 body 挪到 right_arm（body 的后代）下 → 拒绝 */
  eq(DE.reparentNode(rp, bodyG.uuid, armG.uuid), rp, 'reparent 防环');
  eq(DE.reparentNode(doc, armG.uuid, armG.uuid), doc, 'reparent 到自己拒绝');
  let back = DE.reparentNode(rp, armG.uuid, null);
  ok(back.outliner.some((g) => g.uuid === armG.uuid), 'reparent 回根');
  /* reparent 立方体 */
  const headC = outlinerCubes(doc).find((c) => c.name === 'head');
  let rpc = DE.reparentNode(doc, headC.uuid, bodyG.uuid);
  ok(outlinerGroups(rpc).find((g) => g.uuid === bodyG.uuid).children.includes(headC.uuid) && !outlinerGroups(rpc).find((g) => g.uuid === headUuid).children.includes(headC.uuid), '立方体 reparent 到 body');
  /* removeNode：删组连子树立方体和动画一起删 */
  let nested = DE.removeNode(r2.doc, r.uuid);
  ok(nested.outliner.length === 7 && outlinerCubes(nested).length === 7, 'removeNode 删组连带子组/新立方体');
  let remCube = DE.removeNode(doc, outlinerCubes(doc).find((c) => c.name === 'hat').uuid);
  ok(remCube.elements.length === 6 && buildEntityMesh(remCube, {}).length === 36, 'removeNode 删立方体');
  eq(JSON.stringify(DE.removeNode(doc, 'missing')), JSON.stringify(doc), 'removeNode 不存在返回原 doc');
  /* 关键帧编辑 */
  const idleRef = doc.animations.find((a) => a.name === 'idle').uuid;
  let k = DE.setKeyframe(doc, 'idle', 'head', 'rotation', 0.6, [0, 15, 0], 'bezier');
  ok(findAnimation(k, 'idle').animators.head.keyframes.length === 4, 'setKeyframe 追加一帧');
  const kfNew = findAnimation(k, 'idle').animators.head.keyframes.find((x) => Math.abs(x.time - 0.6) < 1e-4);
  eq(kfNew.interpolation, 'bezier', 'setKeyframe 插值 bezier');
  ok(kfNew.bezier_left_time && kfNew.bezier_right_value, 'bezier 关键帧默认带手柄');
  ok(JSON.stringify(findAnimation(k, 'idle').animators.head.keyframes.map((x) => x.time)) === '[0,0.6,1.2,2.4]', '关键帧按时间排序');
  let k2 = DE.setKeyframe(k, 'idle', 'head', 'rotation', 0.6, [0, 20, 0], 'linear');
  const at06 = findAnimation(k2, 'idle').animators.head.keyframes.filter((x) => Math.abs(x.time - 0.6) < 1e-4);
  ok(at06.length === 1 && at06[0].data_points[0].y === 20 && at06[0].interpolation === 'linear', 'setKeyframe 同时间覆盖');
  let kp = DE.patchKeyframe(k2, idleRef, 'head', 'rotation', 0.6, { interpolation: 'step', value: [0, 25, 0] });
  const kfP = findAnimation(kp, idleRef).animators.head.keyframes.find((x) => Math.abs(x.time - 0.6) < 1e-4);
  ok(kfP.interpolation === 'step' && kfP.data_points[0].y === 25, 'patchKeyframe 改插值与值');
  let kr = DE.removeKeyframe(kp, 'idle', 'head', 'rotation', 0.6);
  ok(findAnimation(kr, 'idle').animators.head.keyframes.length === 3, 'removeKeyframe 删除');
  let kc = DE.clearBoneChannel(kr, 'idle', 'head', 'rotation');
  ok(!findAnimation(kc, 'idle').animators.head, 'clearBoneChannel 清空后删 animator');
  /* 动画增删改 */
  let na = DE.addAnimation(doc, { name: 'wave2', length: 0.8, loop: 'once' });
  ok(na.name === 'wave_2' || na.name === 'wave2', 'addAnimation 命名');
  eq(na.doc.animations.length, doc.animations.length + 1, 'addAnimation 数量');
  let sp = DE.patchAnimation(na.doc, na.uuid, { name: 'custom', length: 2.5, loop: 'hold', snapping: 30 });
  const ca = findAnimation(sp, 'custom');
  ok(ca && ca.length === 2.5 && ca.loop === 'hold' && ca.snapping === 30, 'patchAnimation 改属性');
  let ra = DE.removeAnimation(sp, 'custom');
  eq(ra.animations.length, doc.animations.length, 'removeAnimation 删除');
  eq(JSON.stringify(DE.patchAnimation(doc, 'nope', { length: 9 })), JSON.stringify(doc), 'patchAnimation 未知动画返回原 doc');
  eq(DE.listBones(doc).length, 7, 'listBones 7 骨');
  const info = DE.getNodeInfo(doc, headUuid);
  ok(info && info.kind === 'group' && info.node.name === 'head', 'getNodeInfo 组');
}

/* ─────────────────────────── 5) bbmodel 5.0 往返 ─────────────────────────── */
{
  const doc = presetToDoc('zombie');
  const json = JSON.stringify(toBBModel(doc));
  const back = parseBBModel(json);
  eq(back.name, 'zombie', '.bbmodel 保留工程名');
  eq(back.model_format, 'modded_entity', '.bbmodel 保留 modded_entity');
  eq(back.outliner.length, doc.outliner.length, '组数往返');
  eq(back.elements.length, doc.elements.length, '立方体数往返');
  eq(back.animations.length, doc.animations.length, '动画数往返');
  eq(back.resolution.width, 64, '分辨率 64');
  const g1 = outlinerGroups(doc).find((g) => g.name === 'right_arm');
  const g2 = outlinerGroups(back).find((g) => g.name === 'right_arm');
  eq(JSON.stringify(g2.origin), JSON.stringify(g1.origin), '组 pivot 往返');
  eq(JSON.stringify(g2.rotation), JSON.stringify(g1.rotation), '组 rotation 往返');
  const c1 = outlinerCubes(doc).find((c) => c.name === 'head');
  const c2 = outlinerCubes(back).find((c) => c.name === 'head');
  eq(JSON.stringify(c2.faces.north.uv), JSON.stringify(c1.faces.north.uv), '面 UV 往返');
  ok(c2.faces.north.texture === back.textures[0].uuid, '面贴图 uuid 往返');
  const a1 = doc.animations.find((a) => a.name === 'walk').animators.right_arm.keyframes;
  const a2 = back.animations.find((a) => a.name === 'walk').animators.right_arm.keyframes;
  eq(JSON.stringify(a2.map((k) => [k.time, k.data_points[0].x])), JSON.stringify(a1.map((k) => [k.time, k.data_points[0].x])), 'walk 关键帧往返');
  /* 改名 + bezier 后往返 */
  let e = DE.renameBone(back, g2.uuid, 'arm_r');
  e = DE.patchKeyframe(e, 'idle', 'arm_r', 'rotation', 0, { interpolation: 'bezier', bezier_right_value: [0, 5, 0] });
  const back2 = parseBBModel(JSON.stringify(toBBModel(e)));
  ok(!!back2.animations.find((a) => a.name === 'idle').animators.arm_r, '往返保留重命名后的 animator 键');
  const bk = back2.animations.find((a) => a.name === 'idle').animators.arm_r.keyframes.find((k) => k.time === 0);
  ok(bk.interpolation === 'bezier' && bk.bezier_right_value[1] === 5, '往返保留 bezier 手柄');
  eq(JSON.stringify(toBBModel(back2)), JSON.stringify(toBBModel(e)), '.bbmodel 二次导出幂等');
  /* modelMesh 用往返后的文档仍与旧 buildRig 一致 */
  const r = maxDiffFaces(buildEntityMesh(back, sampleDocPose(back, 'walk', 0.3)), buildRig(rigFor('zombie'), mapPose('zombie', poseAt(CLIPS.walk, 0.3))));
  ok(r.diff < 1e-9, `往返后网格仍与旧渲染一致（diff=${r.diff}）`);
}

/* ─────────────────────────── 6) exportMcse ─────────────────────────── */
{
  const PNG1 = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAFgwJ/l0Z3WQAAAABJRU5ErkJggg==';
  let doc = presetToDoc('zombie');
  doc = normalizeModel({ ...doc, textures: doc.textures.map((t) => ({ ...t, source: PNG1 })) });
  const pack = buildEntityMcsePack(doc, { name: 'zombie' });
  ok(pack.files.includes('pack.mcmeta'), 'MCSE 含 pack.mcmeta');
  ok(pack.files.includes('assets/sails/textures/entity/zombie.png'), 'MCSE 含贴图');
  ok(pack.files.includes('assets/sails/entity/zombie_animations.json'), 'MCSE 含动画表');
  ok(pack.files.includes('java/com/sails/client/model/ZombieEntityModel.java'), 'MCSE 含 Java 模型类');
  ok(pack.files.includes('patch-lines.txt') && pack.files.includes('README.txt'), 'MCSE 含 patch-lines 与 README');
  ok(pack.warnings.length === 0, `带贴图导出无告警（${pack.warnings.join('|')}）`);
  ok(pack.zip instanceof Uint8Array && pack.zip[0] === 0x50 && pack.zip[1] === 0x4b, 'zip 签名 PK');
  eq(pack.patchLines.split('\n').filter(Boolean).length, 2, 'patch-lines 2 条 assets 行（贴图 + 动画表）');
  ok(pack.patchLines.includes('resource-copy\tresources/assets/sails/textures/entity/zombie.png\tassets/sails/textures/entity/zombie.png'), 'patch 贴图行');
  ok(pack.patchLines.includes('resource-copy\tresources/assets/sails/entity/zombie_animations.json\tassets/sails/entity/zombie_animations.json'), 'patch 动画表行');
  ok(!pack.patchLines.includes('java/'), 'patch-lines 不包含 java 源码');
  const dec = new TextDecoder();
  const java = dec.decode(pack.entries.find((e) => e.path.endsWith('.java')).data);
  ok(java.includes('package com.sails.client.model;'), 'Java 包名');
  ok(java.includes('public class ZombieEntityModel {'), 'Java 类名 ZombieEntityModel');
  ok(java.includes('new ModelLayerLocation(ResourceLocation.fromNamespaceAndPath("sails", "zombie_entity"), "main")'), 'ModelLayerLocation sails:zombie_entity');
  ok(java.includes('public static LayerDefinition createBodyLayer()'), 'createBodyLayer');
  ok(java.includes('return LayerDefinition.create(mesh, 64, 64);'), 'LayerDefinition 64×64');
  ok(java.includes('.texOffs(0, 0).addBox(-4.0, -8.0, -4.0, 8.0, 8.0, 8.0)'), '头盒 texOffs(0,0).addBox(-4,-8,-4,8,8,8)');
  ok(java.includes('PartPose.offset(0.0, 0.0, 0.0)'), '头 PartPose.offset');
  ok(java.includes('.texOffs(40, 16).addBox(-3.0, -2.0, -2.0, 4.0, 12.0, 4.0)'), '右臂盒局部坐标（减枢轴后 -3,-2,-2）');
  ok(java.includes('PartPose.offset(-5.0, 2.0, 0.0)'), '右臂 PartPose.offset(-5,2,0)（-90° 在动画表里）');
  ok(java.includes('this.right_arm = root.getChild("right_arm");'), '构造器取右臂');
  ok(java.includes('public ModelPart right_arm()'), '右臂 getter');
  ok(java.trim().endsWith('}'), 'Java 文件花括号收尾');
  ok(java.includes('GitHub@StarsailsClover'), 'Java 水印');
  /* 动画表 JSON */
  const animEntry = pack.entries.find((e) => e.path.endsWith('_animations.json'));
  const table = JSON.parse(dec.decode(animEntry.data));
  eq(table.format, 'sails:entity_animation@1', '动画表 format');
  eq(table.entity, 'zombie', '动画表 entity');
  eq(table.animations.length, 7, '动画表 7 个片段');
  const walkT = table.animations.find((a) => a.name === 'walk');
  eq(walkT.loop, 'loop', '动画表 walk loop');
  eq(walkT.bones.right_arm.rotation.length, 3, '动画表 walk right_arm 3 帧');
  eq(JSON.stringify(walkT.bones.right_arm.rotation[1]), '{"time":0.5,"interpolation":"linear","value":[-120,0,0]}', '动画表关键帧字段');
  /* bezier 手柄写进动画表 */
  let be = DE.setKeyframe(doc, 'idle', 'head', 'rotation', 0.6, [0, 12, 0], 'bezier');
  const t2 = exportAnimationTable(be);
  const hk = t2.animations.find((a) => a.name === 'idle').bones.head.rotation.find((k) => k.time === 0.6);
  ok(hk.interpolation === 'bezier' && Array.isArray(hk.bezier_right_time) && Array.isArray(hk.bezier_left_value), '动画表保留 bezier 手柄');
  /* 不同实体导出：马 inflate + mirror、宝宝村民子骨骼、命名 */
  const hdoc = presetToDoc('horse');
  const hj = exportEntityJavaClass(hdoc, { name: 'horse' });
  ok(hj.className === 'HorseEntityModel', '马类名');
  ok(hj.source.includes('addBox(-5.0, -8.0, -17.0, 10.0, 10.0, 22.0, 0.05)'), '马身 addBox 带 inflate 0.05');
  ok(hj.source.includes(', 0.0, true)'), '马左腿（g=0）addBox 带 mirror');
  const hadoc = presetToDoc('horse', { parts: (await import('../src/entity/animalParts.js')).HORSE_ARMOR_PARTS });
  const haj = exportEntityJavaClass(hadoc, { name: 'horse_armor' });
  ok(haj.source.includes(', 0.1, true)'), '马铠左腿 addBox 带 inflate 0.1 + mirror');
  const hwarn = buildEntityMcsePack(hdoc).warnings;
  ok(hwarn.some((w) => w.includes('没有内嵌 PNG')), '无贴图时导出告警');
  const bdoc = presetToDoc('villager', { baby: true });
  const bj = exportEntityJavaClass(bdoc, { name: 'villager_baby' });
  ok(bj.warnings.length === 3, `宝宝村民 3 个 preRot 立方体包成子骨骼（warnings=${bj.warnings.length}）`);
  ok(bj.source.includes('addOrReplaceChild("arms_1", CubeListBuilder.create()'), '宝宝村民子骨骼 arms_1');
  ok(bj.source.includes('(float)Math.toRadians(-60.0)'), '子骨骼保留 preRot -60°');
  ok(bj.source.includes('this.arms_1 = this.arms.getChild("arms_1");'), '子骨骼构造器从父骨骼 getChild');
  ok(bj.source.includes('private final ModelPart arms_1;'), '子骨骼字段声明');
  ok(bj.source.includes('public ModelPart arms_1()'), '子骨骼 getter');
  /* 命名工具 */
  eq(javaIdent('right_arm'), 'right_arm', 'javaIdent 原样');
  eq(javaIdent('class'), 'class_', 'javaIdent 关键字避让');
  eq(javaIdent('2bone'), '_2bone', 'javaIdent 数字开头');
  eq(javaIdent('left-arm'), 'left_arm', 'javaIdent 非法字符');
  eq(entityClassName('wither_skeleton'), 'WitherSkeletonEntityModel', 'entityClassName');
  eq(entityClassName('custom'), 'CustomEntityModel', 'entityClassName 补 Entity');
  /* cubeUvBox 反推：头 inflate 0、马身 0.05 */
  const zdoc = presetToDoc('zombie');
  const hc = outlinerCubes(zdoc).find((c) => c.name === 'head');
  const hb = cubeUvBox(hc);
  ok(hb.u === 0 && hb.v === 0 && hb.w === 8 && hb.h === 8 && hb.d === 8 && hb.inflate === 0, 'cubeUvBox 头');
  const hbody = outlinerCubes(hdoc).find((c) => c.name === 'body');
  const hbb = cubeUvBox(hbody);
  ok(hbb.u === 0 && hbb.v === 32 && hbb.w === 10 && hbb.h === 10 && hbb.d === 22 && hbb.inflate === 0.05, `cubeUvBox 马身 ${JSON.stringify(hbb)}`);
  /* 自定义命名空间 / 类名 / 包 */
  const cp = buildEntityMcsePack(doc, { namespace: 'custom', name: 'zombie', packageName: 'org.example.entity', className: 'MyZombie', layerName: 'zombie_layer' });
  ok(cp.files.includes('java/org/example/entity/MyZombie.java'), '自定义包路径');
  ok(cp.files.includes('assets/custom/textures/entity/zombie.png'), '自定义命名空间贴图路径');
  ok(cp.patchLines.includes('assets/custom/entity/zombie_animations.json'), '自定义命名空间 patch 行');
  const cj = dec.decode(cp.entries.find((e) => e.path.endsWith('.java')).data);
  ok(cj.includes('public class MyZombie') && cj.includes('fromNamespaceAndPath("custom", "zombie_layer")'), '自定义类名/层名');
  /* 非 PNG data URL 跳过 + 告警 */
  let bad = normalizeModel({ ...doc, textures: doc.textures.map((t) => ({ ...t, source: 'data:text/plain;base64,aGVsbG8=' })) });
  const bp = buildEntityMcsePack(bad);
  ok(!bp.files.includes('assets/sails/textures/entity/zombie.png') && bp.warnings.some((w) => w.includes('不是 PNG') || w.includes('没有内嵌')), '非 PNG 贴图跳过并告警');
}

console.log(`entity-model-test: ${pass} 条断言通过${fail ? `，${fail} 条失败` : ''}`);
if (fail) process.exit(1);
