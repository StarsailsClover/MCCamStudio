/* 云：26.4 的云不是贴在 y=192 的一张平面，而是一格格 12×4×12 的方块。
 *
 * 出处（client.jar 反编译）：
 *   CloudRenderer.prepare       —— 滚动、取整、算格子与格内偏移
 *   CloudRenderer.buildMesh     —— 只画相机附近圆内的格子，按环展开
 *   CloudRenderer.buildExtrudedCell / buildFlatCell / encodeFace —— 哪些面要画
 *   clouds.vsh                  —— 面朝向明暗（下 0.7 / 上 1.0 / 南北 0.8 / 东西 0.9）与雾衰减
 *
 * 常量全部照抄，没有一个是我挑的：
 *   CELL_SIZE_IN_BLOCKS = 12、顶面比底面高 4 格、TICKS_PER_CELL = 400、
 *   每 tick 走 0.03 格（0.6 格/秒）、z 方向固定 +3.96、贴图周期 = 宽 × 12 格。
 */
//    GitHub@StarsailsClover

export const CELL = 12;          // CELL_SIZE_IN_BLOCKS
export const SLAB = 4;           // 云块厚度：relativeTopY = relativeBottomY + 4
export const TICKS_PER_CELL = 400;
export const BLOCKS_PER_TICK = 0.03;   // prepare 里写的是 0.030000001F
export const Z_OFFSET = 3.96;    // prepare 里写死的 3.96F

/* clouds.vsh 的 faceColors，索引就是 Direction 的 3D data value */
export const FACE_SHADE = [0.7, 1.0, 0.8, 0.8, 0.9, 0.9]; // DOWN UP NORTH SOUTH WEST EAST

/* clouds.vsh 注释里那张顶点表，原样抄下来 */
const FACE_CORNERS = [
  [[1, 0, 0], [1, 0, 1], [0, 0, 1], [0, 0, 0]], // DOWN
  [[0, 1, 0], [0, 1, 1], [1, 1, 1], [1, 1, 0]], // UP
  [[0, 0, 0], [0, 1, 0], [1, 1, 0], [1, 0, 0]], // NORTH (-z)
  [[1, 0, 1], [1, 1, 1], [0, 1, 1], [0, 0, 1]], // SOUTH (+z)
  [[0, 0, 1], [0, 1, 1], [0, 1, 0], [0, 0, 0]], // WEST (-x)
  [[1, 0, 0], [1, 1, 0], [1, 1, 1], [1, 0, 1]], // EAST (+x)
];

const DOWN = 0, UP = 1, NORTH = 2, SOUTH = 3, WEST = 4, EAST = 5;

const mod = (a, n) => ((a % n) + n) % n;

/* bake-clouds.mjs 的产物：{w,h,minAlpha,filled,bits(base64,1bit/格)} */
export function decodeCloudCells(json) {
  const { w, h } = json;
  const raw = Uint8Array.from(atob(json.bits), (c) => c.charCodeAt(0));
  const cells = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) cells[i] = (raw[i >> 3] >> (i & 7)) & 1;
  return { w, h, cells, filled: json.filled ?? cells.reduce((a, b) => a + b, 0) };
}

