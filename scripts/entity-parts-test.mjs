/* E0：人形骨架表必须和原版常量对得上，且每个盒子的 UV 都能展开 */
//    GitHub@StarsailsClover
import { HUMANOID, humanoid, SKELETON, CREEPER, VILLAGER, BABY_VILLAGER, rigFor, mapPose, boxOf, texOf } from '../src/entity/parts.js';
import { boxUV } from '../src/entity/boxUV.js';
import { VILLAGER_NO_HAT, BABY_VILLAGER_NO_HAT, VILLAGER_DEFAULT, villagerOverlaySpecs } from '../src/entity/villager.js';
import { HORSE_PARTS, HORSE_ARMOR_PARTS } from '../src/entity/animalParts.js';
import { buildRig, rotateAboutPivot } from '../src/entity/rig.js';

let fail = 0;
const ok = (c, m) => { console.log(c ? '  ok  ' : '  FAIL', m); if (!c) fail++; };

const want = {
  head: [0, 0, -4, -8, -4, 8, 8, 8, 0, 0, 0],
  hat: [32, 0, -4, -8, -4, 8, 8, 8, 0, 0, 0],
  body: [16, 16, -4, 0, -2, 8, 12, 4, 0, 0, 0],
  right_arm: [40, 16, -3, -2, -2, 4, 12, 4, -5, 2, 0],
  left_arm: [40, 16, -1, -2, -2, 4, 12, 4, 5, 2, 0],
  right_leg: [0, 16, -2, 0, -2, 4, 12, 4, -1.9, 12, 0],
  left_leg: [0, 16, -2, 0, -2, 4, 12, 4, 1.9, 12, 0],
};

for (const p of HUMANOID) {
  const w = want[p.name];
  const got = [...p.tex, ...p.box, ...p.pose];
  ok(w && got.every((v, i) => Math.abs(v - w[i]) < 1e-6), `${p.name}: tex/box/pose 与原版常量一致`);
  const r = boxUV({ ...texOf(p), ...boxOf(p) });
  const face = r.north;
  ok(face[2] <= 64 && face[3] <= 64, `${p.name}: north UV ${face.join(',')}`);
}
ok(HUMANOID.length === 7, `人形骨架 7 个 part（含 hat）`);

const faces = buildRig(HUMANOID);
ok(faces.length === HUMANOID.length * 6, `骨架网格 ${faces.length} 面（7 part × 6）`);
const headN = faces.find((f) => f.part === 'head' && f.dir === 'north');
ok(String(headN.uv) === '8,8,16,16', '静态站姿：头的 north 面 UV = (8,8)-(16,16)');
const ys = faces.flatMap((f) => f.corners.map((c) => c[1]));
ok(Math.min(...ys) === -8 && Math.max(...ys) === 24, `模型空间 y ${Math.min(...ys)}..${Math.max(...ys)}（头顶 -8、脚底 24，高 32）`);
{
  /* 绕 pivot 转 90°：右臂 pivot (-5,2,0)，盒子底边 -3..1 → 转后应落到 z 方向 */
  const r = rotateAboutPivot([0, 2, 0], [0, 0, 0], [0, 90, 0]);
  ok(Math.abs(r[0]) < 1e-9 && Math.abs(r[2] + 0) < 1e-9, 'y 轴 90°：(0,2,0) 不动');
  const p2 = rotateAboutPivot([1, 0, 0], [0, 0, 0], [0, 90, 0]);
  ok(Math.abs(p2[0]) < 1e-9 && Math.abs(p2[2] + 1) < 1e-9, 'y 轴 90°：+x → -z（与原版同向）');
  const posed = buildRig(HUMANOID, { right_arm: [30, 0, 0] });
  const ra = posed.filter((f) => f.part === 'right_arm');
  const ys = ra.flatMap((f) => f.corners.map((c) => c[1]));
  ok(Math.max(...ys) - Math.min(...ys) > 10, `摆臂 30° 后右臂在竖直方向跨度 ${(Math.max(...ys) - Math.min(...ys)).toFixed(1)}`);

  /* 手臂平举后，4×12 的贴图仍必须沿手臂长轴，不能被世界轴扭成横条 */
  const arm0 = buildRig(HUMANOID, {}).find((f) => f.part === 'right_arm' && f.dir === 'north');
  const arm90 = buildRig(HUMANOID, { right_arm: [-90, 0, 0] }).find((f) => f.part === 'right_arm' && f.dir === 'north');
  const sameUV = JSON.stringify(arm0.uvs) === JSON.stringify(arm90.uvs);
  const uvV = arm90.uvs.map((p) => p[1]);
  ok(sameUV, '手臂旋转前后 north 面 UV 不变（UV 在盒子局部坐标算）');
  ok(Math.max(...uvV) - Math.min(...uvV) === 12, `手臂 north 的 v 跨度 ${Math.max(...uvV) - Math.min(...uvV)} texel（12 = 竖条）`);

  /* 所有实体的每个部件：绕自己的枢轴旋转后，六面 UV 必须原样不动。
   * 这是共享 buildRig 的守卫，避免以后再从旋转后的角点重算 UV。 */
  for (const kind of ['zombie', 'skeleton', 'creeper', 'villager', 'armor_stand']) {
    const parts = rigFor(kind);
    const base = buildRig(parts);
    let all = true;
    for (const p of parts) {
      const posed = buildRig(parts, { [p.name]: [90, 17, 33] });
      const a = base.filter((f) => f.part === p.name);
      const b = posed.filter((f) => f.part === p.name);
      const same = a.length === b.length && a.every((f, i) => JSON.stringify(f.uvs) === JSON.stringify(b[i].uvs));
      if (!same) { all = false; console.log('    UV 变了：', kind, p.name); }
    }
    ok(all, `${kind}: ${parts.length} 个部件旋转后 UV 全部不变`);
  }
}

