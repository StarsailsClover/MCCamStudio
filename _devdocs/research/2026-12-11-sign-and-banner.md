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