export async function loadCloudCells(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url} ${res.status}`);
  return decodeCloudCells(await res.json());
}

/* CloudRenderer.prepare 的滚动那一段，逐行对照：
 *   cloudOffset = gameTime % (width*400) + partialTicks
 *   cloudX = camX + cloudOffset*0.03 ; cloudZ = camZ + 3.96
 *   再按 贴图宽×12、贴图高×12 取模，落到格子 + 格内偏移
 */
export function cloudScroll({ gameTime = 0, partial = 0, width, height, camX = 0, camZ = 0 }) {
  const offset = (gameTime % (width * TICKS_PER_CELL)) + partial;
  let x = camX + offset * BLOCKS_PER_TICK;
  let z = camZ + Z_OFFSET;
  const widthBlocks = width * CELL, heightBlocks = height * CELL;
  x -= Math.floor(x / widthBlocks) * widthBlocks;
  z -= Math.floor(z / heightBlocks) * heightBlocks;
  const cellX = Math.floor(x / CELL), cellZ = Math.floor(z / CELL);
  return { cellX, cellZ, xInCell: x - cellX * CELL, zInCell: z - cellZ * CELL, offset };
}

/* 网格原点（世界坐标）：格子基准减去格内偏移。顶点里烘的是相对格子的坐标 */
export function cloudOrigin(scroll, bottomY) {
  return [scroll.cellX * CELL - scroll.xInCell, bottomY, scroll.cellZ * CELL - scroll.zInCell];
}

/* 相机在云层上方 / 下方 / 中间（prepare 里的 RelativeCameraPos） */
export function cameraCloudPos(bottomY, camY) {
  const relBottom = bottomY - camY;
  const relTop = relBottom + SLAB;
  if (relTop < 0) return 'above';
  if (relBottom > 0) return 'below';
  return 'inside';
}

/* buildExtrudedCell 的六个条件：相机在云下方只看顶面、在云上方只看底面，
 * 侧面只在「邻格为空且朝着相机所在那半边」时画，最后 |x|<=1 && |z|<=1 的九格里里外外六面全画
 * （相机钻进云里时能看见内壁）。
 */
function cellFaces(cells, w, h, cx, cz, relX, relZ, camPos) {
  const idx = mod(cx + relX, w) + mod(cz + relZ, h) * w;
  if (!cells[idx]) return null;
  const emptyN = !cells[mod(cx + relX, w) + mod(cz + relZ - 1, h) * w];
  const emptyS = !cells[mod(cx + relX, w) + mod(cz + relZ + 1, h) * w];
  const emptyW = !cells[mod(cx + relX - 1, w) + mod(cz + relZ, h) * w];
  const emptyE = !cells[mod(cx + relX + 1, w) + mod(cz + relZ, h) * w];

  const faces = [];
  if (camPos !== 'below') faces.push(UP);
  if (camPos !== 'above') faces.push(DOWN);
  if (emptyN && relZ > 0) faces.push(NORTH);
  if (emptyS && relZ < 0) faces.push(SOUTH);
  if (emptyW && relX > 0) faces.push(WEST);
  if (emptyE && relX < 0) faces.push(EAST);
  /* 相机那一圈（|x|<=1 && |z|<=1）无条件补六面内壁，跟相机高度无关 */
  if (Math.abs(relX) <= 1 && Math.abs(relZ) <= 1) {
    for (const d of [DOWN, UP, NORTH, SOUTH, WEST, EAST]) faces.push(d);
  }
  return faces;
}

/* 顶点：4 个 float —— xyz（相对原点）+ 面朝向明暗。颜色与雾都在 shader 里乘 */
export function buildCloudMesh({ clouds, cellX, cellZ, radiusChunks, bottomY, camY, fancy = true }) {
  const { w, h, cells } = clouds;
  const radiusCells = Math.ceil((radiusChunks * 16) / CELL);
  const pos = cameraCloudPos(bottomY, camY);
  const quads = [];

  const push = (relX, relZ, dir, shade) => {
    const corners = FACE_CORNERS[dir];
    const x0 = relX * CELL, z0 = relZ * CELL;
    /* 两个三角形；背面剔除是关的，内壁不用反绕 */
    const order = [0, 1, 2, 0, 2, 3];
    for (const k of order) {
      const c = corners[k];
      quads.push(x0 + c[0] * CELL, c[1] * SLAB, z0 + c[2] * CELL, shade);
    }
  };

  for (let ring = 0; ring <= 2 * radiusCells; ring++) {
    for (let relX = -ring; relX <= ring; relX++) {
      const relZ = ring - Math.abs(relX);
      if (relZ < 0 || relZ > radiusCells) continue;
      if (relX * relX + relZ * relZ > radiusCells * radiusCells) continue;
      for (const z of relZ === 0 ? [0] : [-relZ, relZ]) {
        if (!fancy) {
          /* buildFlatCell：只有底面，而且用顶面的颜色（FLAG_USE_TOP_COLOR） */
          const idx = mod(cellX + relX, w) + mod(cellZ + z, h) * w;
          if (cells[idx]) push(relX, z, DOWN, FACE_SHADE[UP]);
          continue;
        }
        const faces = cellFaces(cells, w, h, cellX, cellZ, relX, z, pos);
        if (!faces) continue;
        for (const dir of faces) {
          /* 明暗只跟朝向走。FLAG_USE_TOP_COLOR（顶面颜色）只有 buildFlatCell
           * 会置，内壁那 6 面用的是 flags=16 的 FLAG_INSIDE_FACE，不改颜色。
           * 内壁顶点序在 vsh 里是 3 - quadVertex，我们关掉了背面剔除，不必反绕。 */
          push(relX, z, dir, FACE_SHADE[dir]);
        }
      }
    }
  }

  return { verts: new Float32Array(quads), quads: quads.length / 24, radiusCells };
}
