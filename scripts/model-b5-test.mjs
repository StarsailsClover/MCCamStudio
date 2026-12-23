/* ModelStudio B5-1/B5-2 纯逻辑回归（node）：
 *   - hierarchy.js：树扁平行/有效标志继承、新建组、编组、改组、拖放改父子/相对排序（防成环）、删组连带立方体、
 *     剪贴板复制粘贴（uuid 重映射 / 名字唯一 / 嵌套组）、duplicateNodes；
 *   - transformEdit.js：多选平移（父组旋转下的方向换算）、旋转、缩放、组 origin / rotation、立方体 origin 枢轴、锁定跳过；
 *   - mesh.js：组 visibility 生效 / includeHidden、cubesOutline 多选线框、buildModelMeshCached 缓存与失效、240 立方体性能；
 *   - pick.js：隐藏组不拾取；javaModel：组/立方体 export:false 不导出；bbmodel：嵌套组 + 标志往返；
 *   - mirror.js：锁定 cube 不改写；
 *   - screenSelect.js：投影屏幕包围盒、框选、枢轴角点吸附（B5-2）。
 */
//    GitHub@StarsailsClover
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { createModel, createCube, normalizeModel, FACE_NAMES } from '../src/model/doc.js';
import { emptyModelDoc, insertCube, addTexture, bindCubeTexture, patchCube } from '../src/model/edit.js';
import {
  outlinerRows, nodeFlags, findParentInfo, findGroup, listGroups, addGroup, patchGroup, patchNode,
  groupCubes, moveNode, moveNodeRelative, moveNodes, moveNodesRelative, removeNode, removeNodes, copyNodes, pasteNodes, duplicateNodes,
  groupUuidsForCubes,
} from '../src/model/hierarchy.js';
import {
  translateCubes, rotateCubes, scaleCubes, moveCubesOrigin, rotateGroup, translateGroupOrigin,
  selectionPivotWorld, selectionGroupUuids, topSelection, translateSelection, rotateSelection, rotateSelectionAroundAxis, rotateGroupAroundAxis, scaleSelection, scaleSelectionAxes, moveSelectionPivot,
} from '../src/model/transformEdit.js';
import { buildModelMesh, buildModelMeshCached, meshBuildStats, cubesOutline, modelBounds } from '../src/model/mesh.js';
import { modelMatrices as modelMatricesForTest, mat4RotateZYX, parentMatrixOf, groupMatrix } from '../src/model/transform.js';
import { mat4 } from '../src/item/render.js';
import { rayCubes } from '../src/model/pick.js';
import { toJavaBlockModel } from '../src/model/javaModel.js';
import { toBBModel, parseBBModel } from '../src/model/bbmodel.js';
import { mirrorModelCube } from '../src/model/mirror.js';
import {
  projectWorld, cubeScreenRect, marqueeSelectCubes, snapPointNear, snapCornerCandidates,
  pointInPolygon, rectPolygonOverlap, lassoSelectCubes, combineSelection,
} from '../src/model/screenSelect.js';
import {
  RING_BASIS, SCALE_PLANES, ringPointsWorld, projectRing, intersectRayPlane, ringAngleFromRay, ringAngleFromRayBasis,
  cameraRingBasis, ringPointsBasis, wrapAngle, centerScaleFactor, scaleFactorsForPlane,
} from '../src/model/gizmoMath.js';

let n = 0;
const ok = (cond, msg) => { assert.ok(cond, msg); n++; };
const eq = (a, b, msg) => { assert.deepEqual(a, b, msg); n++; };

/* 基础文档：3 个根立方体 A/B/C + 贴图 */
function baseDoc() {
  let d = emptyModelDoc({ name: 'b5_tree' });
  const t = addTexture(d, { name: 't.png', source: 'data:image/png;base64,AA==', width: 16, height: 16 });
  d = t.doc;
  const mk = (name, from, to) => {
    const r = insertCube(d, { name, from, to, faces: Object.fromEntries(FACE_NAMES.map((f) => [f, { uv: [0, 0, 16, 16] }])) });
    d = bindCubeTexture(r.doc, r.uuid, t.uuid);
    return r.uuid;
  };
  const A = mk('A', [0, 0, 0], [4, 4, 4]);
  const B = mk('B', [6, 0, 0], [10, 4, 4]);
  const C = mk('C', [12, 0, 0], [16, 4, 4]);
  return { doc: d, A, B, C, tex: t.uuid };
}

/* ── 1. 组新建 / 移动 / 防成环 / 相对排序 ── */
{
  const { doc, A, B, C } = baseDoc();
  eq(outlinerRows(doc).map((r) => r.name), ['A', 'B', 'C'], '初始三根立方体');
  eq(outlinerRows(doc).map((r) => r.depth), [0, 0, 0], '根节点 depth=0');
  let r = addGroup(doc, { origin: [8, 0, 8] });
  ok(r.uuid && r.changed, 'addGroup 返回新组 uuid');
  eq(listGroups(r.doc)[0].name, 'group', '默认组名 group');
  const g1 = r.uuid;
  const g2r = addGroup(r.doc);
  eq(listGroups(g2r.doc)[1].name, 'group2', '第二个默认组名 group2');
  const g2 = g2r.uuid;
  const innerRes = addGroup(g2r.doc, { name: 'inner' }, { parentUuid: g1 });
  const d1 = innerRes.doc;
  const inner = listGroups(d1).find((g) => g.name === 'inner');
  ok(!!inner, '可在组内新建子组');
  eq(findParentInfo(d1, inner.uuid), { kind: 'group', parentUuid: g1, index: 0 }, '子组 parentUuid 指向外层组');
  /* 不能把组拖进自己/后代 */
  eq(moveNode(d1, g1, inner.uuid), d1, '拒绝把组移入自己的后代');
  eq(moveNode(d1, g1, g1), d1, '拒绝把组移入自身');
  /* 移动立方体进组 */
  let d = moveNode(d1, A, g1);
  eq(findParentInfo(d, A), { kind: 'cube', parentUuid: g1, index: 1 }, 'A 移入 g1（追加在子组 inner 后）');
  eq(outlinerRows(d).find((x) => x.uuid === A).depth, 1, 'A depth=1');
  /* 把 B 插到 A 后面（自动进入 g1）→ children [inner?, ...] */
  d = moveNodeRelative(d, B, A, 'after');
  const g1Children = findGroup(d, g1).children;
  const kidsUuids = g1Children.map((c) => (typeof c === 'string' ? c : c.uuid));
  eq(kidsUuids.slice(-2), [A, B], 'moveNodeRelative after A 把 B 放进同组 A 后');
  d = moveNodeRelative(d, C, B, 'before');
  eq(findParentInfo(d, C), { kind: 'cube', parentUuid: g1, index: kidsUuids.length - 1 }, 'moveNodeRelative before B → C 在 B 前');
  /* 拖回根（inner 保持；移动 A 回根末尾） */
  d = moveNode(d, A, null, null);
  eq(findParentInfo(d, A), { kind: 'cube', parentUuid: null, index: 2 }, 'A 拖回根列表末尾');
  /* 通过 parentUuid 指定 index 插回 */
  d = moveNode(d, A, g1, 0);
  eq(findParentInfo(d, A), { kind: 'cube', parentUuid: g1, index: 0 }, '指定 index=0 插入组头');
  /* 拖动到目标前/后（跨父级） */
  d = moveNodeRelative(d, A, C, 'after');
  eq(findParentInfo(d, A).parentUuid, g1, '同组相对排序仍在 g1');
  ok(findParentInfo(d, A).index === findParentInfo(d, C).index + 1, 'A 紧跟 C');
  /* 折叠 isOpen 往返 */
  d = patchGroup(d, g1, { isOpen: false, name: '调色组', origin: [8, 1, 8], rotation: [0, 30, 0] });
  eq(findGroup(d, g1).name, '调色组', 'patchGroup 改名');
  eq(findGroup(d, g1).isOpen, false, 'patchGroup 折叠状态');
  eq(findGroup(d, g1).rotation, [0, 30, 0], 'patchGroup 旋转');
  eq(outlinerRows(d).find((x) => x.uuid === g1).isOpen, false, 'outlinerRows 读 isOpen');
}

