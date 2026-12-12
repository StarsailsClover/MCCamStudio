/* 存档实体：把 `entities/r.x.z.mca` 里的生物读成场景里的 mob
 *
 * 26.4 的实体不在区块里：`EntityStorage` 用 SimpleRegionStorage 单独存一份 region，
 * 每格一个 compound，字段是 `Position`（ChunkPos）、`Entities`（ListTag）。
 * 每个实体自己带 `id` / `Pos` / `Rotation` / `Motion` 和一串类型相关字段。
 *
 * 这里只做「读 + 过滤」，不猜原版没有的东西：模型盒子在 `entity/animalParts.js`，
 * 变体贴图在 `bake-entity.mjs` 的 KINDS 表里，都不在这份文件里编。
 */
//    GitHub@StarsailsClover
import { regionEntries, readChunk } from './nbt.js';

/* 26.4 的 entity type → 我们的骨架名。没登记的类型直接跳过（不是渲染成方块）。
 * 猪/牛/羊/鸡是这台服务器的存档里真实存在的；盔甲架的骨架早就有了（EntityStudio 在用）。 */
export const SAVE_KINDS = {
  'minecraft:pig': 'pig',
  'minecraft:cow': 'cow',
  'minecraft:sheep': 'sheep',
  'minecraft:chicken': 'chicken',
  'minecraft:armor_stand': 'armor_stand',
};

/* 原版 Rotation 是 [yaw, pitch]（度）：yaw 0 朝 +Z、90 朝 −X。
 * 场景的 mob 矩阵用的是「模型正面朝 −Z」的约定（mat.trs），
 * LivingEntityRenderer 也是 `rotateY(180 − yaw)`，所以这里照抄。 */
export const yawToScene = (yawDeg) => Math.PI - (yawDeg || 0) * Math.PI / 180;

/* NBT → { kind, x, y, z, yaw, pitch }；不认识的类型返回 null。
 * `Pos` 是实体脚底的位置（原版渲染不加偏移），`Rotation[1]` 是头的俯仰。 */
export function entityFromNbt(tag) {
  const kind = SAVE_KINDS[tag?.id];
  if (!kind) return null;
  const p = tag.Pos || [0, 0, 0];
  const r = tag.Rotation || [0, 0];
  return {
    kind,
    x: p[0], y: p[1], z: p[2],
    yaw: yawToScene(r[0]),
    pitch: r[1] || 0,
    /* 存档实体的原始 tag 留着：静不静止（NoAI）、是不是小羊、剪没剪毛，都从这里读 */
    tag,
  };
}

/* 读一个 entities region，返回实体数组。
 * 和区块一样走 regionEntries：头部 1024 项、每项 4 字节，高 3 字节是扇区号。
 * 文件缺省（大多数存档没有这个目录）时调用方给 null，别抛。 */
export async function loadEntityRegion(url) {
  const res = await fetch(url);
  if (!res.ok) return null;
  /* Vite dev 对不存在的 entities/*.mca 会回落到 index.html（200），
   * 直接丢给 regionEntries 会抛 DataView 越界；按 MIME 认掉这个假响应。 */
  if ((res.headers.get('content-type') || '').includes('text/html')) return null;
  const buf = await res.arrayBuffer();
  const out = [];
  for (const e of regionEntries(buf)) {
    let chunk;
    try { chunk = await readChunk(buf, e); } catch (err) { console.warn('skip entity chunk', e.cx, e.cz, err.message); continue; }
    for (const tag of chunk.Entities || []) {
      const ent = entityFromNbt(tag);
      if (ent) out.push(ent);
    }
  }
  return out;
}

/* 同一批 region 名字（r.0.0 这种）去试 entities/ 下的同名文件 */
export async function loadEntities(base, regions) {
  const all = [];
  for (const reg of regions) {
    const list = await loadEntityRegion(`${base}/entities/${reg}.mca`);
    if (list) all.push(...list);
  }
  return all;
}
