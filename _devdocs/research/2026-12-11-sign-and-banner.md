<!-- //    GitHub@StarsailsClover -->
# 告示牌与旗帜：26.4 逆向笔记 / Signs and banners: 26.4 notes

## 告示牌 / Signs

26.4 的告示牌不再走 `ModelPart`，几何是方块模型 JSON：

- `models/block/<wood>_sign_rot_{0..3}.json` → parent `template_sign_rot_N`
- `template_sign_rot_0` 的 elements（像素，模型空间 0..16）：
  - 立柱 `[7.333,0,7.333] → [8.667,9.333,8.667]`（约 1.33 × 9.33 × 1.33）
  - 板面 `[0,9.333,7.333] → [16,17.333,8.667]`（16 × 8 × 1.33，**顶到 17.33，超出一格**）
- 贴图 `<wood>_sign` 是 **32×32**，而模型 uv 仍是 0..16 空间，渲染时按 `texW/16` 放大。
  这一条以前没做，32 的贴图只采到左上四分之一。

三种形态：

| 形态 | 来源 | 说明 |
| --- | --- | --- |
| 道具 | `item/<wood>_sign` 平面图标 | 一张 32×32 图 |
| 方块·带把 | `template_sign_rot_*` | 有立柱，板面在柱顶 |
| 方块·墙挂 | `template_wall_sign` 系列 | 无立柱，板面贴墙 |

文字不是几何：`AbstractSignRenderer` 把 `SignText` 的每一行 `FormattedCharSequence` 提交成文本节点，
字号 `0.4`，颜色来自 `SignText.getColor()`，另有 `hasGlowingText()` 的发光变体。
所以“无数变体”不该烘焙成资产：正确做法是**板面几何 + 文本层参数**（行数、每行字符串、颜色、发光、正反面）。

## 旗帜 / Banners

`BannerModel`（javap）：

- `BANNER_WIDTH=20`、`BANNER_HEIGHT=40`
- flag `texOffs(0,0)` + `addBox(-10,0,-2, 20,40,1)`，`PartPose.offset(0, standing?-44:-20.5, standing?0:10.5)`
- bar `texOffs(0,42)` + `addBox(-10, standing?-44:-20.5, standing?-1:9.5, 20,2,2)`
- pole `texOffs(44,0)` + `addBox(-1,-42,-1, 2,42,2)`，仅立旗
- LayerDefinition 64×64；`banner_base.png` 里布面占 0..42（正面 1..21、背面 22..42 两块），杆在 x44 起

换算到方块像素（y 向上）：立旗布 4..44、横杆 42..44、立杆 0..42 —— **总高 2.75 格、布宽 1.25 格**，
超出一格；编辑器 16³ 会裁掉顶部，世界端按真尺寸溢出即可。

染色：布面 = `banner_base` 的白布 × 染料色，烘焙期生成 `entity/banner/cloth_<color>`（16 色）。
图案：44 张 64×64 图案是**白色蒙版**，同一张贴图里正面/背面各一份，直接用 `Sampler.compose` 叠在布面上，
按原版语义图案本身还要再乘一次图案色。

## 本轮踩到的三个尺寸坑 / Three size bugs hit here

1. 图集只拷每张贴图左上 16×16 → 32/64 的贴图全被裁（已修：按真实尺寸分包）。
2. 体素化采样上界写死 15.99 → 64 贴图上 uv>16 的部分被夹到同一像素（已修：按 `sizeOf`）。
3. `Sampler.compose` 的 raw 贴图 uv 少了宽高两位，`at()` 按 16 换算 → 合成图只采到左上角（已修）。

## 告示牌文字层（补记）

`StandingSignRenderer.textTransformation` 的真实链路：

```
translate(0.5, 0.5, 0.5)
  [wall] translate(0, -0.3125, -0.4375)
  [back] rotateY(180)
translate(TEXT_OFFSET = 0, 1/3, 7/150)
scale(1/96, -1/96, 1/96)
```