/* ── 2. 有效标志继承 / 编组保持顺序 / 删除组连带子树 ── */
{
  const { doc, A, B, C } = baseDoc();
  const d0 = doc;
  const gr = groupCubes(doc, [C, A]); // 选择顺序 C,A；树顺序应为 A,C
  ok(gr.uuid, 'groupCubes 创建组');
  const g = gr.uuid;
  eq(findGroup(gr.doc, g).children, [A, C], '编组 children 按大纲顺序 [A,C]');
  eq(gr.doc.outliner[0]?.uuid, g, '编组插在第一个被选节点原位置（index 0）');
  eq(outlinerRows(gr.doc).filter((x) => x.depth === 0).map((x) => x.name), ['group', 'B'], '根层变 [group,B]');
  eq(outlinerRows(gr.doc).filter((x) => x.depth === 1).map((x) => x.name), ['A', 'C'], '组内顺序 [A,C]');
  /* 跨父级编组 */
  let d = moveNode(gr.doc, B, g); // g: A,C,B
  const g2 = groupCubes(d, [B, A]); // B in g, A in g -> same parent actually
  eq(findGroup(g2.doc, g2.uuid).children, [A, B], '同组内再编组按树序 [A,B]');
  const rootGroup = addGroup(d).uuid;
  const d3 = moveNode(d, C, null);
  const g3 = groupCubes(d3, [A, C]);
  ok(g3.uuid && outlinerRows(g3.doc).find((x) => x.uuid === g3.uuid).parentUuid === null, '不同父编组落根');
  eq(findGroup(g3.doc, g3.uuid).children, [A, C], '不同父组 children [A,C]');
  ok(findGroup(g3.doc, g).children.every((x) => x !== A), '原组里被编走的 A 已移除');
  /* 标志继承 */
  let f = patchGroup(gr.doc, g, { visibility: false, locked: true, export: false });
  let rows = outlinerRows(f);
  for (const u of [A, C]) {
    const row = rows.find((x) => x.uuid === u);
    ok(row.hidden && row.locked && row.noExport, '组 hidden/locked/noExport 继承到子立方体');
    eq(nodeFlags(f, u), { hidden: true, locked: true, noExport: true }, 'nodeFlags 继承');
  }
  ok(!rows.find((x) => x.uuid === B).hidden, '组外 B 不受影响');
  /* 子立方体自身 visibility/export false 的叠加 */
  f = patchNode(doc, A, { visibility: false, export: false });
  eq(outlinerRows(f).find((x) => x.uuid === A).hidden, true, '立方体自身 visibility=false 生效');
  eq(outlinerRows(f).find((x) => x.uuid === A).noExport, true, '立方体自身 export=false 生效');
  /* 删除组连带 subtree elements（含嵌套组） */
  let nested = addGroup(gr.doc, { name: 'inner' }, { parentUuid: g });
  let inside = moveNode(nested.doc, C, nested.uuid);
  let del = removeNode(inside, g);
  ok(!del.elements.some((e) => [A, C].includes(e.uuid)), '删除组连带删掉子树 descendants 立方体');
  ok(del.elements.some((e) => e.uuid === B), '删除组不影响组外立方体');
  ok(!listGroups(del).some((x) => x.uuid === g || x.uuid === nested.uuid), '删除组连带删掉子组');
  /* removeNodes 混合 */
  eq(removeNodes(doc, [A, B]).elements.map((e) => e.uuid), [C], 'removeNodes 批量删除立方体');
}

/* ── 3. 剪贴板 / 复制粘贴 / 重名 / 嵌套组 ── */
{
  const { doc, A, B, C } = baseDoc();
  const gr = groupCubes(doc, [A, B]);
  const g = gr.uuid;
  const nested = addGroup(gr.doc, { name: 'inner' }, { parentUuid: g });
  let d = moveNode(nested.doc, C, nested.uuid); // g[ A, B, inner[C] ]
  d = patchGroup(d, g, { visibility: false, locked: true, origin: [8, 2, 8], rotation: [10, 20, 30], export: false });
  d = patchGroup(d, nested.uuid, { origin: [2, 3, 4] });
  const clip = copyNodes(d, [g]); // 组整棵带走
  eq(clip.kind, 'mccs:clipboard@1', '剪贴板 kind');
  eq(clip.nodes.length, 1, '选中组只拷贝一个顶层组节点');
  eq(clip.cubes.length, 3, '剪贴板自包含 3 个立方体');
  const beforeOutliner = JSON.stringify(d.outliner);
  const pasted = pasteNodes(d, clip);
  ok(pasted.changed && pasted.uuids.length === 1 && pasted.groupUuids.length === 2 && pasted.cubeUuids.length === 3, '粘贴产出 1 顶层组 / 2 组 / 3 立方体');
  const ng = findGroup(pasted.doc, pasted.uuids[0]);
  eq(ng.name, 'group_copy', '粘贴组名 group_copy');
  eq(ng.children.length, 3, '粘贴组含 3 子节点');
  ok(ng.uuid !== g && ng.children[0] !== A && ng.children[1] !== B, '粘贴重映射节点 uuid');
  eq(ng.origin, [8, 2, 8], '粘贴保留组 origin');
  eq(ng.rotation, [10, 20, 30], '粘贴保留组 rotation');
  ok(ng.visibility === false && ng.locked === true && ng.export === false, '粘贴保留组 flags');
  const ninner = ng.children[2];
  ok(ninner && typeof ninner === 'object' && ninner.name === 'inner_copy', '嵌套组名 inner_copy');
  ok(ninner.children[0] !== C && pasted.doc.elements.some((e) => e.uuid === ninner.children[0]), '嵌套组子引用重映射到新 cube');
  eq(pasted.doc.elements.length, 6, '元素 3+3');
  eq(JSON.stringify(d.outliner), beforeOutliner, 'copyNodes/pasteNodes 不修改原 doc');
  const pasted2 = pasteNodes(pasted.doc, clip);
  eq(findGroup(pasted2.doc, pasted2.uuids[0]).name, 'group_copy2', '二次粘贴组名 group_copy2');
  ok(findGroup(pasted2.doc, pasted2.uuids[0]).children[0] !== ng.children[0], '两次粘贴产生独立 uuid');
  /* 粘贴到组内 / 指定 after */
  const into = pasteNodes(d, copyNodes(d, [A, B]), { parentUuid: g });
  eq(findParentInfo(into.doc, into.cubeUuids[0]).parentUuid, g, 'pasteNodes parentUuid 插到选中组内');
  eq(into.cubeUuids.length, 2, '粘贴两个立方体');
  /* 只复制立方体，不重复复制被选中组里的单 cube */
  const clipMix = copyNodes(d, [g, A]);
  eq(clipMix.nodes.length, 1, '组 + 组内 A 只复制组，不重复');
  /* duplicateNodes 放在最后选中后 */
  const dup = duplicateNodes(doc, [A, B]);
  ok(dup.changed && dup.cubeUuids.length === 2, 'duplicateNodes 复制两个');
  eq(outlinerRows(dup.doc).map((x) => x.name), ['A', 'B', 'A_copy', 'B_copy', 'C'], 'duplicateNodes 插在最后选中 B 后');
  const dupGroup = duplicateNodes(gr.doc, [g]);
  eq(listGroups(dupGroup.doc).length, 2, 'duplicateNodes 组 → 新根组');
  eq(outlinerRows(dupGroup.doc).filter((x) => x.depth === 0).length, 3, '根层 [组, 组副本, B]');
  eq(listGroups(dupGroup.doc)[1].name, 'group_copy', '复制组名 group_copy');
}

