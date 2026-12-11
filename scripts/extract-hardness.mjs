/* 从反编译的 Blocks.java 抽方块硬度与「需要正确工具」标记，生成 src/world/hardness.js。
 * 用法：node scripts/extract-hardness.mjs /tmp/wv/out/Blocks.java
 * 硬度 = BlockBehaviour.Properties.strength(h) 的第一个参数；-1 表示不可破坏（基岩、屏障等）。
 * 需要工具 = requiresCorrectToolForDrops()。
 * 名字取 BlockItemIds.X 常量名转 snake_case；少数与真实 id 不一致的，靠下面的 FIXUPS 校正。 */
//    GitHub@StarsailsClover
import fs from 'node:fs';

const src = fs.readFileSync(process.argv[2] || '/tmp/wv/out/Blocks.java', 'utf8');

/* BlockItemIds 常量名 → minecraft id 的例外表（其余一律 lower + 下划线） */
const FIXUPS = {
  REDSTONE_WIRE: 'redstone_wire',
  GRASS_BLOCK: 'grass_block',
  FARMLAND: 'farmland',
  DEAD_BUSH: 'dead_bush',
  KELP_PLANT: 'kelp_plant',
  TALL_SEAGRASS: 'tall_seagrass',
  TRIPWIRE: 'tripwire',
};

const snake = (s) => (FIXUPS[s] || s.toLowerCase());

/* 逐个 public static final Block X = ... ; 抓定义体：用括号深度扫到分号，
 * 因为 Vineflower 会把长的 register(...) 折成多行、参数里还套着 lambda 和方法调用。 */
/* 把 Properties 交给私有辅助方法拼的（logProperties / netherStemProperties / leaves …），
 * 先单独把辅助方法体里的 strength 抽出来，再让调用它的方块引用。 */
const helpers = new Map();
const hre = /(?:private |public )?static Properties ([A-Za-z0-9_]+)\(/g;
let hm;
while ((hm = hre.exec(src))) {
  /* 从左花括号扫到配对的右花括号 */
  const braceStart = src.indexOf('{', hm.index);
  if (braceStart < 0) continue;
  let depth = 0, i = braceStart, body = '';
  for (; i < src.length; i++) {
    const ch = src[i];
    if (ch === '{') depth++;
    else if (ch === '}') { depth--; if (depth === 0) break; }
    body += ch;
  }
  const st = body.match(/strength\(\s*(-?[\d.]+)F?/);
  const copy = body.match(/(?:ofFullCopy|ofLegacyCopy|copy)\((?:Blocks\.)?([A-Z0-9_]+)\)/);
  if (st || copy) helpers.set(hm[1], {
    hardness: st ? Number(st[1]) : null,
    needsTool: /requiresCorrectToolForDrops\(\)/.test(body),
    copy: copy ? copy[1] : null,
  });
}

const raw = new Map();
const decl = /public static final Block ([A-Z0-9_]+) = /g;
let dm;
while ((dm = decl.exec(src))) {
  const name = dm[1];
  let i = dm.index + dm[0].length, depth = 0, body = '';
  for (; i < src.length; i++) {
    const ch = src[i];
    if (ch === '(') depth++;
    else if (ch === ')') depth--;
    else if (ch === ';' && depth === 0) break;
    body += ch;
  }
  const idm = body.match(/BlockItemIds\.([A-Z0-9_]+)/);
  const id = 'minecraft:' + snake(idm ? idm[1] : name);
  const st = body.match(/strength\(\s*(-?[\d.]+)F?(?:\s*,\s*(-?[\d.]+)F?)?\s*\)/);
  const hardness = st ? Number(st[1]) : null;
  const needsTool = /requiresCorrectToolForDrops\(\)/.test(body);
  const copy = body.match(/(?:ofFullCopy|ofLegacyCopy|copy)\((?:Blocks\.)?([A-Z0-9_]+)\)/);
  let hp = null;
  if (hardness == null && !copy) {
    for (const [hn, hv] of helpers) if (new RegExp('\\b' + hn + '\\(').test(body)) { hp = hv; break; }
  }
  raw.set(name, {
    id,
    hardness: hardness != null ? hardness : (hp ? hp.hardness : null),
    needsTool: needsTool || (hp ? hp.needsTool : false),
    copy: copy ? copy[1] : (hp && hp.copy ? hp.copy : null),
  });
}

/* ofFullCopy 的继承链：先解析到有显式 strength 的祖先 */
function resolve(name, seen = new Set()) {
  const r = raw.get(name);
  if (!r || seen.has(name)) return null;
  const up = r.copy ? resolve(r.copy, seen.add(name) && seen) : null;
  /* copy 会把「需要正确工具」一起带过来，子类没有显式取消的 API，直接或上 */
  if (r.hardness != null) return { hardness: r.hardness, needsTool: r.needsTool || !!(up && up.needsTool) };
  return up;
}

const out = {};
let missing = 0;
for (const [name, r] of raw) {
  const v = resolve(name);
  if (!v) { missing++; continue; }
  out[r.id] = [v.hardness, v.needsTool ? 1 : 0];
}
/* 一些 Block 是直接 new 出来而非 register(...) 的（水、熔岩、火、移动的活塞…），
 * 它们的 id 与旧表一致，这里补上原版常量。 */
Object.assign(out, {
  'minecraft:water': [-1, 0], 'minecraft:lava': [-1, 0],
  'minecraft:fire': [0, 0], 'minecraft:soul_fire': [0, 0],
  'minecraft:air': [0, 0], 'minecraft:cave_air': [0, 0], 'minecraft:void_air': [0, 0],
});

const keys = Object.keys(out).sort();
const lines = keys.map((k) => `  ${JSON.stringify(k)}: [${out[k][0]}, ${out[k][1]}],`);
const body = `/* 自动生成：node scripts/extract-hardness.mjs /tmp/wv/out/Blocks.java
 * 值 = [硬度, 是否需要正确工具]。硬度 -1 表示不可破坏（基岩/屏障/传送门方块…）。
 * 来源 net.minecraft.world.level.block.Blocks 的 Properties.strength(...) 与 requiresCorrectToolForDrops()。 */
//    GitHub@StarsailsClover
export const HARDNESS = {
${lines.join('\n')}
};

/* 查表；表里没有的按原版 defaultDestroyTime（0）处理，也就是徒手一下就掉 */
export function hardnessOf(name) {
  const v = HARDNESS[name];
  return v ? v[0] : 0;
}
export function needsCorrectTool(name) {
  const v = HARDNESS[name];
  return v ? !!v[1] : false;
}
`;
fs.writeFileSync('src/world/hardness.js', body);
console.log(`blocks: ${keys.length}, unresolved: ${missing}`);
