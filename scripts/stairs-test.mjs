/* 楼梯形状：StairBlock.getStairsShape 的四种结果。跑法：node scripts/stairs-test.mjs */
import { stairShapeAt, refreshStairsAround, CCW } from '../src/world/stairs.js';

let pass = 0, fail = 0;
const ok = (n, c, e = '') => { if (c) { pass++; console.log('  ok  ' + n); } else { fail++; console.log('FAIL  ' + n + (e ? '  ' + e : '')); } };

function fakeWorld(entries) {
  const map = new Map();
  for (const [pos, v] of entries) map.set(pos.join(','), v);
  return {
    blockNameAtWorld: (x, y, z) => map.get([x, y, z].join(','))?.n || null,
    propsAtWorld: (x, y, z) => map.get([x, y, z].join(','))?.p || null,
    setBlock: (x, y, z, n, p) => { map.set([x, y, z].join(','), { n, p }); return true; },
    get: (x, y, z) => map.get([x, y, z].join(',')),
  };
}
const S = (facing, half = 'bottom') => ({ n: 'minecraft:oak_stairs', p: { facing, half, shape: 'straight' } });

{
  const w = fakeWorld([]);
  ok('孤梯 straight', stairShapeAt(w, [0, 0, 0], 'east', 'bottom') === 'straight');
}
{
  /* A 朝东，behind(east) 放朝北的梯 → OUTER_LEFT（北 = 东的逆时针） */
  const w = fakeWorld([[[1, 0, 0], S('north')]]);
  ok('behind 异轴 + 背后空 → outer_left', stairShapeAt(w, [0, 0, 0], 'east', 'bottom') === 'outer_left');
  ok('CCW(east)=north', CCW.east === 'north');
  const w2 = fakeWorld([[[1, 0, 0], S('south')]]);
  ok('behind 南 → outer_right', stairShapeAt(w2, [0, 0, 0], 'east', 'bottom') === 'outer_right');
}
{
  /* front(west) 放朝北的梯 → INNER_LEFT */
  const w = fakeWorld([[[-1, 0, 0], S('north')]]);
  ok('front 异轴 → inner_left', stairShapeAt(w, [0, 0, 0], 'east', 'bottom') === 'inner_left');
  const w2 = fakeWorld([[[-1, 0, 0], S('south')]]);
  ok('front 南 → inner_right', stairShapeAt(w2, [0, 0, 0], 'east', 'bottom') === 'inner_right');
}
{
  /* 同轴不拐角；半格不同不拐角 */
  const w = fakeWorld([[[1, 0, 0], S('east')]]);
  ok('同轴 → straight', stairShapeAt(w, [0, 0, 0], 'east', 'bottom') === 'straight');
  const w2 = fakeWorld([[[1, 0, 0], S('north', 'top')]]);
  ok('半格不同 → straight', stairShapeAt(w2, [0, 0, 0], 'east', 'bottom') === 'straight');
  /* behind 那格是异轴梯，但它背后被同向同半梯顶住 → 不拐 */
  const w3 = fakeWorld([[[1, 0, 0], S('north')], [[1, 0, 1], S('east')]]);
  ok('behind 背后被同向梯顶住 → straight', stairShapeAt(w3, [0, 0, 0], 'east', 'bottom') === 'straight');
}
{
  const w = fakeWorld([[[0, 0, 0], S('east')], [[1, 0, 0], S('north')]]);
  const n = refreshStairsAround(w, [1, 0, 0]);
  ok('放方块后邻居梯形状刷新', n === 1 && w.get(0, 0, 0).p.shape === 'outer_left', JSON.stringify(w.get(0, 0, 0)));
}

console.log(`stairs-test: ${pass} pass, ${fail} fail`);
if (fail) process.exit(1);
