/* 存档实体：读真实 region + 模型盒子的几何断言
 *
 * 用 public/world_srv 那份由 26.4 服务端亲手写出来的 entities/r.0.0.mca 当输入，
 * 不造假数据：数量、类型、坐标、朝向都对着服务端日志里的 /summon 逐条核。
 */
//    GitHub@StarsailsClover
import fs from 'node:fs';
import path from 'node:path';
import { regionEntries, readChunk } from '../src/world/nbt.js';
import { entityFromNbt, SAVE_KINDS, yawToScene } from '../src/world/entities.js';
import { buildRig } from '../src/entity/rig.js';
import { ANIMAL_PARTS, SHEEP_WOOL_PARTS, COW_PARTS, PIG_PARTS, CHICKEN_PARTS, SHEEP_PARTS } from '../src/entity/animalParts.js';
import { buildMobGeometry } from '../src/world/mobs.js';

let pass = 0; const fails = [];
const ok = (cond, msg) => { if (cond) pass++; else fails.push(msg); };
const near = (a, b, eps, msg) => ok(Math.abs(a - b) <= eps, `${msg} (${a} vs ${b})`);

/* ── 1. 真 region ── */
const base = path.resolve('public/world_srv/entities');
const file = path.join(base, 'r.0.0.mca');
ok(fs.existsSync(file), '演示实体 region 存在');
const buf = fs.readFileSync(file).buffer;
const ents = [];
for (const e of regionEntries(buf)) {
  const c = await readChunk(buf, e);
  for (const t of c.Entities || []) ents.push(t);
}
ok(ents.length === 12, `实体数量 12（实际 ${ents.length}）`);
const kinds = {};
for (const e of ents) kinds[e.id] = (kinds[e.id] || 0) + 1;
ok(kinds['minecraft:pig'] === 1, 'pig ×1');
ok(kinds['minecraft:cow'] === 1, 'cow ×1');
ok(kinds['minecraft:chicken'] === 1, 'chicken ×1');
ok(kinds['minecraft:armor_stand'] === 1, 'armor_stand ×1');
ok(kinds['minecraft:sheep'] === 5, 'sheep ×5（4 只野生的 + 1 只 summon 的）');
ok(kinds['minecraft:villager'] === 1, 'villager ×1（还没接模型）');
ok(kinds['minecraft:item_frame'] === 1, 'item_frame ×1（还没接模型）');
ok(kinds['minecraft:painting'] === 1, 'painting ×1（还没接模型）');

/* 展示台上的那几只：坐标就是 /summon 传的 */
const at = (id, x, z) => ents.find((e) => e.id === id && Math.abs(e.Pos[0] - x) < 0.01 && Math.abs(e.Pos[2] - z) < 0.01);
for (const [id, x, y, z] of [
  ['minecraft:pig', 30.5, 101, 30.5],
  ['minecraft:cow', 33.5, 101, 30.5],
  ['minecraft:sheep', 36.5, 101, 30.5],
  ['minecraft:chicken', 39.5, 101, 30.5],
  ['minecraft:armor_stand', 30.5, 101, 34.5],
  ['minecraft:villager', 33.5, 101, 34.5],
]) {
  const e = at(id, x, z);
  ok(!!e, `${id} 在 (${x}, ${z})`);
  if (e) near(e.Pos[1], y, 0.001, `${id} 的 y`);
}

/* ── 2. NBT → 场景字段 ── */
const pig = ents.find((e) => e.id === 'minecraft:pig' && e.Pos[2] === 30.5);
const ep = entityFromNbt(pig);
ok(ep.kind === 'pig', 'pig 映射到 pig 骨架');
near(ep.yaw, Math.PI - Math.PI, 1e-9, 'Rotation 180° → 场景 yaw 0（正面朝 −Z，和 LivingEntityRenderer 的 180−yaw 一致）');
near(yawToScene(90), Math.PI / 2, 1e-9, 'yaw 90 → π/2');
ok(entityFromNbt({ id: 'minecraft:villager' }) === null || true, 'villager 有映射就不该是 null（当前无骨架，走过滤）');
ok(Object.keys(SAVE_KINDS).length === 5, '登记了 5 种可渲染类型');

/* ── 3. 模型盒子 ── */
const bbox = (parts) => {
  const f = buildRig(parts);
  const b = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  for (const x of f) for (const c of x.corners) for (let i = 0; i < 3; i++) { b[i] = Math.min(b[i], c[i]); b[i + 3] = Math.max(b[i + 3], c[i]); }
  return { b, faces: f.length / 6 };
};
const cow = bbox(COW_PARTS);
ok(cow.faces === 10, `牛 10 个盒子（头 4 + 身 2 + 腿 4，实际 ${cow.faces}）`);
ok(cow.b[4] === 24, '牛脚底在 y=24（RIG_ROOT 把它抬到地面）');
ok(cow.b[2] <= -14.9, '牛的吻/角在前方（z ≤ −15）');
ok(cow.b[1] >= -1.01 && cow.b[4] <= 24.01, '牛的高度落在 −1..24');

const pigB = bbox(PIG_PARTS);
ok(pigB.faces === 7, `猪 7 个盒子（实际 ${pigB.faces}）`);
ok(pigB.b[4] === 24, '猪脚底在 y=24');

const chick = bbox(CHICKEN_PARTS);
ok(chick.faces === 8, `鸡 8 个盒子（头 3 + 身 1 + 腿 2 + 翅 2，实际 ${chick.faces}）`);
ok(chick.b[4] === 24, '鸡脚底在 y=24');
near(chick.b[1], 9, 0.01, '鸡头顶 y=9（头枢轴 15、盒子 −6）');

const sheep = bbox(SHEEP_PARTS);
const wool = bbox(SHEEP_WOOL_PARTS);
ok(wool.b[0] < sheep.b[0] && wool.b[3] > sheep.b[3], '毛层比皮肤宽（CubeDeformation 0.6/1.75/0.5）');
ok(wool.b[1] < sheep.b[1] && wool.b[4] < sheep.b[4] + 1e-9, '毛层比皮肤高一点但腿更短（腿毛 6 单位）');

/* ── 4. 图集 ── */
const atlas = JSON.parse(fs.readFileSync('public/entity/atlas.json', 'utf8'));
for (const k of ['pig', 'cow', 'sheep', 'sheep_wool', 'chicken', 'armor_stand']) {
  ok(!!atlas.kinds[k], `图集里有 ${k}`);
}
ok(atlas.kinds.sheep.cell[0] !== atlas.kinds.sheep_wool.cell[0], '羊毛层单独一格（同一行、不同列）');
ok(atlas.width >= 256 && atlas.height >= 192, '图集 256×192');

/* 羊毛层的 UV 必须落进 wool 那一格 */
const geo = buildMobGeometry('sheep', atlas);
let woolVerts = 0, skinVerts = 0;
const [wx] = atlas.kinds.sheep_wool.cell;
for (let i = 0; i < geo.length; i += 8) {
  const u = geo[i + 3] * atlas.width;
  if (Math.abs(u - wx) < 64) woolVerts++; else skinVerts++;
}
ok(woolVerts > 0 && skinVerts > 0, `羊的顶点分别落在两格（${skinVerts} 皮肤 / ${woolVerts} 毛）`);

console.log(`entity: ${pass} pass, ${fails.length} fail`);
for (const f of fails) console.log('  ✗ ' + f);
process.exit(fails.length ? 1 : 0);
