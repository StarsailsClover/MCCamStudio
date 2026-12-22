/* ModelStudio 渲染层回归（纯 node）：
 *   - transform.js：elementMatrix ≡ doc.js elementPoint（逐点），组嵌套矩阵；
 *   - mesh.js：Blockbench setShape/updateFaces/updateUV 口径（顶点顺序、索引、面旋转、box UV 防渗边、
 *     贴图分层、enabled:false、inflate、组变换、隐藏）；
 *   - pick.js：射线 × OBB（命中面 / 最近命中 / 旋转后命中 / 未命中）；
 *   - render.js：modelCamera 投影方向、cameraRay 往返、projectPoint 屏幕坐标。
 */
//    GitHub@StarsailsClover
import assert from 'node:assert/strict';
import { createModel, createCube, createGroup, createTexture, FACE_NAMES, elementPoint } from '../src/model/doc.js';
import { elementMatrix, modelMatrices, transformPoint, mat4RotateZYX } from '../src/model/transform.js';
import { buildModelMesh, cubeOutline, resolveFaceUV, rotateCornerUVs, facePositions, FACE_SHADE } from '../src/model/mesh.js';
import { rayCubes, rayBox } from '../src/model/pick.js';
import { modelCamera, cameraRay, projectPoint } from '../src/model/render.js';

let count = 0;
const ok = (cond, msg) => { assert.ok(cond, msg); count++; };
const near = (a, b, eps = 1e-6) => { assert.ok(Math.abs(a - b) <= eps, `${a} ≉ ${b}`); count++; };
const nearAll = (a, b, eps = 1e-6) => { assert.equal(a.length, b.length); a.forEach((v, i) => near(v, b[i], eps)); };

/* ── 1. transform.js ── */
{
  const el = createCube({
    from: [2, 3, 4], to: [10, 12, 8], origin: [5, 6, 7], rotation: [30, -40, 25], rescale: true,
  });
  const m = elementMatrix(el);
  const pts = [[2, 3, 4], [10, 12, 8], [1, 15, -3], [6, 6, 6], [0, 0, 0]];
  for (const p of pts) nearAll(transformPoint(m, p), elementPoint(el, p), 1e-6);

  /* 旋转矩阵和 rotateVec3 对同一向量结果一致（绕原点） */
  const rot = mat4RotateZYX([12, 34, 56]);
  nearAll(transformPoint(rot, [1, 2, 3]), elementPoint({ origin: [0, 0, 0], rotation: [12, 34, 56], rescale: false }, [1, 2, 3]), 1e-6);
}

/* 组嵌套：父组绕 pivot 转 90° → 子立方体整体跟着走 */
{
  const cube = createCube({ uuid: 'c1', from: [0, 0, 0], to: [2, 2, 2] });
  const child = createGroup({ uuid: 'g2', name: 'child', origin: [4, 0, 0], rotation: [0, 0, 0], children: ['c1'] });
  const parent = createGroup({ uuid: 'g1', name: 'parent', origin: [0, 0, 0], rotation: [0, 90, 0], children: [child] });
  const doc = createModel({ elements: [cube], outliner: [parent] });
  const list = modelMatrices(doc);
  assert.equal(list.length, 1); count++;
  assert.equal(list[0].cube.uuid, 'c1'); count++;
  assert.deepEqual(list[0].path, ['parent', 'child']); count++;
  /* 绕 Y 90°（ZYX 下 Ry·Rx·Rz；纯 Y）：(x,y,z) → (z, y, -x)。立方体中心 (1,1,1) → (1,1,-1)
   * 子组 origin (4,0,0) 是模型空间绝对坐标，也是由父组旋转变换的（子组本地点仍在原坐标系）。 */
  const centerLocal = [1, 1, 1];
  const w = transformPoint(list[0].matrix, centerLocal);
  /* parent: Ry90; child pivot (4,0,0) identity; cube at (1,1,1) → (1,1,1) → Ry90 → (1,1,-1) */
  nearAll(w, [1, 1, -1], 1e-6);

  /* 子组自己绕 pivot (4,0,0) 转 90°（Y）：点 (2,0,0) 相对 pivot (-2,0,0) → Ry90 → (0,0,2) → +pivot (4,0,2) */
  const g2 = createGroup({ uuid: 'g2', name: 'child', origin: [4, 0, 0], rotation: [0, 90, 0], children: ['c1'] });
  const doc2 = createModel({ elements: [createCube({ uuid: 'c1', from: [0, 0, 0], to: [4, 2, 2] })], outliner: [g2] });
  const m2 = modelMatrices(doc2)[0].matrix;
  /* 立方体角 (2,0,0)（相对组 pivot 在 x 方向 -2）：转 90° 后 → (4,0,2) */
  nearAll(transformPoint(m2, [2, 0, 0]), [4, 0, 2], 1e-6);
}