/* ── 4. 几何标志：隐藏 / 锁定 / 不导出 ── */
{
  const { doc, A, B } = baseDoc();
  const gr = groupCubes(doc, [A]);
  const g = gr.uuid;
  let d = moveNode(gr.doc, B, g);
  const fullQuads = buildModelMesh(d).quads;
  eq(fullQuads, 18, '3 立方体 18 面');
  const hidden = patchGroup(d, g, { visibility: false });
  eq(buildModelMesh(hidden).quads, 6, '组 visibility=false → 仅剩组外 C 的 6 面');
  eq(buildModelMesh(hidden, { includeHidden: true }).quads, 18, 'includeHidden 仍全部生成');
  eq(rayCubes(hidden, { o: [2, 2, 100], d: [0, 0, -1] }), null, '隐藏组内立方体不被拾取');
  ok(rayCubes(d, { o: [2, 2, 100], d: [0, 0, -1] })?.uuid === A, '可见时射线命中 A');
  /* cube visibility=false 同样不拾取 */
  eq(rayCubes(patchNode(d, A, { visibility: false }), { o: [2, 2, 100], d: [0, 0, -1] }), null, '隐藏立方体不被拾取');
  /* Java 导出遵循 export 继承 */
  const fullJava = toJavaBlockModel(d);
  eq(fullJava.elements.length, 3, '正常导出 3 个 element');
  const noExpGroup = toJavaBlockModel(patchGroup(d, g, { export: false }));
  eq(noExpGroup.elements.length, 1, '组 export=false → 省略子树的 A/B，只剩 C');
  const noExpCube = toJavaBlockModel(patchNode(d, A, { export: false }));
  ok(noExpCube.elements.length === 2 && noExpCube.elements.some((e) => e.name === 'B') && noExpCube.elements.some((e) => e.name === 'C'), '立方体 export=false 只省略自己');
  /* 锁定：transformEdit 跳过 & 混合选择只动未锁 */
  const locked = patchGroup(d, g, { locked: true });
  eq(translateCubes(locked, [A, B], [2, 0, 0]), locked, '组锁定 → 子立方体平移被跳过（返回原 doc）');
  eq(rotateCubes(locked, [A], 'y', 30), locked, '组锁定 → 子立方体旋转被跳过');
  const mixed = translateCubes(locked, [A, B], [2, 0, 0]);
  eq(mixed, locked, '全锁选择无变化');
  /* 锁定组本身不可改 */
  eq(translateGroupOrigin(locked, g, [2, 0, 0]), locked, '锁定组 origin 不可移');
  eq(moveCubesOrigin(locked, [A], [1, 1, 1]), locked, '锁定子立方体 origin 不可移');
  /* B5-3：批量移动保持顺序 */
  {
    const { doc, A, B, C } = baseDoc();
    const g = addGroup(doc, { name: 'bulk' });
    const moved = moveNodes(g.doc, [A, B], g.uuid, null);
    const grp = listGroups(moved).find((x) => x.uuid === g.uuid);
    eq(grp.children, [A, B], 'moveNodes 移入组保持 [A,B] 顺序');
    const relBefore = moveNodesRelative(moved, [A, B], C, 'before');
    eq(outlinerRows(relBefore).filter((r) => r.depth === 0).slice(0, 3).map((r) => r.name), ['A', 'B', 'C'], 'moveNodesRelative before 保持 [A,B] 在 C 前');
    const relAfter = moveNodesRelative(moved, [A, B], C, 'after');
    const rootNames = outlinerRows(relAfter).filter((r) => r.depth === 0).map((r) => r.name);
    ok(rootNames.indexOf('C') + 1 === rootNames.indexOf('A') && rootNames.indexOf('A') + 1 === rootNames.indexOf('B'), `moveNodesRelative after 保持 C→A→B 顺序（${rootNames.join(',')}）`);
    const backRoot = moveNodes(moved, [A, B], null, null);
    const roots2 = outlinerRows(backRoot).filter((r) => r.depth === 0).map((r) => r.name);
    ok(roots2.includes('A') && roots2.includes('B') && !listGroups(backRoot).find((x) => x.uuid === g.uuid).children.includes(A), 'moveNodes 移回根级');
  }
  /* mirror locked cube */
  const lockCube = patchNode(d, A, { locked: true });
  const mr = mirrorModelCube(lockCube, A, { center: 8, mirrorUV: true });
  ok(mr.changed === false && mr.doc === lockCube, 'mirrorModelCube 跳过锁定 cube');
  const mrGroup = mirrorModelCube(locked, A, { center: 8, mirrorUV: true });
  ok(mrGroup.changed === false && mrGroup.doc === locked, 'mirrorModelCube 跳过锁定组内 cube');
}

