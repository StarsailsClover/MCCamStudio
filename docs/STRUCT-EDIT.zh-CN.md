# 结构工作区（B1）· StructDoc 与视口编辑

> ModelStudio 分阶段路线的 P0 落点（见 `docs/MODELSTUDIO.zh-CN.md`）：把「结构 NBT 预览台」升级成
> 可编辑、可写回、可导出的结构工作区。全部纯函数层在 node 下可测，UI 走浏览器回归。

## 1. 数据流

```
.nbt (gzip / 裸 NBT)
  └─ parseTAG (world/nbt.js，带类型节点)
       └─ parseStructureDoc → StructDoc { format:'mccs:struct@1', version:1, size, palette, blocks, blockEntities, entities, dataVersion }
            ├─ buildStructMesh (struct/mesh.js) → StructRenderer 预览
            ├─ 编辑操作（setBlock / setBox / fillBox / eraseBox / replaceBlock / rotateY / mirror / resize / pruneAir）
            └─ serializeStructure（DataVersion 默认 5141）→ gzipStructure → .nbt
```

- **空气**：`blocks:Uint16Array` 0 = 空气，`i+1 = palette[i]`；原文件调色板里的 air 条目原样留在 `palette`（保证往返 palette 一致），格子折成 0。
- **方块实体**：`blocks[].nbt` 存进 `blockEntities:Map<cellIndex, typedCompound>`，cellIndex = `(y*sz+z)*sx+x`；写回时按同一格挂回。改格（换成别的方块 / 清空）会删掉该格的方块实体；写同值不动。
- **实体**：`entities[i]` 是原样的 typed compound（`{ nbt, pos, blockPos }`）；`nbt` 内部字段不动（与原版 `StructureTemplate.transform` 一致：只变换 wrapper 的 `pos`/`blockPos`）。
- **写回顺序**：`blocks` 按 y,z,x 写所有非空气格（空气格不写，加载端缺省即空气——所以像 `plains_house` 这种原文件显式列了空气格的结构，重写后条目数变少但语义相同）；palette 按原顺序输出，属性键按字母序。
- **DataVersion**：解析保留源文件值，`serializeStructure` 默认写 **5141**（26.4）。

## 2. NBT 写入器（`src/world/nbt.js`）

- 读取两套：`parseNBT`（旧纯 JS 形状，chunk/区域文件继续用）与 `parseTAG`（`{t,v}` 节点，LIST 带 `e`、LONG 用 `BigInt`、BYTE_ARRAY/INT_ARRAY/LONG_ARRAY 用对应 TypedArray）。
- 写入：`writeNBT(value, name='')` 根必须是 compound；typed 节点原样写，纯 JS 值自动推断（整数→INT、小数→DOUBLE、bool→BYTE、Uint8Array→BYTE_ARRAY、Int32Array→INT_ARRAY、BigInt64Array→LONG_ARRAY、数组→LIST(首元素类型/空 END)、对象→COMPOUND）。
- `tag.*` 构造助手：`byte/short/int/long/float/double/string/byteArray/intArray/longArray/list/compound`；`long` 接受 bigint / 十进制字符串 / number。
- 大端写字节，u16 长度字符串，UTF-8。

## 3. 编辑口径（`src/struct/structDoc.js`）

| 操作 | 语义 |
|---|---|
| `internBlock(doc, name, props)` | 按 `(name, normProps)` 去重并返回 grid 值；`normProps` 键排序、值转字符串、空对象归 null |
| `setBlock / setBox / fillBox / eraseBox` | `setBox` 两角含端点、自动排序、裁剪到边界；`fillBox` 只填空格；`eraseBox = setBox(...,0)`；返回改动格数 |
| `replaceBlock(from, to)` | 全局替换；`from` 可为 grid 值 / 方块名 / `{name,props}` |
| `rotateY(doc, steps)` | 顺时针 90°（俯视）：`(x,y,z)→(sz-1-z, y, x)`，新 size `[sz,sy,sx]`；180° `(sx-1-x,y,sz-1-z)`；270° `(z,y,sx-1-x)`；返回新文档 |
| `mirror(doc, 'x'\|'z')` | 翻 x 轴（east↔west，原版 FRONT_BACK）/翻 z 轴（north↔south，LEFT_RIGHT）；尺寸不变 |
| `resize(doc, [x,y,z])` | 以 (0,0,0) 为锚点保留重叠区，超出的方块 / 方块实体丢弃；每轴 1..64（`MAX_SIZE`） |
| `pruneAir(doc)` | 去掉空气条目与未被引用的调色板条目并重映射 grid |

**属性随旋转 / 镜像**（`rotateProps` / `mirrorProps`，就地改 palette 条目的 props，grid 值不变）：