/* ── 2. mesh.js ── */
{
  const tex = createTexture({ uuid: 'tex1', name: 'stone', width: 16, height: 16 });
  const cube = createCube({
    uuid: 'c1', from: [0, 0, 0], to: [16, 16, 16],
    faces: {
      north: { texture: 'tex1', uv: [0, 0, 16, 16] },
      south: { texture: 'tex1', uv: [0, 0, 8, 8] },
    },
  });
  const doc = createModel({ textures: [tex], elements: [cube], outliner: ['c1'] });
  const mesh = buildModelMesh(doc);
  assert.equal(mesh.quads, 6); count++;
  assert.equal(mesh.layers.length, 2); count++;
  assert.equal(mesh.layers[0].key, 'tex1'); count++;
  assert.equal(mesh.layers[0].data.length, 2 * 6 * 6); count++;
  assert.equal(mesh.layers[1].key, ''); count++;
  assert.equal(mesh.layers[1].data.length, 4 * 6 * 6); count++;
  /* 三角形 (v0,v2,v1)：north 的 v0=(X,Y,z)=(16,16,0)，v2=(X,y,z)=(16,0,0)，v1=(x,Y,z)=(0,16,0) */
  const d = mesh.layers[0].data;
  nearAll(d.slice(0, 6), [16, 16, 0, 0, 0, FACE_SHADE.north], 1e-6);
  nearAll(d.slice(6, 12), [16, 0, 0, 0, 1, FACE_SHADE.north], 1e-6);
  nearAll(d.slice(12, 18), [0, 16, 0, 1, 0, FACE_SHADE.north], 1e-6);
  /* 第二三角形 (v2,v3,v1)：v3=(x,y,z)=(0,0,0) uv=(u1,v1)；v1 仍是 (0,16,0) */
  nearAll(d.slice(24, 30), [0, 0, 0, 1, 1, FACE_SHADE.north], 1e-6);
  nearAll(d.slice(30, 36), [0, 16, 0, 1, 0, FACE_SHADE.north], 1e-6);
  /* south 面 uv 8×8 → 0.5 */
  const sOff = 36;
  nearAll(d.slice(sOff, sOff + 6), [0, 16, 16, 0, 0, FACE_SHADE.south], 1e-6);
  /* 包围盒 */
  assert.deepEqual(mesh.bounds.min.map((v) => +v.toFixed(3)), [0, 0, 0]); count++;
  assert.deepEqual(mesh.bounds.max.map((v) => +v.toFixed(3)), [16, 16, 16]); count++;
}

/* 六个面的顶点顺序 / 法向朝向（和 Blockbench setShape 一致） */
{
  const f = [0, 0, 0], t = [2, 4, 6];
  assert.deepEqual(facePositions('east', f, t), [[2, 4, 6], [2, 4, 0], [2, 0, 6], [2, 0, 0]]); count++;
  assert.deepEqual(facePositions('west', f, t), [[0, 4, 0], [0, 4, 6], [0, 0, 0], [0, 0, 6]]); count++;
  assert.deepEqual(facePositions('up', f, t), [[0, 4, 0], [2, 4, 0], [0, 4, 6], [2, 4, 6]]); count++;
  assert.deepEqual(facePositions('down', f, t), [[0, 0, 6], [2, 0, 6], [0, 0, 0], [2, 0, 0]]); count++;
  assert.deepEqual(facePositions('south', f, t), [[0, 4, 6], [2, 4, 6], [0, 0, 6], [2, 0, 6]]); count++;
  assert.deepEqual(facePositions('north', f, t), [[2, 4, 0], [0, 4, 0], [2, 0, 0], [0, 0, 0]]); count++;
  /* 朝向：三角形 (v0,v2,v1) 的叉积应与外法线同向（逆时针朝外） */
  for (const dir of FACE_NAMES) {
    const p = facePositions(dir, f, t);
    const a = [p[2][0] - p[0][0], p[2][1] - p[0][1], p[2][2] - p[0][2]];
    const b = [p[1][0] - p[0][0], p[1][1] - p[0][1], p[1][2] - p[0][2]];
    const n = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    const expect = { north: [0, 0, -1], south: [0, 0, 1], east: [1, 0, 0], west: [-1, 0, 0], up: [0, 1, 0], down: [0, -1, 0] }[dir];
    const len = Math.hypot(...n);
    nearAll(n.map((v) => v / len), expect, 1e-9);
  }
}

