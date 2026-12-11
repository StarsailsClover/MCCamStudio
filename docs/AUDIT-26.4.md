# Audit against vanilla Java 26.4

> **Updated 2026-12-11: sections 2 and 3 have been applied (alpha.80).**
> What is still open is the left-limb mirror question in section 3.5, plus everything
> this document does not cover at all (explosions, armor layers, creeper non-uniform swell).
> Details of the applied changes are in `DEV.md` → "Calibrated against 26.4".

Reference: `mcworld/dl/client.jar` (`version.json` id=26.4, world_version 5136), decompiled with
Vineflower 1.10.1. Class names are not obfuscated in this version.

This file records only how our implementation differs from vanilla; it does not change code.

---

## 1. Exact matches (safe baseline)

| Item | Vanilla 26.4 | Us |
|---|---|---|
| Humanoid boxes and pivots | `HumanoidModel`: head `(0,0)` 8³ @ `(0,0,0)`; body `(16,16)` 8×12×4; right_arm `(40,16)` 4×12×4 @ `(-5,2,0)`; legs `(0,16)` 4×12×4 @ `(∓1.9,12,0)` | Same values, same tables |
| Creeper boxes | head `(0,0)` 8³ @ `(0,6,0)`; body `(16,16)` 8×12×4 @ `(0,6,0)`; four legs 4×6×4 @ `(∓2,18,±4)` | Same values |
| Skeleton boxes | arms 2×12×2 @ `(∓5,2,0)`; legs 2×12×2 @ `(∓2,12,0)` | Same values (copied via javap) |
| Six-face UV projection | `ModelPart.Cube`'s `Polygon` assigns UV by vertex order: north `u∝+x`, south `u∝−x`, east `u∝+z`, west `u∝−z`, up `u∝+x, v∝−z`, down `u∝+x, v∝+z` | Numerically identical per face. Vanilla faces +z at yaw 0 and we face −z, so "front" is south / north respectively; flip that one layer and the two agree. |
| Walk phase source | `WalkAnimationState.update(target, 0.4, 1)` → `position += speed`, once per tick | We evaluate it as a pure function of the clock; same integral |

The UV row was verified empirically: painting an "F" on the character skin's front face and
rendering it in a zombie slot shows an upright F on the viewer's left (the low-u end of the
texture), matching vanilla. The earlier "rotate every face by 90°" version was genuinely wrong.

---

## 2. Numeric deviations (same approach, different constants) — all applied in alpha.80

| Item | Vanilla 26.4 | Before | Effect |
|---|---|---|---|
| **Body scale** | Humanoid mobs do **not** scale (1/16 straight); only the player does `scale(0.9375)` in `AvatarRenderer.scale()` | `RIG_ROOT` used `0.9375/16` everywhere | Zombie/skeleton/creeper were 6.25% short (1.875 blocks vs 2). The character was right, the mobs were small |
| **Shadow radius** | Player, zombie, skeleton, creeper all `super(..., 0.5F)` | char 0.85 / mob 0.55 / skeleton 0.42 | Character shadow 70% too large, looked like a mat under the feet |
| **Walk phase** | `targetSpeed=min(4·d, 1)`, `position+=targetSpeed`; `xRot=cos(pos·0.6662)·1.4·speed` → **2.665 rad per block**, one full step cycle per 2.36 blocks | **4.2 rad/block**, cycle 1.5 blocks | Phase 1.58× too fast; at 1.35 blocks/s our legs ran at the rate vanilla uses for ~2.1 blocks/s |
| **Walk amplitude** | `1.4·speed` with speed saturating; at 1.35 blocks/s `speed≈0.27` → legs **±21.7°**, arms ±15.5°; only ≥5 blocks/s reaches ±80° | Legs fixed ±34°, skeleton arms ±18° | We walked like jogging |
| **Zombie arm rest angle** | `-π/2.25` = **−80°** (normal), `-π/1.5` = −120° (`isAggressive`); plus `bobModelPart` ±0.05 rad | fixed −90° | 10° off, arms slightly too flat |
| **Zombie arms while walking** | Overridden by `animateZombieArms`, do **not** follow the gait, only ±2.9° breathing | ±2.4° | Close enough, a touch small |
| **Fuse duration** | `maxSwell=30` ticks = **1.5 s** | 1.4 s | 0.1 s short |

