/* ModelStudio B7 纯逻辑回归：贴图工具（Bresenham/橡皮/油漆桶/取色）+ UV 矩形拖拽/缩放 + 帧时间条换算 */
//    GitHub@StarsailsClover
import assert from 'node:assert/strict';
import {
  hexToRgba, rgbaToHex, paintPixel, paintLine, floodFill, pickPixel,
  normalizeUVRect, uvHandleIndices, moveUVRect, resizeUVRect, uvDeltaFromPixels,
} from '../src/model/textureTools.js';
import { animationTimeline, frameStepAtTime, animTimeForRatio, frameAtTime } from '../src/model/texAnim.js';

let count = 0;
const ok = (c, m) => { assert.ok(c, m); count++; };
const eq = (a, b, m) => { assert.deepEqual(a, b, m); count++; };
const img = (w, h, fill = [0, 0, 0, 0]) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4).fill(0).map((_, i) => fill[i % 4]) });
const pixel = (im, x, y) => Array.from(im.data.slice((y * im.width + x) * 4, (y * im.width + x) * 4 + 4));

/* hex / rgba */
eq(hexToRgba('#ff8000'), [255, 128, 0, 255], 'hex → rgba');
eq(hexToRgba('#0f0'), [0, 255, 0, 255], '短 hex → rgba');
ok(hexToRgba('nope') === null, '非法颜色返回 null');
eq(rgbaToHex([255, 128, 0, 1]), '#ff8000', 'rgba → hex');

/* pencil / line / erase */
{
  const im = img(8, 8);
  ok(paintPixel(im, 2, 3, hexToRgba('#112233')), 'paintPixel 命中原点');
  eq(pixel(im, 2, 3), [0x11, 0x22, 0x33, 255], '像素色');
  ok(!paintPixel(im, -1, 0, [1, 2, 3, 255]), '越界不画');
  const n = paintLine(im, 0, 0, 4, 4, hexToRgba('#ffffff'));
  eq(n, 5, 'Bresenham 对角线 5 像素');
  eq(pixel(im, 3, 3), [255, 255, 255, 255], '对角线中点补上');
  ok(paintPixel(im, 1, 1, null, { erase: true }), '橡皮清像素');
  eq(pixel(im, 1, 1), [0, 0, 0, 0], '橡皮后透明');
  const n2 = paintLine(im, 7, 0, 0, 0, [9, 9, 9, 255]);
  eq(n2, 8, '水平线 8 像素');
}

/* flood fill */
{
  const im = img(5, 5, [10, 20, 30, 255]);
  // 设置一个不同色竖线把区域隔开
  for (let y = 0; y < 5; y++) paintPixel(im, 2, y, [99, 99, 99, 255]);
  const n = floodFill(im, 0, 0, [200, 0, 0, 255]);
  eq(n, 10, '只填左半连通区域 2×5');
  eq(pixel(im, 1, 4), [200, 0, 0, 255], '左半填充');
  eq(pixel(im, 3, 0), [10, 20, 30, 255], '右半未受影响');
  eq(pixel(im, 2, 0), [99, 99, 99, 255], '边界线未受影响');
  eq(floodFill(im, 0, 0, [200, 0, 0, 255]), 0, '同色重填无变化');
  const cleared = floodFill(im, 3, 0, null, { erase: true });
  eq(cleared, 10, '橡皮油漆桶清掉右半连通区');
  eq(pixel(im, 3, 0), [0, 0, 0, 0], '清成透明');
  // 对角不连通（4 邻接）
  const d = img(3, 3);
  paintPixel(d, 0, 0, [1, 1, 1, 255]); paintPixel(d, 1, 1, [1, 1, 1, 255]);
  eq(floodFill(d, 0, 0, [2, 2, 2, 255]), 1, '4 邻接不穿过对角');
  eq(pixel(d, 1, 1), [1, 1, 1, 255], '对角像素保留');
  eq(floodFill(im, 99, 0, [1, 1, 1, 255]), 0, '越界填色返回 0');
  eq(pickPixel(im, 1, 1), { r: 200, g: 0, b: 0, a: 255 }, '吸管取 RGBA');
  ok(pickPixel(im, -1, 0) === null, '越界取色返回 null');
}