/* 面旋转：Blockbench updateUV 的 90° 循环（arr=[a2,a0,a3,a1]） */
{
  const base = [[0, 0], [1, 0], [0, 1], [1, 1]];
  assert.deepEqual(rotateCornerUVs(base, 0), base); count++;
  assert.deepEqual(rotateCornerUVs(base, 90), [[0, 1], [0, 0], [1, 1], [1, 0]]); count++;
  assert.deepEqual(rotateCornerUVs(base, 180), [[1, 1], [0, 1], [1, 0], [0, 0]]); count++;
  assert.deepEqual(rotateCornerUVs(base, 270), [[1, 0], [1, 1], [0, 0], [0, 1]]); count++;
  /* 旋转四次回原样 */
  assert.deepEqual(rotateCornerUVs(rotateCornerUVs(base, 90), 270), base); count++;

  const tex = createTexture({ uuid: 't', name: 't' });
  const cube = createCube({
    uuid: 'c', from: [0, 0, 0], to: [4, 4, 4],
    faces: { north: { texture: 't', uv: [0, 0, 4, 4], rotation: 90 }, up: { texture: 't', uv: [0, 0, 4, 4], rotation: 180 } },
  });
  const mesh = buildModelMesh(createModel({ textures: [tex], elements: [cube], outliner: ['c'] }));
  const d = mesh.layers[0].data;
  /* north rotation 90：v0(TL) 取 (u0,v1) → texel (0,4) → uv (0, 0.25) */
  nearAll(d.slice(3, 5), [0, 0.25], 1e-6);
  /* up rotation 180：layer 't' 里第二组（up）从 36 开始；v1(TR) 取 (u0,v1) */
  nearAll(d.slice(36 + 12 + 3, 36 + 12 + 5), [0, 0.25], 1e-6);
}

/* box UV：resolveFaceUV 走 boxUV，带 1/64 防渗边；mirror_uv 翻 u */
{
  const cube = createCube({
    uuid: 'c', from: [0, 0, 0], to: [4, 6, 2], box_uv: true,
    faces: Object.fromEntries(FACE_NAMES.map((f) => [f, { texture: 't' }])),
  });
  const doc = createModel({ elements: [cube], outliner: ['c'] });
  const n = resolveFaceUV(doc, cube, 'north');
  /* boxUV north: from [d, d] = [2,2], size [w,h]=[4,6] → [2,2,6,8]；防渗边 1/64 */
  assert.deepEqual(n, [2 + 1 / 64, 2 + 1 / 64, 6 - 1 / 64, 8 - 1 / 64]); count++;
  const up = resolveFaceUV(doc, cube, 'up');
  /* boxUV up: from [d+w, d]=[6,2]，size [-w,-d]=[-4,-2] → [6,2,2,0]，u0>u1 → margin -1/64 */
  assert.deepEqual(up, [6 - 1 / 64, 2 - 1 / 64, 2 + 1 / 64, 0 + 1 / 64]); count++;
  const mc = createCube({ uuid: 'm', from: [0, 0, 0], to: [4, 6, 2], box_uv: true, mirror_uv: true });
  const eastM = resolveFaceUV(doc, mc, 'east');
  const westM = resolveFaceUV(doc, mc, 'west');
  /* mirror_uv（cube.js updateUV）：先每个面 from[0]+=size[0]、size[0]*=-1，再对调 east/west 的 from/size。
   * 原始 east=[0,2]+[2,6] → 翻后 [2,2]+[-2,6]；west=[6,2]+[2,6] → 翻后 [8,2]+[-2,6]；对调后
   * east = [8,2,6,8]（再防渗边），west = [2,2,0,8]。 */
  assert.deepEqual(eastM.map((v) => +v.toFixed(4)), [8 - 1 / 64, 2 + 1 / 64, 6 + 1 / 64, 8 - 1 / 64].map((v) => +v.toFixed(4))); count++;
  assert.deepEqual(westM.map((v) => +v.toFixed(4)), [2 - 1 / 64, 2 + 1 / 64, 0 + 1 / 64, 8 - 1 / 64].map((v) => +v.toFixed(4))); count++;
}