/* 粗/细手臂：classic 4 texel、slim 3 texel，pivot 不变 */
{
  const wide = humanoid({ slim: false }).find((p) => p.name === 'right_arm');
  const thin = humanoid({ slim: true }).find((p) => p.name === 'right_arm');
  ok(wide.box[3] === 4 && thin.box[3] === 3, `手臂宽度 classic ${wide.box[3]} / slim ${thin.box[3]}`);
  ok(wide.pose[0] === thin.pose[0] && wide.pose[0] === -5, 'pivot 不变（-5）');
  const l = humanoid({ slim: true }).find((p) => p.name === 'left_arm');
  ok(l.box[0] === -1 && l.box[3] === 3, '左手内缩：x=-1、宽 3（贴住身体，不悬空）');
  const slimLeftWorld = l.box[0] + l.pose[0];
  ok(slimLeftWorld === 4, `细臂左臂内缘 x=${slimLeftWorld}，与身体右缘 4 贴合`);
  const classic = humanoid({ slim: false }).find((p) => p.name === 'left_arm');
  ok(classic.tex[0] === 32 && classic.tex[1] === 48, '玩家左臂 UV 32,48（右臂 40,16）');
  ok(rigFor('player').find((p) => p.name === 'left_arm').tex[0] === 32, 'rigFor(player) 也走玩家双臂 UV');
}

/* 骷髅：四肢 2 texel，没有 hat */
{
  const arm = SKELETON.find((p) => p.name === 'right_arm');
  ok(arm.box[3] === 2 && arm.box[5] === 2, `骷髅手臂 ${arm.box[3]}×${arm.box[5]}（2 texel）`);
  ok(!SKELETON.some((p) => p.name === 'hat'), '骷髅没有 hat 层');
  ok(rigFor('skeleton') === SKELETON && rigFor('player_slim')[3].box[3] === 3, 'rigFor 按实体取骨架');
  const faces = buildRig(SKELETON, {});
  ok(faces.length === SKELETON.length * 6, `骷髅网格 ${faces.length} 面`);
}