/* UV 几何 */
{
  eq(normalizeUVRect([16, 16, 0, 32]), {
    u0: 16, v0: 16, u1: 0, v1: 32, minU: 0, maxU: 16, minV: 16, maxV: 32,
    width: 16, height: 16, invertedU: true, invertedV: false,
  }, 'normalize 反转 UV');
  eq(uvHandleIndices([16, 16, 0, 32], { u: 'min', v: 'min' }), { uIndex: 1, vIndex: 0 }, '反转 U：物理左边改 u1 端点');
  eq(uvHandleIndices([0, 0, 16, 16], { u: 'max', v: null }), { uIndex: 1, vIndex: null }, '正向 max 改端点 2');
  eq(moveUVRect([0, 0, 8, 8], 4, -3, { uvWidth: 16, uvHeight: 16 }), [4, 0, 12, 8], '移动并夹到上边');
  eq(moveUVRect([4, 4, 12, 12], 99, -99, { uvWidth: 16, uvHeight: 16 }), [8, 0, 16, 8], '移动双轴夹紧');
  eq(moveUVRect([0, 0, 8, 8], 1.4, 1.6, { snap: 1 }), [1, 2, 9, 10], '移动按 texel 取整');
  eq(moveUVRect([3, 16, 0, 32], 5, 0, { uvWidth: 16, uvHeight: 32 }), [8, 16, 5, 32], '反转 UV 移动后保持反转');
  const idx = uvHandleIndices([0, 0, 16, 16], { u: 'max', v: 'max' });
  eq(resizeUVRect([0, 0, 16, 16], -4, -2, { ...idx, uvWidth: 16, uvHeight: 16 }), [0, 0, 12, 14], '右下角缩放');
  eq(resizeUVRect([0, 0, 16, 16], 20, 20, { ...idx, uvWidth: 16, uvHeight: 16 }), [0, 0, 16, 16], '缩放夹到 UV 上限');
  eq(resizeUVRect([0, 0, 16, 16], -99, -99, { ...idx, uvWidth: 16, uvHeight: 16 }), [0, 0, 0, 0], '缩放可收成 0');
  eq(resizeUVRect([2, 3, 10, 12], 99, -99, { uIndex: 1, vIndex: 0, uvWidth: 16, uvHeight: 16 }), [2, 0, 16, 12], '对边缩放互不影响');
  const inv = uvHandleIndices([0, 0, 16, 32], { u: 'min', v: null });
  // 拖过对侧：u0 从 0 向右拖到 20 → clamp 16，与 u1=16 重合；再 drag 仍 clamped
  eq(resizeUVRect([0, 0, 16, 32], 20, 0, { ...inv, uvWidth: 16, uvHeight: 16 }), [16, 0, 16, 32], '边缩放可越过并夹紧');
  eq(uvDeltaFromPixels(24, 16, 240, 160, 16, 16), { du: 1.6, dv: 1.6 }, '面板像素 → texel 位移');
}

/* 帧时间条换算 */
{
  const tex = {
    width: 16, height: 64, uv_width: 16, uv_height: 16,
    frame_time: 2, frame_order_type: 'custom', frame_order: '0:1 2:3 1:2',
  };
  const tl = animationTimeline(tex, { width: 16, height: 16 });
  eq(tl.steps, [{ frame: 0, ticks: 1 }, { frame: 2, ticks: 3 }, { frame: 1, ticks: 2 }], 'custom 时间线步骤');
  eq(tl.total, 6, '总 tick');
  const s0 = frameStepAtTime(tex, 0.025, { width: 16, height: 16 });
  eq(s0.stepIndex, 0, 't=0.5 tick 在第 0 步');
  eq(s0.frame, 0, '第 0 步帧 0');
  const s1 = frameStepAtTime(tex, 0.1, { width: 16, height: 16 }); // 2 tick
  eq([s1.stepIndex, s1.frame, s1.localTicks], [1, 2, 1], 't=2 tick 在第 1 步 loc=1');
  const s2 = frameStepAtTime(tex, 0.25, { width: 16, height: 16 }); // 5 tick
  eq([s2.stepIndex, s2.frame, s2.localTicks], [2, 1, 1], 't=5 tick 在第 2 步');
  const wrap = frameStepAtTime(tex, 0.3, { width: 16, height: 16 }); // 6 tick → 0
  eq([wrap.stepIndex, wrap.frame, wrap.localTicks], [0, 0, 0], 't=6 tick 回绕');
  for (const r of [0, 0.16, 0.5, 0.75, 0.9999]) {
    const t = animTimeForRatio(tex, r, { width: 16, height: 16 });
    const st = frameStepAtTime(tex, t, { width: 16, height: 16 });
    eq(st.frame, frameAtTime(tex, t, { width: 16, height: 16 }).frame, `ratio ${r} 与 frameAtTime 一致`);
    ok(st.ratio >= r - 1e-3 && st.ratio <= r + 0.01, `ratio ${r} 映射回播放头`);
  }
  const end = animTimeForRatio(tex, 1, { width: 16, height: 16 });
  eq(frameStepAtTime(tex, end, { width: 16, height: 16 }).stepIndex, 2, 'ratio=1 落在最后一步');
}

console.log(`model-b7-test: ${count} assertions OK`);
