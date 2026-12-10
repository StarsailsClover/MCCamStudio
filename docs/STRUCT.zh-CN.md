# 结构工作区（Struct）

原版结构 NBT 的预览台：读的是真文件，用的是世界那套 `blocks.min.json` / `atlas.png`，所以方块颜色
和游戏里一致，不存在「预览一套、进世界另一套」。

## 数据从哪来

`public/struct/*.nbt` 是从原版 jar 的结构文件里取的六个样本，`structures.json` 是清单：

| 样本 | 尺寸 | 分组 |
| --- | --- | --- |
| plains_house | 7×7×7 | 建筑 |
| watchtower | 15×21×15 | 建筑 |
| campsite | 10×10×10 | 遗迹 |
| desert_well | 5×7×5 | 遗迹 |
| end_tower | 13×4×13 | 遗迹 |
| accessory | 3×2×5 | 构件 |

分组写在清单里而不是 UI 里：样本会越加越多，归类应该跟着数据走。生成器（`growTree`）长出来的树
不进清单，选中时在样本轨底部单独显示一行「生成」。

## 样本轨

- 过滤框按 id 子串过滤，右上角实时显示剩余数量；命中 0 个时轨道为空，画布保留上一张。
- 每个样本一行 46px：36px 缩略图 + 名字 + 尺寸。缩略图是**真渲染**出来的，不是截图缩放：
  等首个样本显示完，在后台逐个 `parse → buildStructMesh → StructRenderer` 到 76×76 离屏画布，
  `toDataURL` 后缓存，然后 `WEBGL_lose_context` 把临时上下文丢掉（不丢会攒到浏览器上限）。
- 缩略图透明底，和物品选择器的棋盘格区分开：这边是结构，背景交给轨道自己。
- 缩略图按 id 缓存在模块级 Map 里，切到别的区域再回来不会重渲六张图。

缩略图与批量出图共用 `renderStructTo()`，机位固定 3/4（yaw 0.72 / pitch 0.42 / dist = 最长边×1.9+4），
所以轨道里的小图和拼图里的大图是同一个角度，不会「小图一个样、导出另一个样」。

## 批量出图

区域头右侧的下载按钮：每个样本渲 384px，拼 3 列，标签写 `id · 尺寸`，输出一张 PNG
（六个样本是 1152×820）。一次下载，不用打包，也方便直接贴进文档或 issue。

命令行同一条路径：

```bash
node scripts/struct-sheet.mjs out/struct-sheet.png 384
# saved out/struct-sheet.png 1152×820 0.7s 411 KB
```

`__struct.sheet(cell)` 返回 dataURL，`__struct.thumbs()` 返回已生成的缩略图表——断言就靠这两个，
不需要去点下载按钮再等文件。

## 断言（`npm run ui:assert` 的「结构样本条」）

- 样本轨宽 168、6 行、6 张缩略图
- 三组齐全且计数正确：建筑 2 / 遗迹 3 / 构件 1
- 过滤 `tower` 只剩 2 个（end_tower、watchtower）
- 批量图尺寸 576×436（192px 档，跑得快）

`ui:audit` 里 `.struct-item` 的高度从 22 改成 46——加缩略图后行高变了，尺寸表要跟着走，
不然「规范化」会把自己卡死。