---

## 3. Different approach (model itself differs, not a constant)

1. **Death is a sideways fall around Z, not a lean back.**
   Vanilla `LivingEntityRenderer.setupRotations`: `fall = sqrt((deathTime-1)/20 * 1.6)` clamped to 1,
   `rotateDegrees(Axis.ZP, fall * getFlipDegrees())`, default 90° — the body falls around the
   **lateral** axis with a sqrt ease. We used to rotate 88° around X. Visually very different.
   *Applied in alpha.80.*

2. **Hurt flash is a texture mix, not a palette rewrite.**
   Vanilla `OverlayTexture` supplies a 16×16 `0xB2FF0000` (A=0.7 pure red) overlay and `entity.fsh`
   does `color.rgb = mix(overlayColor.rgb, color.rgb, overlayColor.a)` → **0.7 of the texture + 0.3 of pure red**,
   keeping all shading. We used to bake a separate atlas with `r*0.8+92, g/b*0.55`, which flattened detail.
   Vanilla also sets `hasRedOverlay = hurtTime>0 || deathTime>0`, so the red lasts the whole death;
   we only flashed during hurt. *Applied in alpha.80.*

3. **The creeper swells anisotropically, wobbles, and flashes white.** — **not applied yet**
   `g = swell²`, `wobble = 1 + sin(g·100)·g·0.01`, `s = (1+g⁴·0.4)·wobble` on x/z,
   `hs = (1+g⁴·0.1)/wobble` on y → at full swell **x/z 1.4, y 1.1**, with a wobble during the swell;
   `getWhiteOverlayProgress` makes `(int)(g·10)%2` alternate white every other frame.
   We still scale uniformly by 1.3 with no wobble and no flash.

4. **No lateral body sway.**
   Vanilla `HumanoidModel` only touches leg/arm xRot plus a 0.005 rad leg jitter; `body.yRot` stays put.
   We add 1.6° of body and 1.8° of head sway — an artistic addition, not vanilla. *Removed in alpha.80.*

5. **Left-limb mirror.** — **still open**
   Vanilla builds left arm/leg with `CubeListBuilder.mirror()`: it flips the geometry **and** reverses
   the vertex order, so the texture does not flip with it.
   Our `mirrorLike: true` only flips the box's x endpoints and re-projects UVs from the corners —
   the geometry is right, but whether the texture follows correctly was never tested.

   **Resolved 2026-12-11 with two asymmetric test skins (`?skin=a|b`)**: for the player model the left
   arm is its own atlas region `texOffs(32,48)` and the left leg `(16,48)`, built **without** `mirror()`
   in `PlayerModel`. Only the zombie/skeleton models call `.mirror()`, and for symmetric skin regions
   that is a no-op. So: no mirroring needed for the player; for mobs it only matters with an
   asymmetric skin, which vanilla itself would not fix either. This item can be closed.

---

## 4. Applied in alpha.80

Everything in sections 2 and 3 except item 3 (creeper swell) and the mirror question in 5:
body scale 1/16 with the player at 0.9375, shadow radius 0.5 everywhere, gait 2.665 rad/block
scaled by speed, zombie −80° / skeleton 0°, death around Z with sqrt easing, hurt flash as
0.7 texture + 0.3 red, red for the whole death.

## 5. Remaining work, in suggested order

1. **Creeper swell**: non-uniform 1.4/1.1, `sin(g·100)` wobble, alternating white overlay, 1.5 s fuse.
2. Everything this document never covered: explosion, armor/clothing layers, name tags, hit boxes.