/* ── 5. 多选 / 组变换（含父组旋转坐标换算） ── */
{
  const { doc, A, B, C } = baseDoc();
  const gr = groupCubes(doc, [A]);
  const g = gr.uuid;
  let d = gr.doc;
  /* 父组绕 Y 转 90°：把 {rotY:90} 放到 g 上 */
  d = patchGroup(d, g, { origin: [2, 0, 2], rotation: [0, 90, 0] });
  const afterT = translateCubes(d, [A], [4, 0, 0]);
  const onlyA = removeNodes(d, [B, C]);
  const onlyAAfter = removeNodes(afterT, [B, C]);
  const bBefore = modelBounds(onlyA, { includeHidden: true });
  const bAfter = modelBounds(onlyAAfter, { includeHidden: true });
  ok(Math.abs((bAfter.max[0] - bAfter.min[0]) - (bBefore.max[0] - bBefore.min[0])) < 1e-4
    && Math.abs((bAfter.max[2] - bAfter.min[2]) - (bBefore.max[2] - bBefore.min[2])) < 1e-4, '平移不改变尺寸');
  ok(Math.abs((bAfter.min[0] - bBefore.min[0]) - 4) < 1e-4 && Math.abs(bAfter.min[2] - bBefore.min[2]) < 1e-4,
    'translateCubes 的 worldDelta +4x 在父组旋转 90° 下仍是世界 +4x');
  const a0 = d.elements.find((e) => e.uuid === A), a1 = afterT.elements.find((e) => e.uuid === A);
  ok(Math.abs(a1.from[0] - a0.from[0]) < 1e-4 && Math.abs((a1.from[2] - a0.from[2]) - 4) < 1e-4,
    '局部坐标按父组逆矩阵换算：世界 +x → 本地 +z');
  /* pivot 世界坐标：组 origin [2,0,2] 绕 Y90 固定；立方体 origin 跟随父组 */
  const pwCube = selectionPivotWorld(d, { cubeUuids: [A] });
  const pwCubeBack = selectionPivotWorld(afterT, { cubeUuids: [A] });
  const dx = pwCubeBack[0] - pwCube[0], dz = pwCubeBack[2] - pwCube[2];
  ok(Math.abs(dx - 4) < 1e-4 && Math.abs(dz) < 1e-4, `move pivot 世界坐标跟随 +4 x（${dx.toFixed(3)},${dz.toFixed(3)}）`);
  /* 立方体 origin 移动（枢轴） */
  const d5 = moveCubesOrigin(d, [A], [4, 0, 0]);
  const oc0 = d.elements.find((e) => e.uuid === A).origin;
  const oc1 = d5.elements.find((e) => e.uuid === A).origin;
  ok(Math.abs(oc1[0] - oc0[0]) < 1e-4 && Math.abs((oc1[2] - oc0[2]) - 4) < 1e-4, 'moveCubesOrigin 世界 +4x → 旋转父组内本地 origin +4z');
  /* 旋转：立方体绕自身轴 */
  const rr = rotateCubes(d, [A, B], 'y', 45);
  eq(rr.elements.find((e) => e.uuid === A).rotation[1], 45, '多选旋转 A y=45');
  eq(rr.elements.find((e) => e.uuid === B).rotation[1], 45, '多选旋转 B y=45');
  eq(rr.elements.find((e) => e.uuid === B).from, d.elements.find((e) => e.uuid === B).from, '旋转不改变 from');
  /* 缩放：以中心为锚沿 x 轴 ×2 */
  const sc = scaleCubes(d, [B], 'x', 2);
  const b0 = d.elements.find((e) => e.uuid === B), b1 = sc.elements.find((e) => e.uuid === B);
  eq(b1.from[0], 4, 'B from.x 6→4');
  eq(b1.to[0], 12, 'B to.x 10→12');
  eq(b1.from[1], b0.from[1], '未选轴不变');
  eq(b1.origin, b0.origin, '缩放不改 origin');
  const scMin = scaleCubes(d, [B], 'x', 0);
  const bMin = scMin.elements.find((e) => e.uuid === B);
  ok(Math.abs((bMin.to[0] - bMin.from[0]) - 4 * 0.05) < 1e-6, 'factor 下限 clamp 到 0.05');
  const scAll = scaleCubes(d, [B], null, 0.5);
  eq(scAll.elements.find((e) => e.uuid === B).from, [7, 1, 1], '全轴缩放 ×0.5 以中心缩放');
  /* 组旋转 / 组 origin */
  const grpRot = rotateGroup(d, g, 'z', 15);
  eq(findGroup(grpRot, g).rotation, [0, 90, 15], 'rotateGroup 加到 rotation.z');
  const grpMove = translateGroupOrigin(grpRot, g, [0, 2, 0]);
  eq(findGroup(grpMove, g).origin, [2, 2, 2], 'translateGroupOrigin 改 origin');
  eq(selectionPivotWorld(d, { groupUuid: g }), [2, 0, 2], '组枢轴世界坐标 = origin');
  /* 统一入口 */
  const sSel = { groupUuid: g };
  const ts = translateSelection(d, sSel, [0, 1, 0]);
  eq(findGroup(ts, g).origin, [2, 1, 2], 'translateSelection 组');
  eq(rotateSelection(d, sSel, 'x', 10), patchGroup(d, g, { rotation: [10, 90, 0] }), 'rotateSelection 组等价 rotateGroup');
  eq(scaleSelection(d, sSel, 'x', 2), d, 'scaleSelection 组不伪造缩放');
  const mp = moveSelectionPivot(d, sSel, [0, 3, 0]);
  eq(findGroup(mp, g).origin, [2, 3, 2], 'moveSelectionPivot 组');
}

/* ── 6. 网格缓存 / 多选线框 / 240 立方体性能 ── */
{
  const { doc, A, B } = baseDoc();
  const s0 = meshBuildStats().builds;
  const m1 = buildModelMeshCached(doc);
  const m2 = buildModelMeshCached(doc);
  ok(m1 === m2, '同一 doc 再次 buildModelMeshCached 命中同一对象');
  eq(meshBuildStats().builds - s0, 1, '缓存命中不重复构建');
  const m3 = buildModelMeshCached(doc, { displaySlot: 'gui' });
  ok(m3 !== m1, '不同 options 分开缓存');
  eq(meshBuildStats().builds - s0, 2, '不同 options 构建一次');
  buildModelMeshCached(doc, { tintPalette: false });
  eq(meshBuildStats().builds - s0, 3, 'tintPalette=false 独立缓存');
  const d2 = translateCubes(doc, [A], [1, 0, 0]);
  const m4 = buildModelMeshCached(d2);
  ok(m4 !== m1, '新 doc 快照自动失效缓存');
  eq(meshBuildStats().builds - s0, 4, '新 doc 构建一次');
  buildModelMeshCached(doc, { tintPalette: [{ id: 0, hex: '#fff' }] });
  eq(meshBuildStats().builds - s0, 5, '自定义 tintPalette 不缓存（绕过）');
  /* 多选线框 */
  const out = cubesOutline(doc, [A, B]);
  eq(out.length, 2 * 24 * 3, 'cubesOutline 两个立方体 2×24 顶点');
  eq(cubesOutline(doc, []), null, '空选择线框 null');
  /* 240 立方体 */
  const elements = [], outliner = [];
  for (let i = 0; i < 240; i++) {
    const u = createCube({ name: `c${i}`, from: [i % 16, Math.floor(i / 16) * 2, 0], to: [(i % 16) + 1, Math.floor(i / 16) * 2 + 2, 1] });
    elements.push(u);
    outliner.push(u.uuid);
  }
  const big = normalizeModel({ ...doc, name: 'big', elements, outliner });
  const t0 = performance.now();
  const bm = buildModelMeshCached(big);
  const tBuild = performance.now() - t0;
  eq(bm.quads, 240 * 6, '240 立方体 1440 面');
  const ids = elements.map((e) => e.uuid);
  const t1 = performance.now();
  const bigMove = translateCubes(big, ids, [1, 0, 0]);
  const tMove = performance.now() - t1;
  const t2 = performance.now();
  const bcache = buildModelMeshCached(big);
  const tCache = performance.now() - t2;
  ok(bcache === bm && tCache < 20, `缓存读 < 20ms（实际 ${tCache.toFixed(3)}ms）`);
  ok(tBuild < 800, `240 立方体首次构网 < 800ms（实际 ${tBuild.toFixed(1)}ms）`);
  ok(tMove < 300, `240 立方体多选平移 < 300ms（实际 ${tMove.toFixed(1)}ms）`);
  ok(modelBounds(bigMove).min[0] - modelBounds(big).min[0] > 0.99, '大模型平移生效');
  console.log(`  · 240 立方体：构网 ${tBuild.toFixed(1)}ms / 缓存 ${tCache.toFixed(3)}ms / 多选移动 ${tMove.toFixed(1)}ms`);
}

/* ── 7. bbmodel 嵌套组与标志往返 ── */
{
  const { doc, A, B, C } = baseDoc();
  const gr = groupCubes(doc, [A, B]);
  const g = gr.uuid;
  const mid = addGroup(gr.doc, { name: 'branch', origin: [1, 2, 3], rotation: [4, 5, 6], mirror_uv: true, visibility: false, locked: true, export: false, isOpen: false }, { parentUuid: g });
  const d = moveNode(mid.doc, C, mid.uuid);
  const back = parseBBModel(toBBModel(d));
  eq(back.elements.length, 3, 'bbmodel 往返 3 立方体');
  const bg = listGroups(back).find((x) => x.name === 'group');
  const bmid = listGroups(back).find((x) => x.name === 'branch');
  ok(bg && bmid, 'bbmodel 往返保留嵌套组');
  eq(bg.children.map((x) => (typeof x === 'string' ? back.elements.find((e) => e.uuid === x)?.name : x.name)), ['A', 'B', 'branch'], '组内子节点顺序往返');
  eq(bmid.origin, [1, 2, 3], '子组 origin 往返');
  eq(bmid.rotation, [4, 5, 6], '子组 rotation 往返');
  ok(bmid.mirror_uv && bmid.visibility === false && bmid.locked === true && bmid.export === false && bmid.isOpen === false, '子组标志往返');
  eq(back.elements.find((e) => e.name === 'C')?.uuid, bmid.children[0], 'bbmodel 子组 C 引用保留');
}