所以文字平面是 90×40 字体像素 = 15×6.67 texel，中心 (8, 13.333)、z = 8.7467；墙挂整体下移 5 texel、贴到 z=1.747。每行 `x = -font.width(line)/2`、`y = i*10 - 20`，行高 10、最大行宽 90。位图字 8px、Unifont 16px。

两个坑：① 画布必须比 40 高（用 56 + 8 上留白），否则第一行 CJK 的 14px 上伸被裁；② 画布 `measureText` 在字体没加载完时会退到系统等宽字体，宽度全错、排版溢出，因此入口在挂载前 `document.fonts.load()`。

## 悬挂告示牌

模型在 `<wood>_hanging_sign_rot_0` / `_attached_rot_0` / `<wood>_wall_hanging_sign`，板 14×10×2（y0..10）、两根链条上伸到 y=16，贴图 32×32。烘焙的十字模型判定原来看「有 y 轴旋转的元素」，但悬挂牌的链条元素自己也带 45° 旋转，会被误判成十字；改成「只有一个元素时才可能是十字」后正常出 84 quad。文字层暂未接（HangingSignRenderer 的变换与立牌不同）。

## 26.4 的字体与告示牌尺寸（补记）

26.4 的 `GlyphProviderType` 多了 `ttf`，`TrueTypeGlyphProviderDefinition` 的 `size` 默认 **11.0**；`font/include/unifont.json` 的 providers 是空的，旧版 16px 的 Unifont 位图不再是默认中日韩来源。所以告示牌上的中日韩应按 **11px TTF** 画，视觉高度才和 8px 的位图拉丁一致；之前用 16px 位图，中文比英文高一倍。

另外从 `HangingSignBlockEntity` 拿到：行高 **9**、最大行宽 **60**；立牌/墙挂是 **10 / 90**。

## 悬挂牌文字变换

`HangingSignRenderer.textTransformation(angle, front)`：

```
translate(0.5, 0.9375, 0.5)
rotateY(-angle)
translate(0, -0.3125, 0)
[back] rotateY(180)
translate(TEXT_OFFSET = 0, -0.32, 0.073)
scale(0.0140625, -0.0140625, 0.0140625)
```

换算：文字中心 (8, 4.88, 9.168)，1 字体像素 = 0.225 texel；背面 z = 6.832。立牌背面是 `TEXT_OFFSET` 反向：z = 7.253；墙挂正面 1.747、背面 0.253。背面文字要把 u 方向翻过来，否则是镜像。

## 悬挂牌姿态

- 普通悬挂牌 blockstate 是 `attached=false/true × rotation=0..15`。按 `<wood>_hanging_sign_rot_0` 与 `<wood>_hanging_sign_attached_rot_0` 烤成 `shapes.attached=false/true`，CubeStudio 里可切。
- 墙挂悬挂牌 blockstate 默认变体带 `y=270`，预览里板被转偏、文字层对不上；改为直接用未旋转的 `<wood>_wall_hanging_sign` 模型（板 z7..9、上方墙板 z6..10、四根短吊杆 y10..14）。

## 悬挂牌 16 个 rotation 姿态

blockstate 的 `rotation=0..15` 是 22.5° 一档：`rotation%4` 选 `rot_0..3` 模型，`y=90*(rotation//4)`。烘焙改为遍历全部 variants，32 个 `attached × rotation` 组合都进 `shapes`。

文字层跟着 `rotation` 一起转：角点绕 (8, 8) 旋转 `+rotation*22.5°`，和烘焙时 blockstate 的 `y` 同向。实测 `rotation=1`（22.5°）文字随板倾斜、`rotation=4`（y=90°）把相机转到西侧后文字落在板面上，不是镜像也不是浮空。

（`HangingSignRenderer.textTransformation` 里写的是 `rotateY(-angle)`，但那是渲染器自己的局部姿态；我们的文字角点是直接按烘焙后的世界朝向摆的，用正角才对。）
