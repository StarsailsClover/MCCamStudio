# world-proto — 读真实存档，在浏览器里渲染

目标：打通「原版存档 → WebGL2 画面」这条链路，验证可行性，不做成品。

## 链路

```
官方 server.jar（26.x）生成世界
   └─ world/dimensions/minecraft/overworld/region/*.mca
        └─ anvil.mjs / web/nbt.js        扇区表 → zlib(DecompressionStream) → NBT
             └─ web/world.js             palette 展开（1.16+ 不跨界紧凑 long）
                  └─ web/viewer.js       面剔除 + AO + 图集贴图 → WebGL2
```

## 准备资产（不进仓库）

```bash
# 1. 版本元数据 → server.jar / client.jar
curl -s https://piston-meta.mojang.com/mc/game/version_manifest_v2.json
# 2. 客户端 jar 里的资源包（贴图、blockstates、模型）
unzip -o client.jar "assets/minecraft/blockstates/*" \
  "assets/minecraft/models/block/*" "assets/minecraft/textures/block/*" -d assets
# 3. 烘焙图集
node build-assets.mjs            # → web/atlas.png + web/blocks.json
```

## 用官方服务端生成存档

```bash
java -Xms1G -Xmx2G -jar server.jar --nogui    # eula.txt 写 eula=true
# 控制台：forceload add -96 -96 96 96   然后 stop
cp -r world/dimensions/minecraft/overworld/region web/region
```

## 跑

```bash
node web/serve.mjs        # http://127.0.0.1:4180   （?r=7 控制 chunk 半径）
node shot.mjs             # 截图
node frames.mjs URL frames 64 1280 800   # 抓帧做转盘
```

## 已知缺口

- 光照只做了方向明暗 + 角点 AO，没有 skylight/blocklight（26.x 的 chunk NBT 里已经不带 Light 段）
- 生物群系染色用了固定色（草/叶/水），没按 biome 取色
- 模型只处理轴对齐 elements；斜坡、交叉模型（花草）、旋转模型跳过
- 透明块（水/玻璃/冰）单 pass + alpha，没有排序