/* ── B5-2：屏幕空间框选与枢轴角点吸附 ── */
{
  const vpId = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  const info = { vp: vpId };
  const d0 = emptyModelDoc({ name: 'b52' });
  const ins = insertCube(d0, { name: 'm', from: [-0.5, -0.5, -0.5], to: [0.5, 0.5, 0.5] });
  const id = ins.uuid;
  const d = ins.doc;
  const pr = projectWorld(info, [0.5, 0.5, 0.5], 100, 100);
  ok(Math.abs(pr.x - 75) < 1e-6 && Math.abs(pr.y - 25) < 1e-6, 'projectWorld 把 NDC (0.5,0.5) 映射到屏幕 (75,25)');
  const entries = modelMatricesForTest(d);
  const rect = cubeScreenRect(entries[0], info, 100, 100);
  ok(Math.abs(rect.minX - 25) < 1e-6 && Math.abs(rect.maxX - 75) < 1e-6 && Math.abs(rect.minY - 25) < 1e-6 && Math.abs(rect.maxY - 75) < 1e-6,
    'cubeScreenRect 投影 8 角点得到 [25,75] 屏幕包围盒');
  eq(marqueeSelectCubes(d, info, 100, 100, { x0: 0, y0: 0, x1: 30, y1: 30 }), [id], '框选相交即选中（只压到包围盒一角也命中）');
  eq(marqueeSelectCubes(d, info, 100, 100, { x0: 80, y0: 80, x1: 95, y1: 95 }), [], '框选在立方体屏幕包围盒外不命中');
  eq(marqueeSelectCubes(d, info, 100, 100, { x0: 0, y0: 0, x1: 100, y1: 100 }), [id], '全屏框选命中');
  const hidden = patchNode(d, id, { visibility: false });
  eq(marqueeSelectCubes(hidden, info, 100, 100, { x0: 0, y0: 0, x1: 100, y1: 100 }), [], '隐藏立方体不参与框选');
  eq(snapCornerCandidates(d, info, 100, 100).length, 8, '可见立方体给出 8 个吸附角点');
  const snap = snapPointNear(d, info, 100, 100, [0.42, 0.42, 0.42], 12);
  ok(snap && snap.point.every((v, i) => Math.abs(v - [0.5, 0.5, 0.5][i]) < 1e-6), '枢轴指针靠近角点时吸附到最近的立方体角点');
  ok(snapPointNear(d, info, 100, 100, [0, 0, 0], 12) === null, '离角点超过阈值不吸附');
  ok(snapPointNear(hidden, info, 100, 100, [0.5, 0.5, 0.5], 12) === null, '隐藏立方体不参与枢轴吸附');
  /* 组平移+旋转后角点跟着矩阵走 */
  const gr = groupCubes(d, [id]);
  const rot = patchGroup(gr.doc, gr.uuid, { origin: [0, 0, 0], rotation: [0, 45, 0] });
  const translated = translateSelection(rot, { groupUuid: gr.uuid }, [1, 0, 0]);
  const cs = snapCornerCandidates(translated, info, 100, 100);
  ok(cs.length === 8 && cs.some((c) => Math.abs(c.point[0] - 1) < 1e-4), '组旋转 + 平移后吸附候选角点按最终世界矩阵变化');
}

/* ── B5-4：旋转半圆弧 / 平面缩放 / 中心手柄数学 ── */
{
  const vpId = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  const info = { vp: vpId };
  const rw = ringPointsWorld([0, 0, 0], 'z', 2, { segments: 64 });
  eq(rw.length, 65, '整圆环 64 段给 65 点（首尾闭合）');
  ok(rw.every((p) => Math.abs(Math.hypot(p[0], p[1], p[2]) - 2) < 1e-6 && Math.abs(p[2]) < 1e-6), 'Z 整圆环半径 2 且全部在 XY 平面');
  ok(Math.hypot(rw[0][0] - 2, rw[0][1]) < 1e-6 && Math.hypot(rw[64][0] - 2, rw[64][1]) < 1e-6, '整圆首尾点重合');
  const eye = [5, 3, 4];
  const arcY = ringPointsWorld([0, 0, 0], 'y', 1.5, { eye, segments: 16 });
  eq(arcY.length, 17, '朝向相机的半圆弧 16 段给 17 点');
  ok(arcY.every((p) => Math.abs(Math.hypot(p[0], p[1], p[2]) - 1.5) < 1e-6 && Math.abs(p[1]) < 1e-6), 'Y 半圆弧半径 1.5 且在 XZ 平面');
  const midY = arcY[8], eyeXZ = [eye[0], 0, eye[2]];
  const cosMid = (midY[0] * eyeXZ[0] + midY[2] * eyeXZ[2]) / (1.5 * Math.hypot(eyeXZ[0], eyeXZ[2]));
  ok(cosMid > 0.999, '半圆弧中点朝向相机在环平面上的投影（Blockbench arc=0.5）');
  const pr = projectRing([0, 0, 0], 'z', 0.5, info, 100, 100, { segments: 64 });
  ok(pr.front && pr.points.length === 65, 'projectRing 返回正面投影点');
  const xs = pr.points.map((q) => q[0]);
  ok(Math.abs(Math.min(...xs) - 25) < 0.3 && Math.abs(Math.max(...xs) - 75) < 0.3, '单位 VP 下半径 0.5 的环投影到屏幕 [25,75]');
  const hit = intersectRayPlane({ o: [0, 0, 5], d: [0, 0, -1] }, [0, 0, 0], [0, 0, 1]);
  ok(hit && Math.hypot(hit[0], hit[1], hit[2]) < 1e-6, '射线与平面求交命中 [0,0,0]');
  ok(intersectRayPlane({ o: [0, 0, 5], d: [1, 0, 0] }, [0, 0, 0], [0, 0, 1]) === null, '射线平行平面返回 null');
  const a0 = ringAngleFromRay({ o: [2, 0, 5], d: [0, 0, -1] }, [0, 0, 0], 'z');
  const a90 = ringAngleFromRay({ o: [0, 2, 5], d: [0, 0, -1] }, [0, 0, 0], 'z');
  ok(Math.abs(a0) < 1e-6 && Math.abs(a90 - Math.PI / 2) < 1e-6, 'ringAngleFromRay 按右手基给出 0 / 90°');
  ok(Math.abs(wrapAngle((10 - 350) * Math.PI / 180) - 20 * Math.PI / 180) < 1e-6, 'wrapAngle 跨 0° 归一到 +20°');
  eq(Object.keys(RING_BASIS), ['x', 'y', 'z'], '三轴环右手基齐全');
  const axisDot = (axis) => {
    const [e1, e2] = RING_BASIS[axis], a = axis === 'x' ? [1, 0, 0] : axis === 'y' ? [0, 1, 0] : [0, 0, 1];
    return (e1[1] * e2[2] - e1[2] * e2[1]) * a[0] + (e1[2] * e2[0] - e1[0] * e2[2]) * a[1] + (e1[0] * e2[1] - e1[1] * e2[0]) * a[2];
  };
  ok(['x', 'y', 'z'].every((a) => Math.abs(axisDot(a) - 1) < 1e-6), 'RING_BASIS 满足 e1×e2=axis（右手正角度）');
  eq(Object.keys(SCALE_PLANES).sort(), ['xy', 'xz', 'yz'], '三组缩放平面手柄齐全');
  ok(Math.abs(centerScaleFactor(24, 0) - 1.2) < 1e-6 && Math.abs(centerScaleFactor(0, -24) - 1.2) < 1e-6, '中心等比：右/上拖 24px → ×1.2');
  eq(centerScaleFactor(-1000, 0), 0.05, '中心等比下限 0.05');
  const pf = scaleFactorsForPlane([3, 4, 99], ['x', 'y'], 10);
  ok(Math.abs(pf.x - 1.15) < 1e-6 && Math.abs(pf.y - 1.2) < 1e-6 && pf.z === undefined, '平面缩放只换算该平面两轴');

  /* 多轴缩放纯逻辑：只缩指定两轴、跳过锁定、组不缩放 */
  const { doc, A, B } = baseDoc();
  const sc = scaleSelectionAxes(doc, { cubeUuids: [A] }, { x: 2, y: 1.5 });
  const scA = sc.elements.find((e) => e.uuid === A);
  ok(Math.abs((scA.to[0] - scA.from[0]) - 8) < 1e-6 && Math.abs((scA.to[1] - scA.from[1]) - 6) < 1e-6, 'scaleSelectionAxes 同时缩放 X/Y 两轴尺寸');
  ok(Math.abs((scA.to[2] - scA.from[2]) - 4) < 1e-6, 'scaleSelectionAxes 不改未指定 Z 轴');
  eq(scaleSelectionAxes(sc, { cubeUuids: [A] }, { x: 1, y: 1, z: 1 }), sc, '全 1 因子返回原 doc');
  const locked = patchNode(sc, B, { locked: true });
  eq(scaleSelectionAxes(locked, { cubeUuids: [B] }, { x: 2, y: 2 }), locked, '锁定立方体多轴缩放被跳过');
  const gr = groupCubes(doc, [A]);
  eq(scaleSelectionAxes(gr.doc, { groupUuid: gr.uuid }, { x: 2, y: 2 }), gr.doc, '组选中多轴缩放返回原 doc（组无 scale）');
}