/* 苦力怕：不是人形，6 个盒子；片段通道映射到四条腿 */
{
  ok(CREEPER.length === 6 && rigFor('creeper') === CREEPER, '苦力怕骨架 6 个盒子');
  const p = mapPose('creeper', { rleg: [10, 0, 0], larm: [20, 0, 0], lleg: [-10, 0, 0], rarm: [-20, 0, 0] });
  ok(JSON.stringify(p.leg_fl) === '[10,0,0]' && JSON.stringify(p.leg_br) === '[20,0,0]', '前左/后右对角同相');
  ok(JSON.stringify(p.leg_fr) === '[-10,0,0]' && JSON.stringify(p.leg_bl) === '[-20,0,0]', '前右/后左对角同相');
  ok(mapPose('zombie', { right_arm: [1, 2, 3] }).right_arm[2] === 3, '非苦力怕姿态原样透传');
  const cg = buildRig(CREEPER, mapPose('creeper', { rleg: [10, 0, 0], lleg: [-10, 0, 0] }));
  ok(cg.length === 36, `苦力怕网格 ${cg.length} 面`);
  const ys = cg.flatMap((f) => f.corners.map((c) => c[1]));
  ok(Math.min(...ys) <= -1.99 && Math.max(...ys) <= 24.3, `苦力怕模型 y ${Math.min(...ys).toFixed(2)}..${Math.max(...ys).toFixed(2)}`);
}

/* 村民：VillagerModel 的 7 个部件、鼻子/帽檐是子件；手臂 3 盒；腿共用 0,22 */
{
  ok(VILLAGER.length === 7 && rigFor('villager') === VILLAGER, '村民骨架 7 个部件');
  const head = VILLAGER.find((p) => p.name === 'head');
  const body = VILLAGER.find((p) => p.name === 'body');
  const arms = VILLAGER.find((p) => p.name === 'arms');
  ok(head.boxes.length === 2 && body.boxes.length === 2, '村民头/身各有两层');
  ok(arms.boxes.length === 3, '村民双臂 + 交叉臂 3 个盒子');
  ok(JSON.stringify(head.boxes[0].box) === '[-4,-10,-4,8,10,8]', '村民头盒 8×10×8');
  ok(JSON.stringify(body.boxes[0].box) === '[-4,0,-3,8,12,6]', '村民身体 8×12×6');
  const faces = buildRig(VILLAGER, {});
  ok(faces.length === 66, `村民网格 ${faces.length} 面（11 盒 × 6）`);
  const leftLeg = buildRig(VILLAGER).filter((f) => f.part === 'left_leg' && f.dir === 'north')[0];
  ok(leftLeg.uv[0] >= 0 && leftLeg.uv[2] <= 16, '村民左腿镜像仍取 0..16 的共用贴图');
}

/* 村民变体：type / profession / level 的叠层与 no-hat 分支 */
{
  ok(VILLAGER_NO_HAT.length === 6 && VILLAGER_NO_HAT.every((p) => p.name !== 'hat_rim'), '村民 NO_HAT 去掉帽檐');
  ok(VILLAGER_NO_HAT.find((p) => p.name === 'head').boxes.length === 1, '村民 NO_HAT 只留真头盒');
  ok(buildRig(VILLAGER_NO_HAT).length === 54, `村民 NO_HAT ${buildRig(VILLAGER_NO_HAT).length} 面（9 盒 × 6）`);
  const plain = villagerOverlaySpecs(VILLAGER_DEFAULT);
  ok(plain.length === 1 && plain[0].key === 'type' && plain[0].noHat === true, '无职业：只叠 type，且用 no-hat 模型');
  const farmer = villagerOverlaySpecs({ type: 'plains', profession: 'farmer', level: 3 });
  ok(farmer.length === 3 && farmer[1].key === 'profession' && farmer[2].key === 'level', '农民：type + profession + level 三层');
  ok(farmer[0].noHat === false, '农民 full 帽子：type 层用有帽模型');
  const butcher = villagerOverlaySpecs({ type: 'desert', profession: 'butcher', level: 2 });
  ok(butcher[0].noHat === true, '屠夫 partial + 沙漠 full：type 层降为 no-hat');
  const nitwit = villagerOverlaySpecs({ type: 'plains', profession: 'nitwit', level: 5 });
  ok(nitwit.length === 2 && nitwit[1].key === 'profession', '傻子不画等级层');
}

