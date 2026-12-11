/* 世界告示牌文字：纯几何回归
 * 这里不测字体像不像，只测「每个文字像素段是否变成正确的 11-float 四边形」：
 * uv=-1、颜色/亮度、正反面 z 偏移、texel→block 的 1/16 换算。
 */
//    GitHub@StarsailsClover
import assert from 'node:assert/strict';

globalThis.document = {
  createElement() {
    return {
      width: 0, height: 0,
      getContext() {
        return {
          clearRect() {}, fillText() {}, set font(v) {}, set fillStyle(v) {}, set shadowColor(v) {}, set shadowBlur(v) {},
          measureText: () => ({ width: 8 }),
          getImageData: (x, y, w, h) => {
            const data = new Uint8ClampedArray(w * h * 4);
            for (let i = 0; i < data.length; i += 4) data.fill(255, i, i + 4);
            return { data };
          },
        };
      },
    };
  },
};

const { buildSignTextVertices } = await import('../src/world/signmesh.js');

const be = {
  front: { lines: ['MCCS', 'Hello', '世界', '26.4'], color: 'black', glowing: false },
  back: { lines: ['Back'], color: 'white', glowing: true },
};
const sign = (name, props = {}) => {
  const d = buildSignTextVertices({ name, props, be, x: 10, y: 20, z: 30, light: 240 });
  assert.equal(d.length % 11, 0, `${name} 顶点不是 11-float`);
  assert.ok(d.length > 0, `${name} 没有生成文字`);
  for (let i = 0; i < d.length; i += 11) {
    assert.equal(d[i + 3], -1, `${name} 文字 uv.x 应是 -1`);
    assert.equal(d[i + 4], -1, `${name} 文字 uv.y 应是 -1`);
    assert.ok(d[i + 5] === 1, `${name} shade 应是 1`);
    assert.ok(d[i + 10] === 240 || d[i + 10] === 1000, `${name} 亮度不合法`);
  }
  return d;
};

const upright = sign('minecraft:oak_sign', { rotation: '0' });
const zs = Array.from({ length: upright.length / 11 }, (_, i) => upright[i * 11 + 2]);
assert.ok(Math.min(...zs) > 30.45 && Math.max(...zs) < 30.55, '立牌文字平面应贴在 z=30.45..30.55');
const ys = Array.from({ length: upright.length / 11 }, (_, i) => upright[i * 11 + 1]);
assert.ok(Math.min(...ys) >= 20 && Math.max(...ys) <= 21.2, '立牌文字 y 不应跑出方块');

const wall = sign('minecraft:oak_wall_sign', { facing: 'north' });
const wxs = Array.from({ length: wall.length / 11 }, (_, i) => wall[i * 11]);
assert.ok(Math.min(...wxs) >= 9.4 && Math.max(...wxs) <= 10.6, '墙挂文字 x 不应跑出方块');

const hang = sign('minecraft:oak_hanging_sign', { rotation: '4' });
assert.ok(hang.length > 0, '悬挂牌文字为空');

const glow = sign('minecraft:oak_sign', { rotation: '0' });
const lights = new Set(Array.from({ length: glow.length / 11 }, (_, i) => glow[i * 11 + 10]));
assert.ok(lights.has(1000), '背面 glowing 文字应标记满亮');

console.log(`world sign: ${upright.length / 11} / ${wall.length / 11} / ${hang.length / 11} verts · 几何/UV/亮度通过`);
