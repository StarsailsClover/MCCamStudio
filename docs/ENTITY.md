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

## Evidence

`npm run entity:shot -- <zombie.png> out/entity-uv.png` paints the six rects onto the texture (one colour
per direction). The zombie head's **north rect lands exactly on the face** (eyes inside), the body's on
the chest, the arm's on the cuff — matching the known vanilla anchors:

![zombie UV](./assets/entity-uv-zombie.png)

## Next

1. Pixel-level comparison with `zombie.png`: map the six faces onto a box and diff against vanilla;
2. Part hierarchy (head/body/arm/leg pivots and rotations) read from the `client.jar` classes;
3. Animation: `AnimationDefinition` keyframes → interpolation → part rotation.