- `facing`：水平四向按 `north→east→south→west`（= 原版 `Direction.getClockWise()`）轮换；`up/down` 不变。
- `axis`：旋转奇步 `x↔z`；镜像不变。
- `rotation` / `sign_rotation` / 旗帜 `rotation`（0..15，0=south、4=west、8=north、12=east）：旋转 `+4·steps & 15`；镜像 x `(16-r)&15`、镜像 z `(8-r)&15`。
- `north/east/south/west` 布尔键（栅栏、墙、藤蔓、红石线等）：旋转改键名，镜像 x 交换 east/west，镜像 z 交换 north/south。
- 铁轨 `shape`：`north_south↔east_west`、`ascending_*` 跟着方向转、拐角按 `south_east` 命名规则归一。
- 楼梯 `shape`（`inner_left/right`、`outer_left/right`）与门 `hinge`：left/right 是相对 `facing` 的手性 → **旋转不变**，镜像左右互换。
- 实体的 `pos`（DOUBLE/FLOAT 列表）按连续坐标映射（如 90°：`(sz-z, y, x)`），`blockPos`（INT 列表）按格子映射（`sz-1-z, y, x`）；只改 wrapper 列表的值，元素类型不变。

## 4. 拾取（`src/struct/pick.js`）

- `rayFromView(vp, ndcX, ndcY)`：对渲染同一份 `StructRenderer.view()` 返回的 VP 求逆，反投影近/远平面得到射线。
- `pickVoxel(doc, origin, dir)`：AABB 入口 + 网格 DDA；返回 `{ x,y,z, normal, adjacent, distance }`，射线从网格外进入时 `normal` 取入口面的外法线。`adjacent = 命中格 + normal` 是「在面上放方块」的落点（可能越界，由 UI 提示）。

## 5. 工作区交互（`src/ui/Struct.jsx`）

- **左键**：在指向的方块面上放当前笔刷方块（落点越界时状态栏提示先调尺寸）；**右键**：删除指向的方块；**Alt+点击 / 中键**：吸管（连 props 一起取，如 `oak_stairs [facing=east]`）。
- **Shift + 拖拽**：从按下格到当前格框选长方体（松手确定，橙色线框）；面板出现「填充（覆盖）/ 擦除 / 取消」，`Delete` 擦除选区、`Esc` 取消。Shift 点空白处清空选区。
- **拖拽**：旋转机位；**滚轮**：缩放；点一下不拖才算放置 / 删除（4px 阈值）。
- **工具条（左上）**：复位机位 / 撤销 / 重做 / 顺时针旋转 90°（`R`）/ 镜像 X / 镜像 Z / 导出 `.nbt` / 面板开关；`Ctrl+Z` 撤销、`Ctrl+Shift+Z` 或 `Ctrl+Y` 重做。
- **右面板**：笔刷方块 chip、1303 个方块（`blocks.min.json`，不含空气）的名字搜索列表（默认渲染前 140 项）、`size` 三轴 `NumberField` + 应用、选区信息与操作。
- **撤销 / 重做**：`cloneStructure` 快照栈（上限 80），任何编辑前入栈，新编辑清空 redo；加载样本 / 换样本重置历史。
- 历史与机位：编辑不动机位；旋转 / 镜像 / 改尺寸后自动把 target 对准新中心并重算 dist；样本人气机位仍按 id 缓存。
- `window.__struct` 保留旧方法（`ready/load/grow/frame/setCam/sheet/thumbs/stats/cur`），新增 `doc()`、`marks()`、`project(p)`、`edit.{undo,redo,rotate,mirror,resize,setBlock,erase,selectBox,clearSelection,fillSelection,eraseSelection,setPicked,picked,exportBytes}`，供 `struct-edit-ui-check.mjs` 与截图脚本用。
- 版式基线不动：`.struct-rail` 仍 168px、6 个 `.struct-item`、分组文案与 `sheet(192)` 不变（`ui:assert` 保持绿）。

## 6. 回归

- `scripts/struct-edit-test.mjs`（`npm run struct:edit-test`，已进 `test:node` 的 `struct-edit`）：
  6 个原版样本 typed NBT 往返逐类型一致；6 样本 `parseStructureDoc → serializeStructure → parseStructureDoc` 后
  size / palette / blocks / blockEntities / entities 一致且二次序列化字节稳定；箱子方块实体（byte/short/float/long/intArray/Items 列表）往返；
  set/fill/erase/replace/intern；rotateY 90° 坐标 / 属性 / 实体映射与四步还原；rotateProps / mirrorProps 明细；
  mirror 两次还原；resize / pruneAir / clone；gzip 往返 + `parseStructure` 兼容；`rayFromView` 与 `pickVoxel`。
- `scripts/struct-edit-ui-check.mjs`（`npm run struct:edit-ui`，先 `npm run build`）：真鼠标左键放置、右键删除、Alt 吸管、
  Shift 拖拽框选 + 填充、工具条旋转 / 镜像 / 撤销、尺寸调整、导出 gzip 字节；截图 `out/struct-edit.png`。

## 7. 已知边界（留给后续批次）

- 调色板暂无逐方块 3D 图标（B1 用名字列表），B5 与 ItemStudio 图标烘焙一起收口；方块只有名字级搜索，没有中文别名。
- 放置只在既有尺寸内生效；自动扩尺寸未做（先改尺寸再放）。
- 网格重建是整份重建（结构样本 ≤ 48³ 没问题）；按 16³ 区块增量刷新留给大结构 / B5 性能收口。
- 导出件为 gzip 结构 NBT（结构方块 / `StructureTemplate` 口径）；「能在 MCSE 结构方块里加载」属于游戏内验收，不在本仓库自动化范围内。
- 历史快照存整份文档（含 typed 方块实体引用共享，节点本身不就地改），对样本规模足够；超大结构可改增量 diff。
