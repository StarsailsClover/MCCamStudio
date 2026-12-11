# EntityAsset · skeleton and animation (E0)

First piece of the entity line: **box UV unwrapping**. Vanilla entity models are not JSON; they are 284
`ModelPart` classes, but every cube's UV goes through the same `EntityModel.createCube` table. Pinning
that table down is the reference everything else (skeleton, animation) is checked against.

## `src/entity/boxUV.js`

```js
boxUV({ u: 16, v: 16, w: 8, h: 12, d: 4 })
// → { up:[20,16,28,20], down:[28,16,36,20],
//     west:[16,20,20,32], north:[20,20,28,32],
//     east:[28,20,32,32], south:[32,20,40,32] }
```

Layout (texels, origin top-left):

```
      ┌──────┬──────┐
 v    │  up  │ down │
 v+d  │ west │north │ east │ south │
      └──────┴──────┘
      u    u+d  u+d+w  u+2d+w  u+2d+2w
```

- `mirror` flips u only (`64 - u`), v is untouched — this is how vanilla mirrors left/right limbs;
- `boxCorners` returns the eight corners (1/16 block units, y grows downwards) for later meshing.

## Checks (`npm run entity:test`)

- all six rects inside 64×64 and non-overlapping;
- total area equals the box surface `2(wh + wd + hd)`;
- translating the box keeps the relative layout; mirror flips u only.

## Humanoid rig constants (read from `client.jar`)

`javap -p -c net/minecraft/client/model/HumanoidModel.class` — the `createMesh` body is the whole truth;
`src/entity/parts.js` copies it verbatim (1/16 units, y grows downwards):

| part | texOffs | box (x,y,z,w,h,d) | pose |
| --- | --- | --- | --- |
| head | (0,0) | (-4,-8,-4, 8,8,8) | (0,0,0) |
| hat | (32,0) | (-4,-8,-4, 8,8,8) | (0,0,0), grow 0.5 |
| body | (16,16) | (-4,0,-2, 8,12,4) | (0,0,0) |
| right_arm | (40,16) | (-3,-2,-2, 4,12,4) | (-5,2,0) |
| left_arm | (40,16) | (-1,-2,-2, 4,12,4) | (5,2,0) |
| right_leg | (0,16) | (-2,0,-2, 4,12,4) | (-1.9,12,0) |
| left_leg | (0,16) | (-2,0,-2, 4,12,4) | (1.9,12,0) |

`npm run entity:parts` checks every row, including the hat and the mirrored left limbs.

**Thick vs slim arms**: the player model ships two variants — classic 4 texels (Steve) and slim 3 texels
(Alex), selected by `new PlayerModel(boolean slim)`. `humanoid({ slim: true })` narrows the arm boxes to
`right (-2,-2,-2, 3,12,4)` / `left (0,-2,-2, 3,12,4)` while the pivots stay at ±5, so the shoulders keep
their width and only the arms get thinner.

## Evidence

`npm run entity:shot -- <zombie.png> out/entity-uv.png` paints the six rects onto the texture (one colour
per direction). The zombie head's **north rect lands exactly on the face** (eyes inside), the body's on
the chest, the arm's on the cuff — matching the known vanilla anchors:

![zombie UV](./assets/entity-uv-zombie.png)

## Pose preview (E1 start)

`npm run entity:pose` draws the 42 faces as an orthographic wireframe (front on the left, side on the
right, one colour per part) to check proportions: crown -8, shoulders 0, hips 12, soles 24; arms and
legs 4×12.

![rig wireframe](./assets/entity-rig-wire.png)

This is still wireframe only (no texture sampling); the textured pass needs the software rasteriser to
sample through the `boxUV` rects.

## Keyframe interpolation (E1)

`src/entity/anim.js`: a channel is `[[t, xRot, yRot, zRot], …]` in seconds; `sampleTrack()` lerps and wraps
by the clip length, `poseAt(anim, t)` returns every bone's Euler angles at once.

```js
sampleTrack([[0,0,0,0],[0.5,-30,0,0],[1,0,0,0]], 0.25)  // → [-15, 0, 0]
```

`npm run entity:anim` covers endpoints, midpoints, exact keyframes, wrap-around and independent channels.

## Four-frame walk (E1 wired)

`npm run entity:walk -- <zombie.png>` feeds `poseAt(WALK, t)` into `buildRig()` and lays out four frames:

![walk cycle](./assets/entity-walk.png)

Legs split on frame 2, cross on 3, swap on 4 — the phase and left/right anti-phase both read correctly.
A fourth argument picks the clip: `walk | run | wave | idle` (wave lifts the arm to -160°).

## Browser entry `entity.html`

The fourth Vite entry: run `npm run dev` and open `/entity.html`; pick a clip from the dropdown and drag
the time slider. Drop the texture at `public/entity/zombie.png` (unzip it from `client.jar`;
`public/entity/*.png` is gitignored, it never enters the repo). This pass is a 2D-canvas approximation
(front faces only, depth sorted); moving to WebGL2 keeps the same geometry and sampling code.

## Scope: MCCS only

Entity assets (skeleton, textures, animation) are produced and previewed **inside MCCS only**; no Aprism
mod-side export for now. A separate line can take that up later instead of dragging two asset pipelines.

## Next

The three items this section used to list are done: the pixel diff against `zombie.png`
became the `F/E/W/U` label sheet, the part hierarchy came out of `javap` on the model
classes, and the animation chain (keyframes, blend, clips, behaviour machine) is in
`anim.js` / `clips.js` / `ai.js`.

Still open:

1. The **world-side** block-entity channel for `skeleton_skull` / `dragon_head`
   is not wired yet: the world mesher still emits a `synth` box. ItemStudio /
   CubeStudio already use `src/item/skulls.js` for the static models and implement
   floor 0..15 rotation plus four wall facings from `WallAndGroundTransformations`.
2. The world mesher has no block properties, so stairs in a world are always `straight`
   and doors always `bottom`. The structure viewer does not have this limit.
3. Player cape and elytra are handled as separate equipment assets (cape/elytra model
   plus 26.4 textures); they must not modify the player base model, skin, or dedicated UVs.
   Leather horse armor is still missing.
4. `player_head` and `piglin_head` still use the `synth` box: the former needs a player
   skin source, the latter needs `PiglinHeadModel` (ears and snout).