/* enabled:false 跳过；没挂贴图进 key=''；inflate 撑大盒；隐藏立方体不渲染 */
{
  const tex = createTexture({ uuid: 't', name: 't' });
  const c1 = createCube({
    uuid: 'c1', from: [2, 2, 2], to: [4, 4, 4], inflate: 1,
    faces: { north: { texture: 't', uv: [0, 0, 1, 1] }, east: { texture: 't', uv: [0, 0, 1, 1], enabled: false } },
  });
  const c2 = createCube({ uuid: 'c2', from: [0, 0, 0], to: [1, 1, 1] });
  const c3 = createCube({ uuid: 'c3', from: [0, 0, 0], to: [8, 8, 8], visibility: false });
  const doc = createModel({ textures: [tex], elements: [c1, c2, c3], outliner: ['c1', 'c2', 'c3'] });
  const mesh = buildModelMesh(doc);
  assert.equal(mesh.quads, 5 + 6); count++;
  assert.equal(mesh.layers.find((l) => l.key === '').data.length / 36, 4 + 6); count++;
  /* inflate 1：盒 1..5 × 1..5 × 1..5 */
  assert.deepEqual(mesh.bounds.min.map((v) => +v.toFixed(3)), [0, 0, 0]); count++;
  assert.deepEqual(mesh.bounds.max.map((v) => +v.toFixed(3)), [5, 5, 5]); count++;
  /* shade:false → 1 */
  const c4 = createCube({ uuid: 'c4', to: [2, 2, 2], shade: false });
  const m4 = buildModelMesh(createModel({ elements: [c4], outliner: ['c4'] }));
  near(m4.layers[0].data[5], 1); count++;
}

/* 组旋转作用在网格上：父组绕 Y 90° → 立方体 [0,0,0]-[2,2,2] 的 x/z 互换到负半轴 */
{
  const cube = createCube({ uuid: 'c1', from: [0, 0, 0], to: [2, 2, 2] });
  const g = createGroup({ uuid: 'g', name: 'g', origin: [0, 0, 0], rotation: [0, 90, 0], children: ['c1'] });
  const mesh = buildModelMesh(createModel({ elements: [cube], outliner: [g] }));
  /* Ry90：(x,y,z) → (z, y, -x)：x∈[0,2] z∈[0,2] → 世界 x∈[0,2] z∈[-2,0] */
  near(mesh.bounds.min[0], 0, 1e-6); near(mesh.bounds.max[0], 2, 1e-6);
  near(mesh.bounds.min[2], -2, 1e-6); near(mesh.bounds.max[2], 0, 1e-6);
}

/* 选中线框：12 条边 = 24 个顶点 */
{
  const cube = createCube({ uuid: 'c1', from: [0, 0, 0], to: [2, 2, 2] });
  const doc = createModel({ elements: [cube], outliner: ['c1'] });
  const out = cubeOutline(doc, 'c1');
  assert.equal(out.length, 24 * 3); count++;
  const none = cubeOutline(doc, 'nope');
  assert.equal(none, null); count++;
}

