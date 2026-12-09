# mcskin-slide-studio

把一张 Minecraft 皮肤渲染成**医学幻灯片风格的迷因视频**：白底、细体无衬线字、左侧一张 3D 解剖示意、
下方一对 3D 眼球、右侧角色歪头且单眼上移。

技术栈 **Vite + React 18 + WebGL2**。几何、光栅化、合成、H.264 编码全部在浏览器里完成，无服务端、无 ffmpeg。

![病灶帧](docs/assets/frame-palsy.png)
<!-- GitHub@StarsailsClover -->

## 跑起来

```bash
npm i
npm run dev            # http://localhost:4173
npm run build          # 静态产物在 dist/
npm run export         # 无头 Chromium -> out/trochlear_slide.mp4
```

`npm run export` 需要一个 Chromium 和本地 HTTP 服务（皮肤纹理在 `file://` 下会抛 `SecurityError`）。
把 `scripts/export.mjs` 里的 `executablePath` 改成你机器上的浏览器即可。

## 流程

1. **解皮肤**：64×32 的老皮肤自动补到 64×64。自动检测只给初值，两个框都能拖——NameMC 上每张皮肤的眼睛位置和大小都不一样。
2. **两个选区**，不是一个：
   - *眼睛区域*——虹膜位移后补色的范围，也是眼白取样的范围；
   - *虹膜区域*——真正位移的像素块，其均值色给两颗 3D 虹膜上色。
3. **改贴图**：虹膜块整体上移 `step` px，腾出的行用取样的眼白色填掉。两张纹理常驻，按 `env(t) > 0.4` 硬切。
4. **渲染三个场景**进同一块离屏 GL 画布：角色（内层立方 + 逐像素挤出的外层体素壳）、解剖模型、双眼模型。
5. **合成**到 1280×960，Inter Light，红色虚线十字由真实 3D 锚点投影得到。
6. **页内编码**：WebCodecs + `mp4-muxer`，720p 以上走 `avc1.640028`（Baseline 超过 1280×720 会直接 close）。

| 中性 | 病灶 |
|---|---|
| ![neutral](docs/assets/frame-neutral.png) | ![palsy](docs/assets/frame-palsy.png) |

## 版面数值

不是目测，是从参考帧（960×720，×4/3 换算）量出来的：

| 元素 | 取值 |
|---|---|
| 标题 / 区块 / 注释 | 62px @ w400、46px @ w300、34px @ w300 |
| 解剖图 | 框 `(292,150,470,360)`，contain |
| 双眼面板 | `(65,623,420,237)`，模型 394×219 |
| 角色 | `(800,150,468,730)`，cover——下半身故意跑出画面 |

## 踩过的坑

- **WebGL 画布没有绘制缓存**。渲染一个场景就立刻 `drawImage`。三个都渲染完再贴，三次拿到的都是最后一个场景。
- **跨相机平面的包围盒会炸**。AABB 跨越 `w = 0` 时投影出几千的坐标，模型被压成一小坨。要投影已知极值点。
- **`charCamera()` 里的字段是 `head` 不是 `model`**。忘了传头骨矩阵，红虚线就永远停在额头上。
- 3D 皮肤层照 [`tr7zw/3d-Skin-Layers`](https://github.com/tr7zw/3d-Skin-Layers) 做：外层每个不透明像素挤成一个体素（朝外面片 + 四向侧壁，侧壁亮度 ×0.72）。`thick` 默认 0.3，调到 0.8 外套会鼓成纸箱。
- 实测（无 GPU 容器，SwiftShader）：1280×960 共 240 帧编码约 68 秒。瓶颈不是光栅化，是三次回读加合成。

## 路线图

- `v26.0-Alpha 1`——首个公开版本：幻灯片 + 双选区 + 体素外层。
- 把版面文案抽成配置对象，让别的迷因模板复用同一条管线。

## 许可

MIT，见 [LICENSE](LICENSE)。

English version: [README.md](README.md).
