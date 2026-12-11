/* 水下 / 岩浆雾的取值回归。数字来自 26.4 反编译：
 *   WaterFogEnvironment  start = WATER_FOG_START_DISTANCE(-8)
 *                        end   = WATER_FOG_END_DISTANCE(96) * max(0.25, getWaterVision())
 *   LavaFogEnvironment   start 0.25 / end 1.0；抗火 0 / 5；旁观 -8 / renderDistance*0.5
 *   WATER_FOG_COLOR 默认 #050533，LavaFogEnvironment.COLOR = #991900 */
//    GitHub@StarsailsClover
import { MEDIUM_FOG, mediumFogRange } from '../src/world/env.js';

let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => {
  if (cond) { pass++; } else { fail++; console.log('FAIL ' + name + (extra ? '  ' + extra : '')); }
};

const near = (a, b, eps = 1e-6) => Math.abs(a - b) <= eps;

ok('water start is -8', mediumFogRange('water')[0] === -8);
ok('water end is 96 at full vision', mediumFogRange('water')[1] === 96);
ok('water vision floor is 0.25', mediumFogRange('water', { waterVision: 0.1 })[1] === 96 * 0.25);
ok('water vision scales the end', mediumFogRange('water', { waterVision: 0.5 })[1] === 48);
ok('lava start/end 0.25/1', mediumFogRange('lava')[0] === 0.25 && mediumFogRange('lava')[1] === 1);
ok('lava + fire resistance 0/5', mediumFogRange('lava', { fireResistance: true })[0] === 0 && mediumFogRange('lava', { fireResistance: true })[1] === 5);
ok('lava spectator -8 / half render distance', mediumFogRange('lava', { spectator: true, renderDistance: 96 })[0] === -8 && mediumFogRange('lava', { spectator: true, renderDistance: 96 })[1] === 48);
ok('air has no medium fog', mediumFogRange(null) === null);

ok('water fog colour is #050533', near(MEDIUM_FOG.water.color[0], 5 / 255) && near(MEDIUM_FOG.water.color[2], 0x33 / 255));
ok('lava fog colour is #991900', near(MEDIUM_FOG.lava.color[0], 0x99 / 255) && near(MEDIUM_FOG.lava.color[1], 0x19 / 255));

console.log(`medium-fog-test: ${pass} pass, ${fail} fail`);
if (fail) process.exit(1);
