# blocks.json 几何去重方案

## 量化结论

`npm run size:report` 与手工拆解（2026-12-11，1300 方块）：

| 段 | 体积 | 说明 |
| --- | --- | --- |
| `shapes` | 2322 KB | 楼梯/门/栅栏/活板门的多形状变体 |
| `faces` | 1009 KB | 默认面表 |
| `parts` | 401 KB | 栅栏、墙的连接件 |

朴素重编码（短键 + 贴图池 + 坐标整数化）只省 **17–18%**，因为坐标已经是 1/16 的
整数倍，数字长度压不下去。真正的问题是**同一份几何被复制了很多遍**。

## 问题结构

一份橡木楼梯的 `half=bottom,shape=straight` 和圆石楼梯的同名形状，**角点完全相同**，
只有每面的 `tex` 不同。现在两者各存一份完整的 `corners`。

估算：约 100 种楼梯材质 × 8 形状 × 5 面 ≈ 4000 份面表，其中几何重复率接近
「材质数」分之一。

## 方案：几何模板 + 贴图引用

烘焙端：

1. 对每个面表计算几何签名 `sig = dir + 角点`（不含 tex、不含 uv，uv 由模板自带）；
2. 全局 `geoms: [[dir, ...12 坐标, ...4 uv], ...]`，同签名只存一份；
3. 每个形状存成 `{ g: geomId, t: [texId per face] }`，tex 走已有的字符串池；
4. `faces` 与 `parts` 同样处理。

读端（`src/assets/blocks.js`）：

- 加 `expandFaces(entry, geoms, texPool)`，把 `{g,t}` 还原成现在的
  `{dir, corners, uv, tex, cull}`；
- **兼容**：读到数组就直接用，读到对象才展开，旧文件仍能跑；
- `variant.js` 的 `pickShape()` 不变，因为它只看 key，拿到的是已展开的面表。

## 预期收益

- `shapes` 2322 KB → 约 600–800 KB；
- 整个 `blocks.json` 3.9 MB → **1.5–1.8 MB**；
- 首屏传输 5.3 MB → 约 3 MB，解析耗时同步下降。

## 迁移顺序

1. 烘焙端输出 `v: 2`，同时保留 `blocks.legacy.json` 一份用于对照（不进 dist）；
2. 读端加展开层，先只接 `blocks.js`，跑 `struct:test` / `assets:test` / `items:test`；
3. 三者全绿后再删对照文件，并用 `net:probe` 复核首屏。

## 风险

- `shapes` 的 key 语义（`pickShape` 的最长命中规则）不能动；
- 展开发生在每次取用时，注意别每帧重建数组——在 `makePalette` 阶段展开一次即可。