/* ── B5-5：自由套索 / 框选增删 ── */
{
  const sq = [[0, 0], [10, 0], [10, 10], [0, 10]];
  ok(pointInPolygon([5, 5], sq), 'pointInPolygon：方形内点命中');
  ok(pointInPolygon([0, 0], sq) && pointInPolygon([10, 5], sq), 'pointInPolygon：边界点命中');
  ok(!pointInPolygon([11, 5], sq) && !pointInPolygon([-1, -1], sq), 'pointInPolygon：外部点不命中');
  const concave = [[0, 0], [10, 0], [10, 10], [5, 5], [0, 10]];
  ok(pointInPolygon([5, 2], concave) && !pointInPolygon([5, 8], concave), 'pointInPolygon：凹多边形内凹口不误判');
  ok(!pointInPolygon([5, 5], sq.slice(0, 2)), 'pointInPolygon：少于 3 点返回 false');
  const rect = { minX: 20, minY: 20, maxX: 40, maxY: 40 };
  ok(rectPolygonOverlap(rect, [[25, 25], [30, 25], [30, 30], [25, 30]]), '多边形完全在矩形内相交');
  ok(rectPolygonOverlap(rect, [[20, 20], [60, 20], [60, 60], [20, 60]]), '矩形完全在多边形内相交');
  ok(rectPolygonOverlap(rect, [[35, 35], [50, 35], [50, 50], [35, 50]]), '边界/顶点重叠相交');
  ok(!rectPolygonOverlap(rect, [[50, 50], [60, 50], [60, 60], [50, 60]]), '完全分离的多边形不相交');

  const vpId = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  const info = { vp: vpId };
  const d0 = emptyModelDoc({ name: 'b55' });
  const ins = insertCube(d0, { name: 'm', from: [-0.5, -0.5, -0.5], to: [0.5, 0.5, 0.5] });
  const id = ins.uuid, d = ins.doc;
  /* 该立方体投影为屏幕 [25,75]×[25,75]（identity VP，w=100） */
  const inside = [[40, 40], [60, 40], [60, 60], [40, 60]];
  eq(lassoSelectCubes(d, info, 100, 100, inside), [id], '套索多边形落在立方体屏幕 AABB 内命中');
  eq(lassoSelectCubes(d, info, 100, 100, [[0, 0], [10, 0], [10, 10], [0, 10]]), [], '套索在立方体外部不命中');
  eq(lassoSelectCubes(d, info, 100, 100, [[20, 20], [30, 20], [30, 30], [20, 30]]), [id], '套索擦到立方体包围盒角部即命中');
  eq(lassoSelectCubes(d, info, 100, 100, [[40, 40], [60, 40]]), [], '套索少于 3 点返回空');
  eq(lassoSelectCubes(d, info, 100, 100, [[5, 5], [5, 5], [5, 5]]), [], '套索退化成一个点返回空');
  const hidden = patchNode(d, id, { visibility: false });
  eq(lassoSelectCubes(hidden, info, 100, 100, inside), [], '隐藏立方体不参与套索');
  eq(combineSelection(['a', 'b'], ['b', 'c'], 'replace'), ['b', 'c'], 'combineSelection replace 直接替换');
  eq(combineSelection(['a', 'b'], ['b', 'c'], 'add'), ['a', 'b', 'c'], 'combineSelection add 保留顺序并去重追加');
  eq(combineSelection(['a', 'b'], ['b', 'c'], 'subtract'), ['a'], 'combineSelection subtract 移除命中');
  eq(combineSelection(['a', 'b'], [], 'subtract'), ['a', 'b'], 'combineSelection subtract 无命中保持原选择');
  eq(combineSelection([], ['b', 'a'], 'replace'), ['b', 'a'], 'combineSelection replace 保留命中顺序');
}

