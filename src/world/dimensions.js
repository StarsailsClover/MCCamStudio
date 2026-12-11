/* 维度表与跨维度坐标换算：数字全部来自 jar 里的 data/minecraft/dimension_type/*.json。
 *
 *   overworld : coordinate_scale 1.0, min_y -64, height 384, logical_height 384, has_skylight true
 *   the_nether: coordinate_scale 8.0, min_y   0, height 256, logical_height 128,
 *               has_skylight false, has_ceiling true, skybox "none", ambient_light 0.1, fixed time
 *   the_end   : coordinate_scale 1.0, min_y   0, height 256, logical_height 256, skybox "end"
 *
 * 传送换算按 NetherPortalBlock.getPortalDestination（26.4）：
 *   scale = DimensionType.getTeleportationScale(from, to) = from.coordinate_scale / to.coordinate_scale
 *   exit  = clampToBounds(x * scale, y, z * scale)      // y 不缩放
 * 传送门搜索半径按 PortalForcer.findClosestPortalPosition：
 *   radius = toNether ? 16 : 128
 */
//    GitHub@StarsailsClover

export const DIMENSIONS = {
  overworld: {
    coordinateScale: 1, minY: -64, height: 384, logicalHeight: 384,
    hasSkylight: true, hasCeiling: false, skybox: 'overworld', ambientLight: 0,
  },
  the_nether: {
    coordinateScale: 8, minY: 0, height: 256, logicalHeight: 128,
    hasSkylight: false, hasCeiling: true, skybox: 'none', ambientLight: 0.1,
  },
  the_end: {
    coordinateScale: 1, minY: 0, height: 256, logicalHeight: 256,
    hasSkylight: true, hasCeiling: false, skybox: 'end', ambientLight: 0.25,
  },
};

/* 16 是「去下界」的搜索半径，128 是「出下界」的搜索半径（PortalForcer 的两个常量） */
export const PORTAL_SEARCH_RADIUS = { toNether: 16, toOverworld: 128 };

export function teleportScale(from, to) {
  const a = DIMENSIONS[from], b = DIMENSIONS[to];
  if (!a || !b) throw new Error(`unknown dimension: ${from} -> ${to}`);
  return a.coordinateScale / b.coordinateScale;
}

/* y 不缩放；原版还会按目标维度的世界边界夹一次，这里只做纯粹的坐标换算 */
export function mapPosition([x, y, z], from, to) {
  const s = teleportScale(from, to);
  return [x * s, y, z * s];
}

/* 主世界 → 下界：除以 8；下界 → 主世界：乘 8。整数方块坐标用 floor 对齐 POI 搜索点 */
export function portalSearchRadius(toNether) {
  return toNether ? PORTAL_SEARCH_RADIUS.toNether : PORTAL_SEARCH_RADIUS.toOverworld;
}

/* 一个维度的可用高度范围（世界边界内的合法 y） */
export function clampY(dim, y) {
  const d = DIMENSIONS[dim];
  if (!d) return y;
  return Math.max(d.minY, Math.min(d.minY + d.height - 1, y));
}
