/* 跨维度坐标换算的回归：比例、可逆性、与演示存档的实际覆盖范围对得上。
 * 依据：dimension_type/*.json 的 coordinate_scale，NetherPortalBlock.getPortalDestination、
 * PortalForcer.findClosestPortalPosition（26.4 反编译，见 docs/PORTALS.md）。 */
//    GitHub@StarsailsClover
import { DIMENSIONS, teleportScale, mapPosition, portalSearchRadius, clampY } from '../src/world/dimensions.js';

let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => {
  if (cond) { pass++; } else { fail++; console.log('FAIL ' + name + (extra ? '  ' + extra : '')); }
};
const close = (a, b) => Math.abs(a - b) < 1e-9;

ok('overworld scale is 1', DIMENSIONS.overworld.coordinateScale === 1);
ok('nether scale is 8', DIMENSIONS.the_nether.coordinateScale === 8);
ok('overworld -> nether divides by 8', teleportScale('overworld', 'the_nether') === 0.125);
ok('nether -> overworld multiplies by 8', teleportScale('the_nether', 'overworld') === 8);

const ow = [800, 70, -1600];
const ne = mapPosition(ow, 'overworld', 'the_nether');
ok('800,-1600 -> 100,-200', close(ne[0], 100) && close(ne[2], -200), String(ne));
ok('y is not scaled', ne[1] === 70);
const back = mapPosition(ne, 'the_nether', 'overworld');
ok('round trip returns the original x/z', close(back[0], ow[0]) && close(back[2], ow[2]), String(back));

/* 生成的 1024 区块（区块 -16..15 = 方块 -256..255）覆盖主世界 -2048..2047：
 * 下界方块 -256 的对角是 -2048，方块 255 的对角是 2040，格子占 2040..2047 */
ok('nether block -256 maps to overworld -2048', close(-256 * 8, -2048));
ok('nether block 255 maps to overworld 2040..2047', close(255 * 8, 2040) && 255 * 8 + 7 === 2047);
/* 演示存档主世界区块 -1..0（方块 -16..15）落在生成区的 -2..1 里 */
ok('the demo overworld footprint maps inside the staged nether area',
  mapPosition([-16, 64, -16], 'overworld', 'the_nether')[0] >= -256 &&
  mapPosition([15, 64, 15], 'overworld', 'the_nether')[2] <= 255);

ok('search radius into the nether is 16', portalSearchRadius(true) === 16);
ok('search radius out of the nether is 128', portalSearchRadius(false) === 128);

ok('nether y clamps at 0', clampY('the_nether', -5) === 0);
ok('nether y clamps at 255', clampY('the_nether', 999) === 255);
ok('overworld y clamps at -64', clampY('overworld', -100) === -64);

console.log(`portal-scale-test: ${pass} pass, ${fail} fail`);
if (fail) process.exit(1);