/* ── B5-7：多组选择变换 ── */
{
  const { doc, A, B } = baseDoc();
  const r1 = groupCubes(doc, [A]);
  const g1 = r1.uuid;
  const r2 = groupCubes(r1.doc, [B]);
  const g2 = r2.uuid;
  const d = r2.doc;
  const sel = { groupUuids: [g1, g2] };
  eq(selectionGroupUuids(sel), [g1, g2], 'selectionGroupUuids 返回多组数组');
  eq(selectionGroupUuids({ groupUuid: g1 }), [g1], 'selectionGroupUuids 兼容单 groupUuid');
  eq(selectionGroupUuids({ cubeUuids: [A] }), [], 'selectionGroupUuids 纯立方体选择返回空');
  eq(selectionPivotWorld(d, sel), selectionPivotWorld(d, { groupUuid: g1 }), '多组枢轴取首个有效组 origin');
  eq(selectionPivotWorld(d, { groupUuids: ['nope', g2] }), selectionPivotWorld(d, { groupUuid: g2 }), '多组枢轴跳过失效 uuid 取下一个有效组');

  const g1o = findGroup(d, g1).origin.slice(), g2o = findGroup(d, g2).origin.slice();
  const moved = translateSelection(d, sel, [2, 0, 0]);
  ok(Math.abs(findGroup(moved, g1).origin[0] - g1o[0] - 2) < 1e-6 && Math.abs(findGroup(moved, g2).origin[0] - g2o[0] - 2) < 1e-6, 'translateSelection 同时对多个组 origin 平移');
  ok(findGroup(moved, g1).origin[1] === g1o[1] && findGroup(moved, g2).origin[1] === g2o[1], '多组平移只改目标轴');

  const g1r = findGroup(d, g1).rotation.slice(), g2r = findGroup(d, g2).rotation.slice();
  const rot = rotateSelection(d, sel, 'y', 30);
  ok(Math.abs(findGroup(rot, g1).rotation[1] - g1r[1] - 30) < 1e-6 && Math.abs(findGroup(rot, g2).rotation[1] - g2r[1] - 30) < 1e-6, 'rotateSelection 同时对多个组旋转同一轴');
  eq(scaleSelection(d, sel, 'x', 2), d, '多组选择缩放返回原 doc（组无 scale）');
  eq(scaleSelectionAxes(d, sel, [2, 2, 2]), d, '多组选择多轴缩放返回原 doc');
  const piv = moveSelectionPivot(d, sel, [0, 1.5, 0]);
  ok(Math.abs(findGroup(piv, g1).origin[1] - g1o[1] - 1.5) < 1e-6 && Math.abs(findGroup(piv, g2).origin[1] - g2o[1] - 1.5) < 1e-6, 'moveSelectionPivot 同时对多个组 origin 移动');

  const locked = patchGroup(d, g2, { locked: true });
  const movedLocked = translateSelection(locked, sel, [3, 0, 0]);
  ok(Math.abs(findGroup(movedLocked, g1).origin[0] - g1o[0] - 3) < 1e-6, '多组平移时未锁定组正常移动');
  ok(findGroup(movedLocked, g2).origin[0] === g2o[0], '多组平移跳过锁定组');
  const rotLocked = rotateSelection(locked, sel, 'x', 15);
  ok(findGroup(rotLocked, g1).rotation[0] === g1r[0] + 15 && findGroup(rotLocked, g2).rotation[0] === g2r[0], '多组旋转跳过锁定组');
}

/* ── B5-8：旋转外圈 E / 任意世界轴旋转 ── */
{
  const cb = cameraRingBasis([0, 0, 10], [0, 0, 0]);
  ok(cb.right.every((v, i) => Math.abs(v - [1, 0, 0][i]) < 1e-6) && cb.up.every((v, i) => Math.abs(v - [0, 1, 0][i]) < 1e-6), 'cameraRingBasis：正视相机 right=+X / up=+Y');
  ok(cb.normal.every((v, i) => Math.abs(v - [0, 0, 1][i]) < 1e-6), 'cameraRingBasis：normal 指向相机（eye-target）');
  const cb2 = cameraRingBasis([3, 4, 5], [0, 0, 0]);
  const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  ok(Math.abs(dot3(cb2.right, cb2.up)) < 1e-6 && Math.abs(dot3(cb2.right, cb2.normal)) < 1e-6 && Math.abs(dot3(cb2.up, cb2.normal)) < 1e-6, 'cameraRingBasis：right/up/normal 两两正交');
  ok(Math.abs(Math.hypot(...cb2.right) - 1) < 1e-6 && Math.abs(Math.hypot(...cb2.up) - 1) < 1e-6 && Math.abs(Math.hypot(...cb2.normal) - 1) < 1e-6, 'cameraRingBasis：三轴单位化');
  ok(dot3(cb2.normal, [3, 4, 5]) > 0.999 && dot3(cb2.right, [3, 4, 5]) < 1e-6, 'cameraRingBasis：斜视角 normal 对齐 eye-target、right 在视平面');
  const rp = ringPointsBasis([0, 0, 0], [[1, 0, 0], [0, 1, 0]], 2, { segments: 32 });
  eq(rp.length, 33, 'ringPointsBasis 32 段整圆给 33 点');
  ok(rp.every((p) => Math.abs(Math.hypot(p[0], p[1], p[2]) - 2) < 1e-6 && Math.abs(p[2]) < 1e-6), 'ringPointsBasis 半径 2 且在 XY 平面');
  ok(Math.hypot(rp[0][0] - 2, rp[0][1]) < 1e-6 && Math.hypot(rp[32][0] - 2, rp[32][1]) < 1e-6, 'ringPointsBasis 整圆首尾闭合');
  const ea0 = ringAngleFromRayBasis({ o: [2, 0, 5], d: [0, 0, -1] }, [0, 0, 0], [[1, 0, 0], [0, 1, 0]], [0, 0, 1]);
  const ea90 = ringAngleFromRayBasis({ o: [0, 2, 5], d: [0, 0, -1] }, [0, 0, 0], [[1, 0, 0], [0, 1, 0]], [0, 0, 1]);
  ok(Math.abs(ea0) < 1e-6 && Math.abs(ea90 - Math.PI / 2) < 1e-6, 'ringAngleFromRayBasis 通用基给出 0 / 90°');

  const { doc, A, B } = baseDoc();
  const r90 = rotateSelectionAroundAxis(doc, { cubeUuids: [A] }, [0, 0, 1], 90);
  const ra = r90.elements.find((e) => e.uuid === A).rotation;
  ok(Math.abs(ra[0]) < 1e-5 && Math.abs(ra[1]) < 1e-5 && Math.abs(ra[2] - 90) < 1e-5, '绕 Z 任意轴旋转 90° → 欧拉 [0,0,90]');
  const pre = patchCube(doc, A, { rotation: [30, 20, 10] });
  const preBefore = pre.elements.find((e) => e.uuid === A).rotation.slice();
  const rotE = rotateSelectionAroundAxis(pre, { cubeUuids: [A] }, [0, 0, 1], 15);
  const newRot = rotE.elements.find((e) => e.uuid === A).rotation;
  const mExpected = mat4.mul(mat4RotateZYX([0, 0, 15]), mat4RotateZYX(preBefore));
  const mActual = mat4RotateZYX(newRot);
  ok(mExpected.every((v, i) => Math.abs(v - mActual[i]) < 1e-4), '世界轴旋转后欧拉矩阵 = Rdelta·Rold（[30,20,10] + Z15 精确合成）');
  eq(rotateSelectionAroundAxis(doc, { cubeUuids: [B] }, [0, 0, 1], 0), doc, '0° 任意轴旋转返回原 doc');

  const g = groupCubes(doc, [A]);
  const gr = rotateGroupAroundAxis(g.doc, g.uuid, [1, 0, 0], 30);
  const grRot = listGroups(gr).find((x) => x.uuid === g.uuid).rotation;
  ok(Math.abs(grRot[0] - 30) < 1e-5 && Math.abs(grRot[1]) < 1e-5 && Math.abs(grRot[2]) < 1e-5, 'rotateGroupAroundAxis 绕 X 旋转 30° 写入组 rotation');
  const lockedG = patchGroup(g.doc, g.uuid, { locked: true });
  eq(rotateGroupAroundAxis(lockedG, g.uuid, [1, 0, 0], 30), lockedG, '锁定组任意轴旋转被跳过');
  const lockedC = patchNode(doc, A, { locked: true });
  eq(rotateSelectionAroundAxis(lockedC, { cubeUuids: [A] }, [0, 0, 1], 30), lockedC, '锁定立方体任意轴旋转被跳过');

  /* 父组旋转 90° 时，子组绕世界 X 旋转应等价于世界空间左乘 Rx90 */
  const p1 = patchGroup(g.doc, g.uuid, { rotation: [0, 90, 0] });
  const childRes = addGroup(p1, { name: 'child', origin: [0, 0, 0], rotation: [0, 0, 0] }, { parentUuid: g.uuid });
  const child = childRes.uuid;
  const cd = childRes.doc;
  const beforeW = mat4.mul(parentMatrixOf(cd, child), groupMatrix(findGroup(cd, child)));
  const cd2 = rotateGroupAroundAxis(cd, child, [1, 0, 0], 90);
  const afterW = mat4.mul(parentMatrixOf(cd2, child), groupMatrix(findGroup(cd2, child)));
  const expectedW = mat4.mul(mat4RotateZYX([90, 0, 0]), beforeW);
  ok(expectedW.every((v, i) => Math.abs(v - afterW[i]) < 1e-4), '父组已旋转时子组绕世界 X 自由旋转：父链×新矩阵 = Rx90×旧世界矩阵');
}