/* 幼年村民：BabyVillagerModel 是独立模型，且原版跳过 profession / level 层 */
{
  ok(BABY_VILLAGER.length === 6 && rigFor('villager', { baby: true }) === BABY_VILLAGER, '幼年村民 6 个部件，rigFor baby 分支');
  ok(rigFor('villager') === VILLAGER, '不传 baby 仍走成年 VillagerModel');
  const head = BABY_VILLAGER.find((p) => p.name === 'head');
  const arms = BABY_VILLAGER.find((p) => p.name === 'arms');
  const legs = BABY_VILLAGER.find((p) => p.name === 'right_leg');
  ok(head.boxes.length === 4 && arms.boxes.length === 3 && legs.boxes[0].box[4] === 3, '幼年头 4 盒 / 臂 3 盒 / 腿高 3');
  ok(buildRig(BABY_VILLAGER).length === 66, `幼年村民网格 ${buildRig(BABY_VILLAGER).length} 面（11 盒 × 6）`);
  ok(BABY_VILLAGER_NO_HAT.length === 6 && BABY_VILLAGER_NO_HAT.find((p) => p.name === 'head').boxes.length === 2, '幼年 NO_HAT 去掉帽/帽檐，保留头+鼻');
  ok(buildRig(BABY_VILLAGER_NO_HAT).length === 54, `幼年 NO_HAT ${buildRig(BABY_VILLAGER_NO_HAT).length} 面`);
  const b0 = buildRig(BABY_VILLAGER).filter((f) => f.part === 'arms' && f.dir === 'north');
  const b1 = buildRig(BABY_VILLAGER, { arms: [20, 0, 0] }).filter((f) => f.part === 'arms' && f.dir === 'north');
  ok(b0.length === b1.length && b0.every((f, i) => JSON.stringify(f.uvs) === JSON.stringify(b1[i].uvs)), '幼年手臂预旋转后 UV 仍不变');
  const baby = villagerOverlaySpecs({ type: 'snow', profession: 'librarian', level: 5, baby: true });
  ok(baby.length === 1 && baby[0].src.endsWith('/villager_baby_snow.png') && baby[0].baby === true, '幼年只叠 baby/snow，不画职业/等级');
  ok(villagerOverlaySpecs({ type: 'plains', profession: 'farmer', level: 3, baby: true })[0].noHat === false, '幼年 type 层仍按职业 hat 判定');
}

/* 马：AbstractEquineModel 的 7 个 part / 12 盒 = 72 面；马铠同几何只放大盒子，
 * 身体固定 0.05，其余 +0.1，UV 尺寸保持未膨胀。 */
{
  ok(rigFor('horse') === HORSE_PARTS, 'rigFor horse 返回 AbstractEquineModel');
  const base = buildRig(HORSE_PARTS);
  const armor = buildRig(HORSE_ARMOR_PARTS);
  ok(base.length === 72 && armor.length === 72, `马 ${base.length} 面 / 马铠 ${armor.length} 面`);
  const ys = base.flatMap((f) => f.corners.map((c) => c[1]));
  ok(Math.min(...ys) < -9 && Math.max(...ys) > 23.5, `马 y 跨 ${Math.min(...ys).toFixed(2)}..${Math.max(...ys).toFixed(2)}`);
  const headBase = HORSE_PARTS.find((p) => p.name === 'head_parts').boxes[0];
  const headArmor = HORSE_ARMOR_PARTS.find((p) => p.name === 'head_parts').boxes[0];
  ok(headBase.uv.w === 4 && headArmor.uv.w === 4 && headArmor.box[3] > headBase.box[3], '马铠头部盒子放大但 UV 仍 4×12×7');
  const head = HORSE_PARTS.find((p) => p.name === 'head_parts');
  ok(head.rot[0] === 30 && head.boxes.length === 6, '马头 30° 静态旋转，头/鬃/吻/耳 6 盒');
}

/* 僵尸默认双臂向前平举，片段摆动叠加在 -90° 上 */
{
  const p = mapPose('zombie', { right_arm: [0, 0, 0], left_arm: [30, 0, 0] });
  ok(p.right_arm[0] === -90 && p.left_arm[0] === -60, `僵尸默认臂 ${p.right_arm[0]}° / 叠加后 ${p.left_arm[0]}°`);
  const h = mapPose('husk', {}) && mapPose('drowned', {});
  ok(h.right_arm[0] === -90, '尸壳/溺尸同样前伸');
}

console.log(fail ? `\n${fail} 项失败` : '\n全部通过');
process.exit(fail ? 1 : 0);


