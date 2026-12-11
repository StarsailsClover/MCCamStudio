/* TexelGrid → 交错顶点：六面剔除 + 逐面明暗 + 可选体素 AO
 * 顶点 7 float：pos3 color3 shade（体素自带颜色，不需要 UV/贴图）
 */
//    GitHub@StarsailsClover
import { FACE } from './grid.js';

/* 单位立方体六个面的四角（是正经的环，不会自交） */
const CORNERS = [
  /* east  */[[1, 0, 0], [1, 0, 1], [1, 1, 1], [1, 1, 0]],
  /* west  */[[0, 0, 1], [0, 0, 0], [0, 1, 0], [0, 1, 1]],
  /* up    */[[0, 1, 0], [0, 1, 1], [1, 1, 1], [1, 1, 0]],
  /* down  */[[0, 0, 1], [0, 0, 0], [1, 0, 0], [1, 0, 1]],
  /* south */[[0, 0, 1], [0, 1, 1], [1, 1, 1], [1, 0, 1]],
  /* north */[[1, 0, 0], [1, 1, 0], [0, 1, 0], [0, 0, 0]],
];
/* 每个面的两个切线轴（与上面角点表一致） */
const TAN = [[1, 2], [1, 2], [0, 2], [0, 2], [0, 1], [0, 1]];

export function buildMesh(grid, { ao = false } = {}) {
  const out = [];
  let quads = 0;

  for (let z = 0; z < grid.d; z++) {
    for (let y = 0; y < grid.h; y++) {
      for (let x = 0; x < grid.w; x++) {
        if (!grid.solid(x, y, z)) continue;
        for (let f = 0; f < 6; f++) {
          const n = FACE[f].n;
          if (grid.solid(x + n[0], y + n[1], z + n[2])) continue;

          const c = grid.faceColor(x, y, z, f);
          const q = CORNERS[f];
          const sh = [1, 1, 1, 1];
          if (ao) {
            const [ui, vi] = TAN[f];
            for (let k = 0; k < 4; k++) {
              const su = q[k][ui] ? 1 : -1;
              const sv = q[k][vi] ? 1 : -1;
              const at = (du, dv) => {
                const p = [x + n[0], y + n[1], z + n[2]];
                p[ui] += du; p[vi] += dv;
                return grid.solid(p[0], p[1], p[2]) ? 1 : 0;
              };
              const s1 = at(su, 0), s2 = at(0, sv), cc = at(su, sv);
              const v = (s1 && s2) ? 0 : 3 - (s1 + s2 + cc);
              sh[k] = 0.55 + 0.45 * (v / 3);
            }
          }

          for (const k of [0, 1, 2, 0, 2, 3]) {
            out.push(
              x + q[k][0], y + q[k][1], z + q[k][2],
              c[0] / 255, c[1] / 255, c[2] / 255,
              FACE[f].shade * sh[k],
            );
          }
          quads++;
        }
      }
    }
  }
  return { data: new Float32Array(out), quads };
}
