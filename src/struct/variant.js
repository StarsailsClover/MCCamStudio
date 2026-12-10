/* 方块状态 → 几何变体：把「一份烘焙模型 + 属性旋转」变成每个状态的朝向
 *
 * 原版 blockstates 里 stair 的 facing=east/straight 就是无旋转的基准模型，
 * y 每加 90° 是俯视顺时针一格（east → south → west → north）。
 * 所以 facing 的旋转量：east 0 / south 1 / west 2 / north 3（每格 90° 顺时针）。
 *
 * 只做「刚体旋转能表达」的属性：facing、原木的 axis。
 * 楼梯的 inner/outer 拐角不是旋转能得到的，仍按 straight 画（S1 待办）。
 */
//    GitHub@StarsailsClover

const V = {
  up: [0, 1, 0], down: [0, -1, 0],
  north: [0, 0, -1], south: [0, 0, 1],
  west: [-1, 0, 0], east: [1, 0, 0],
};
export const DIRV = V;

const NAME = (v) => {
  const k = `${v[0]},${v[1]},${v[2]}`;
  for (const [n, d] of Object.entries(V)) if (`${d[0]},${d[1]},${d[2]}` === k) return n;
  return null;
};

/* 俯视顺时针 k 格：+x(east) → +z(south) */
function yawVec([x, y, z], k) {
  let X = x, Z = z;
  for (let i = 0; i < k; i++) { const nx = -Z, nz = X; X = nx; Z = nz; }
  return [X, y, Z];
}
const yawPoint = (p, k) => {
  const [x, y, z] = yawVec([p[0] - 8, p[1], p[2] - 8], k);
  return [x + 8, y, z + 8];
};

/* 绕 Z（axis='z'）或 X（axis='x'）转 sign*90°；sign 取 ±1 */
function tiltVec([x, y, z], axis, sign) {
  if (axis === 'z') return [-y * sign, x * sign, z];
  return [x, -z * sign, y * sign];
}
const tiltPoint = (p, axis, sign) => {
  const [x, y, z] = tiltVec([p[0] - 8, p[1] - 8, p[2] - 8], axis, sign);
  return [x + 8, y + 8, z + 8];
};

const SPIN_FACING = /stairs$|_door$|_fence_gate$|ladder|wall_torch|_torch$|_button$|lever$|_sign$|_banner$/;
const SPIN_AXIS = /_log$|_wood$|_stem$|_hyphae$/;

/* 形状键匹配：NBT 里还会带 waterlogged 之类的额外属性，
 * 所以不用等值比较，而是找「键值对全命中、且命中最多」的那一份。 */
function pickShape(shapes, props) {
  let best = null, bestN = -1;
  for (const key of Object.keys(shapes)) {
    const pairs = key ? key.split(',') : [];
    let ok = true;
    for (const p of pairs) {
      const eq = p.indexOf('=');
      if (String(props[p.slice(0, eq)]) !== p.slice(eq + 1)) { ok = false; break; }
    }
    if (ok && pairs.length > bestN) { best = key; bestN = pairs.length; }
  }
  return best;
}

/* 从方块属性算旋转 */
export function spinOf(name, props) {
  if (!props) return { k: 0 };
  if (SPIN_FACING.test(name) && props.facing) {
    const k = { east: 0, south: 1, west: 2, north: 3 }[props.facing];
    return { k: k || 0 };
  }
  if (SPIN_AXIS.test(name) && props.axis) {
    if (props.axis === 'x') return { k: 0, axis: 'z', sign: -1 };
    if (props.axis === 'z') return { k: 0, axis: 'x', sign: 1 };
  }
  return { k: 0 };
}

const cache = new Map();

/* 返回某个材质在给定旋转下的面表（缓存，同一状态只算一次） */
/* 连接类方块（栅栏/墙）：条件写在 blockstate 属性里，按 props 选件 */
function partsOf(mat, props) {
  const out = [];
  for (const p of mat.parts) {
    let hit = true;
    for (const [k, v] of Object.entries(p.when)) {
      if (String(props[k]) !== v) { hit = false; break; }
    }
    if (hit) out.push(...p.faces);
  }
  return out;
}

function mat0shapes(palette, mi, props) {
  const m = palette.mats[mi];
  if (!m.shapes || !props) return '';
  const k = pickShape(m.shapes, props);
  return k && m.shapes[k] ? k : '';
}

export function variantOf(palette, mi, spin, props) {
  const { k = 0, axis, sign = 1 } = spin || {};
  const shape = mat0shapes(palette, mi, props);
  const key = `${mi}|${k}|${axis || ''}|${shape}|${props ? [props.north, props.south, props.east, props.west, props.up].join(',') : ''}`;
  const hit = cache.get(key);
  if (hit) return hit;

  const mat = palette.mats[mi];
  let base = (shape && mat.shapes[shape]) || mat.faces;
  if (mat.parts && props) base = base.concat(partsOf(mat, props));
  const faces = base.map((f) => {
    const corners = f.corners.map((c) => (axis ? tiltPoint(c, axis, sign) : yawPoint(c, k)));
    let dir = f.dir;
    if (axis) dir = NAME(tiltVec(V[dir], axis, sign)) || dir;
    else if (k) dir = NAME(yawVec(V[dir], k)) || dir;
    return { ...f, corners, dir };
  });

  const out = { ...mat, faces };
  cache.set(key, out);
  return out;
}
