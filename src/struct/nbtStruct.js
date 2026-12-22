/* 原版结构 NBT（26.4）→ 方块网格
 *
 * 26.4 的调色板条目是 { id, properties }，不是 1.20 之前的 { Name, Properties }，两种都认。
 * 结构本体是 gzip 包着的 NBT（jar 里直接 -p 出来的就是 gzip 字节）。
 * 网格用 Uint16 存调色板下标：0 = 空气，i+1 = palette[i]。
 *
 * 解析与写回统一收口在 structDoc.js（带类型的方块实体 / 实体也一并保留）；
 * 这里保留旧入口与旧返回值形状（size / palette / blocks / dataVersion，另附 blockEntities / entities / format / version）。
 */
//    GitHub@StarsailsClover
import { parseStructureDoc } from './structDoc.js';

export async function parseStructure(buf) {
  return parseStructureDoc(buf);
}