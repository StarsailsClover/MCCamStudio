/* 方块实体：区块 NBT 里的 `block_entities`
 *
 * 26.4 的区块 compound 带一份 `block_entities` 列表，每项是 id + x/y/z + 该方块自己的字段
 * （告示牌的 `front_text`/`back_text`、熔炉的 `lit_time_remaining`、箱子的 `Items`…）。
 * 和实体的区别：方块实体就住在区块里，不用另读 region。
 *
 * 这一层只做「解析成扁平对象」，不建网格：牌子文字、箱盖角度、床的两半怎么画是渲染那边的事。
 * 字段名照 NBT 原样，别在这里改语义。
 */
//    GitHub@StarsailsClover

/* 组件 → 纯文本。原版牌面 `messages` 是组件列表，能是字符串、`{text}`、`{translate}` 或列表。
 * 只展平「能直接显示的文本」：`translate` 取 fallback/键名，别的类型留空——渲染层拿到的是
 * 已经能画的一行字，而不是一段还没解析的 JSON。 */
export function componentText(c) {
  if (c == null) return '';
  if (typeof c === 'string') return c;
  if (Array.isArray(c)) return c.map(componentText).join('');
  if (typeof c === 'object') {
    if (typeof c.text === 'string') return c.text;
    if (typeof c.fallback === 'string') return c.fallback;
    if (typeof c.translate === 'string') return c.translate;
    return '';
  }
  return String(c);
}

/* 告示牌：26.4 是 front_text / back_text 两份，各有 color 与 has_glowing_text。
 * 老的 `Text1..Text4`（1.19 以前）不认——演示存档是 26.4 写的。 */
const signFace = (f) => ({
  lines: [0, 1, 2, 3].map((i) => componentText(f?.messages?.[i])),
  color: f?.color || 'black',
  glowing: !!f?.has_glowing_text,
});

export function parseBlockEntity(tag) {
  if (!tag || !tag.id) return null;
  const be = { id: tag.id, x: tag.x, y: tag.y, z: tag.z, tag };
  if (tag.id === 'minecraft:sign' || tag.id === 'minecraft:hanging_sign') {
    be.front = signFace(tag.front_text);
    be.back = signFace(tag.back_text);
  } else if (tag.id === 'minecraft:chest' || tag.id === 'minecraft:trapped_chest' || tag.id === 'minecraft:barrel') {
    /* 箱盖角度：ChestBlockEntity.getOpenNess 用的是 openCount / 动画进度，
     * 存档里只留 Items 和 LootTable —— 静态存档里的箱子永远是关的，这一条写进审计。 */
    be.items = (tag.Items || []).length;
  } else if (tag.id === 'minecraft:furnace' || tag.id === 'minecraft:blast_furnace' || tag.id === 'minecraft:smoker') {
    be.litTicks = tag.lit_time_remaining || 0;
    be.cookTicks = tag.cooking_time_spent || 0;
  } else if (tag.id === 'minecraft:banner') {
    be.patterns = (tag.patterns || []).length;
    be.base = tag.Base;
  }
  return be;
}

/* 区块 → 方块实体数组（坐标已经在 NBT 里，直接用） */
export function blockEntitiesOf(chunkNbt) {
  const out = [];
  for (const t of chunkNbt.block_entities || []) {
    const be = parseBlockEntity(t);
    if (be) out.push(be);
  }
  return out;
}
