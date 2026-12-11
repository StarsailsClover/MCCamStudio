/* 世界端头颅：mesher 不能再把 blocks.min 的 synth 盒子当成品。
 * 用一个很小的假世界直接跑 meshChunk，断言真实 SkullModel/DragonHeadModel 面数、
 * 地面 rotation 与墙挂 facing 的变换确实进了顶点。 */
//    GitHub@StarsailsClover
import fs from 'node:fs';
import assert from 'node:assert/strict';

globalThis.location = { search: '' };
const { meshChunk } = await import('../src/world/mesher.js');

const packed = JSON.parse(fs.readFileSync(new URL('../public/world/blocks.min.json', import.meta.url)));
const BLOCK = 'minecraft:skeleton_skull';
const DRAGON = 'minecraft:dragon_head';

function fakeChunk(name, props) {
  const ids = new Uint16Array(4096);
  ids[0] = 1;
  return {
    cx: 0, cz: 0,
    secs: new Map([[0, { pal: ['minecraft:air', name], props: [null, props || null], ids }]]),
  };
}
function fakeWorld(name, props) {
  const chunk = fakeChunk(name, props);
  return {
    chunk,
    world: {
      palette: {
        ofState: () => 0,
        mats: [{ name, faces: [], transparent: false }],
        uv: (tex) => packed.uv[tex] || [0, 0, 1, 1, 16, 16],
      },
      blockNameAt(p, lx, wy, lz) {
        const i = ((wy & 15) * 16 + (((lz % 16) + 16) % 16)) * 16 + (((lx % 16) + 16) % 16);
        return p.pal[p.ids[i]] || null;
      },
      blockNameAtWorld: () => null,
      propsAtWorld: () => props || null,
      lightPacked: () => 1000,
      occludesAt: () => false,
      solid: () => 0,
    },
  };
}
function mesh(name, props) {
  const { chunk, world } = fakeWorld(name, props);
  const m = meshChunk(chunk, world);
  const pts = [];
  for (let i = 0; i < m.data.length; i += 11) pts.push([m.data[i], m.data[i + 1], m.data[i + 2]]);
  return { ...m, pts };
}

/* 新头颅也必须走同一套：猪灵 36 面（6 盒 × 6），玩家 6 面。 */
const pig = mesh('minecraft:piglin_head', { rotation: '0' });
assert.equal(pig.quads, 36, 'piglin_head 应是 36 面');
const player = mesh('minecraft:player_head', { rotation: '0' });
assert.equal(player.quads, 6, 'player_head 应是 6 面');
const pigWall = mesh('minecraft:piglin_wall_head', { facing: 'south' });
assert.equal(pigWall.quads, 36, 'piglin_wall_head 应是 36 面');
assert.ok(Math.min(...pigWall.pts.map((p) => p[1])) >= 0.24, '墙挂猪灵头应抬到 y=4/16 以上');

const sk = mesh(BLOCK, { rotation: '0' });
assert.equal(sk.quads, 6, 'skeleton_skull 应是 6 面');
assert.ok(sk.data.length > 0, 'skeleton_skull 没有顶点');
const x0 = Math.min(...sk.pts.map((p) => p[0]));
const x1 = Math.max(...sk.pts.map((p) => p[0]));
assert.ok(x0 >= 0.24 && x1 <= 0.76, `骷髅头 x 应落在方块内 4..12/16，实际 ${x0}..${x1}`);

const dragon = mesh(DRAGON, {});
assert.equal(dragon.quads, 42, 'dragon_head 应是 42 面');
const turned = mesh(DRAGON, { rotation: '4' });
const zspan = (m) => Math.max(...m.pts.map((p) => p[2])) - Math.min(...m.pts.map((p) => p[2]));
assert.ok(Math.abs(zspan(turned) - zspan(dragon)) > 0.1, '地面 rotation=4 没有改变龙首深度轴');
const wall = mesh('minecraft:dragon_wall_head', { facing: 'south' });
assert.equal(wall.quads, 42, 'dragon_wall_head 应是 42 面');
assert.ok(Math.min(...wall.pts.map((p) => p[1])) >= 0.24, '墙挂龙首应抬到 y=4/16 以上');

console.log('world skull: 骷髅 6 / 龙 42 / 猪灵 36 / 玩家 6 面 · 地面 rotation 与墙挂 facing 生效');