/* ── B5-9：框选/套索按组（命中立方体 → 顶层组） ── */
{
  const { doc, A, B, C } = baseDoc();
  const r1 = groupCubes(doc, [A]); const g1 = r1.uuid;
  const innerRes = addGroup(r1.doc, { name: 'inner' }, { parentUuid: g1 }); const inner = innerRes.uuid;
  const d2 = moveNode(innerRes.doc, B, inner);
  const r2 = groupCubes(d2, [C]); const g2 = r2.uuid;
  const d = r2.doc;
  eq(groupUuidsForCubes(doc, [A]), [], '未编组立方体在按组模式下不产生组命中');
  eq(groupUuidsForCubes(d, [A]), [g1], '直属 g1 的立方体映射到 g1');
  eq(groupUuidsForCubes(d, [B]), [g1], '嵌套 inner 内立方体默认映射到顶层组 g1');
  eq(groupUuidsForCubes(d, [B], { topLevel: false }), [inner], 'topLevel:false 时映射到最近直属组 inner');
  eq(groupUuidsForCubes(d, [C]), [g2], '第二个顶层组 g2 的立方体映射到 g2');
  eq(groupUuidsForCubes(d, [C, B, A]), [g1, g2], '多个命中立方体按 outliner 组顺序去重输出');
  eq(groupUuidsForCubes(d, [A, C]), [g1, g2], '跨组命中两个组均保留');
  eq(groupUuidsForCubes(d, ['no-such-uuid']), [], '未知立方体 uuid 忽略');
  eq(groupUuidsForCubes(d, []), [], '空命中列表返回空');
}

/* ── B5-10：组 + 立方体混合选择 ── */
{
  const { doc, A, B, C } = baseDoc();
  const r1 = groupCubes(doc, [A]); const g1 = r1.uuid; const d = r1.doc;
  const selMixed = { groupUuids: [g1], cubeUuids: [A, B] };
  const top = topSelection(d, selMixed);
  eq(top.groups, [g1], 'topSelection：混合选择保留组');
  eq(top.cubes, [B], 'topSelection：剔除已选组内的立方体 A（防双重变换）');

  const g1o = findGroup(d, g1).origin.slice(); const Ao = findGroup(d, g1).children.includes(A) ? d.elements.find((e) => e.uuid === A).from.slice() : [];
  const Bo = d.elements.find((e) => e.uuid === B).from.slice();
  const Co = d.elements.find((e) => e.uuid === C).from.slice();
  const tr = translateSelection(d, selMixed, [2, 0, 0]);
  ok(Math.abs(findGroup(tr, g1).origin[0] - g1o[0] - 2) < 1e-6, '混合平移：组 origin 移动');
  const trB = tr.elements.find((e) => e.uuid === B).from;
  ok(Math.abs(trB[0] - Bo[0] - 2) < 1e-6, '混合平移：组外立方体 B 移动');
  const trA = tr.elements.find((e) => e.uuid === A).from;
  ok(trA.every((v, i) => Math.abs(v - Ao[i]) < 1e-6), '混合平移：组内立方体 A 本地坐标不变（随组移动，不双重平移）');
  const trC = tr.elements.find((e) => e.uuid === C).from;
  ok(trC.every((v, i) => Math.abs(v - Co[i]) < 1e-6), '混合平移：未选 C 不动');

  const g1r = findGroup(d, g1).rotation.slice(); const Brot = d.elements.find((e) => e.uuid === B).rotation.slice();
  const rr = rotateSelection(d, selMixed, 'y', 30);
  ok(Math.abs(findGroup(rr, g1).rotation[1] - g1r[1] - 30) < 1e-6, '混合旋转：组 rotation.y +30');
  const rrB = rr.elements.find((e) => e.uuid === B).rotation;
  ok(Math.abs(rrB[1] - Brot[1] - 30) < 1e-6, '混合旋转：组外立方体 B rotation.y +30');
  ok(rr.elements.find((e) => e.uuid === A).rotation.every((v, i) => Math.abs(v - d.elements.find((e) => e.uuid === A).rotation[i]) < 1e-6), '混合旋转：组内 A 本地旋转不变（不双重旋转）');

  const Bspan = d.elements.find((e) => e.uuid === B).to[0] - d.elements.find((e) => e.uuid === B).from[0];
  const AselFrom = d.elements.find((e) => e.uuid === A).from.slice();
  const sc = scaleSelection(d, selMixed, 'x', 2);
  const scB = sc.elements.find((e) => e.uuid === B);
  ok(Math.abs((scB.to[0] - scB.from[0]) - Bspan * 2) < 1e-6, '混合缩放：只缩放组外立方体 B（X ×2）');
  ok(sc.elements.find((e) => e.uuid === A).from.every((v, i) => Math.abs(v - AselFrom[i]) < 1e-6), '混合缩放：选中组不计入（组无 scale，也不缩放组内 A）');
  const scAx = scaleSelectionAxes(d, selMixed, { x: 1.5, z: 1.5 });
  const scAxB = scAx.elements.find((e) => e.uuid === B);
  ok(Math.abs((scAxB.to[0] - scAxB.from[0]) - Bspan * 1.5) < 1e-6, '混合多轴缩放：组外 B 按因子缩放');

  const piv = moveSelectionPivot(d, selMixed, [0, 0, 1]);
  ok(Math.abs(findGroup(piv, g1).origin[2] - g1o[2] - 1) < 1e-6 && Math.abs(piv.elements.find((e) => e.uuid === B).origin[2] - d.elements.find((e) => e.uuid === B).origin[2] - 1) < 1e-6, '混合枢轴移动：组 origin 与组外 B origin 同时移动');
  const free = rotateSelectionAroundAxis(d, selMixed, [0, 0, 1], 45);
  const freeB = free.elements.find((e) => e.uuid === B).rotation;
  ok(Math.abs(freeB[2] - 45) < 1e-5 && Math.abs(findGroup(free, g1).rotation[2] - 45) < 1e-5, '混合世界轴旋转：组与组外 B 同时绕 Z 45°');

  /* 嵌套组同时选中时只变换顶层组 */
  const childRes = addGroup(d, { name: 'inner' }, { parentUuid: g1 });
  const inner = childRes.uuid;
  const d2 = moveNode(childRes.doc, B, inner);
  eq(topSelection(d2, { groupUuids: [inner, g1], cubeUuids: [C] }).groups, [g1], 'topSelection：父子组同选剔除子组，仅保留顶层 g1');
  eq(topSelection(d2, { groupUuids: [inner, g1], cubeUuids: [B, C] }).cubes, [C], 'topSelection：父组内 B 剔除，仅留组外 C');
}

console.log(`model-b5-test: ${n} assertions OK`);