/* ── 3. pick.js ── */
{
  /* 轴对齐：从 (8,8,40) 向 -z 打 → 命中 south 面（z=16），t=24，面 south */
  const cube = createCube({ uuid: 'c1', from: [0, 0, 0], to: [16, 16, 16] });
  const doc = createModel({ elements: [cube], outliner: ['c1'] });
  const hit = rayCubes(doc, { o: [8, 8, 40], d: [0, 0, -1] });
  ok(hit && hit.uuid === 'c1', '命中');
  assert.equal(hit.face, 'south'); count++;
  near(hit.t, 24, 1e-6);
  nearAll(hit.normal, [0, 0, 1], 1e-6);
  nearAll(hit.point, [8, 8, 16], 1e-6);
  /* 从上方打 → up */
  const top = rayCubes(doc, { o: [8, 40, 8], d: [0, -1, 0] });
  assert.equal(top.face, 'up'); count++;
  near(top.t, 24, 1e-6);
  /* 没打中 */
  assert.equal(rayCubes(doc, { o: [40, 40, 40], d: [0, 0, -1] }), null); count++;
  /* 两个立方体取最近的那个：cf 在更靠前（z=20），即使大纲排在后面也先命中 */
  const cube2 = createCube({ uuid: 'c2', from: [4, 4, 17], to: [12, 12, 20] });
  const doc2 = createModel({ elements: [cube, cube2], outliner: ['c1', 'c2'] });
  const h2 = rayCubes(doc2, { o: [8, 8, 40], d: [0, 0, -1] });
  assert.equal(h2.uuid, 'c2'); count++;
  near(h2.t, 20, 1e-6);

  /* 旋转 90°（Y）后：立方体绕 origin [0,0,0] 转到 x∈[-16,0]；从 +z 打 (8,8) 打不中，(-8,8) 命中 */
  const rot = createCube({ uuid: 'r', from: [0, 0, 0], to: [16, 16, 4], origin: [0, 0, 0], rotation: [0, 90, 0] });
  const docR = createModel({ elements: [rot], outliner: ['r'] });
  /* (x,y,z) → (z, y, -x)：x∈[0,16], z∈[0,4] → 世界 x∈[0,4], z∈[-16,0] */
  assert.equal(rayCubes(docR, { o: [8, 8, 40], d: [0, 0, -1] }), null); count++;
  const hr = rayCubes(docR, { o: [2, 8, 40], d: [0, 0, -1] });
  ok(hr && hr.face === 'west', '旋转后命中');   // 局部的 west 面（-x）被 Ry90 转到世界 +z，朝 +z

  /* 组旋转 90° 后射线也能命中；从内部起点（t<0 入口）返回出口 t */
  const g = createGroup({ uuid: 'g', origin: [0, 0, 0], rotation: [0, 90, 0], children: ['r'] });
  const docG = createModel({ elements: [rot], outliner: [g] });
  /* 组再转 90° → 总 180°：盒世界 x∈[-16,0]，所以从 x=-2 打 */
  const hg = rayCubes(docG, { o: [-2, 8, 40], d: [0, 0, -1] });
  ok(hg && hg.uuid === 'r', '组旋转命中');
  const slab = rayBox([8, 8, 8], [0, 0, -1], [0, 0, 0], [16, 16, 16]);
  near(slab.t, 8, 1e-9); near(slab.sign, 1);
}

/* ── 4. camera ── */
{
  const cam = { yaw: 0.6, pitch: 0.3, dist: 40, target: [0, 8, 0] };
  const info = modelCamera(cam, 4 / 3);
  ok(Math.abs(Math.hypot(...info.eye.map((v, i) => v - info.target[i])) - 40) < 1e-3, 'eye 距离 = dist');
  /* 目标点投到屏幕中心 */
  const p = projectPoint(info, info.target, 800, 600);
  near(p[0], 400, 1e-3); near(p[1], 300, 1e-3);
  /* 射线往返：屏幕中心的射线应穿过 target */
  const r = cameraRay(info, 0, 0);
  ok(r, '有射线');
  const len = Math.hypot(...r.d);
  const d = r.d.map((v) => v / len);
  const toT = info.target.map((v, i) => v - r.o[i]);
  const proj = toT[0] * d[0] + toT[1] * d[1] + toT[2] * d[2];
  near(Math.hypot(toT[0] - d[0] * proj, toT[1] - d[1] * proj, toT[2] - d[2] * proj), 0, 1e-3);
  /* 屏幕点投影到射线：屏幕 (600, 150) → NDC (0.5, 0.5) 的射线穿过该点对应世界方向 */
  const sx = 600, sy = 150;
  const r2 = cameraRay(info, (sx / 800) * 2 - 1, 1 - (sy / 600) * 2);
  const len2 = Math.hypot(...r2.d);
  const t = 20;
  const wp = [r2.o[0] + r2.d[0] / len2 * t, r2.o[1] + r2.d[1] / len2 * t, r2.o[2] + r2.d[2] / len2 * t];
  const pp = projectPoint(info, wp, 800, 600);
  near(pp[0], sx, 0.05); near(pp[1], sy, 0.05);
  /* 正交相机 */
  const oinfo = modelCamera({ ...cam, ortho: true, span: 24 }, 2);
  ok(oinfo.ortho === true, 'ortho');
  const hitO = rayCubes(createModel({ elements: [createCube({ from: [-1, -1, -1], to: [1, 1, 1] })], outliner: [] }), { o: [0, 0, 10], d: [0, 0, -1] });
  assert.equal(hitO, null); count++;   // 不在 outliner 里的立方体不可拾取（大纲是唯一真源）
}

console.log(`model-render-test: ${count} 条断言通过`);