/* HUD 资产 H1：从 26.4 client.jar 原样抽出 textures/gui/**，生成 public/hud/assets.json。
 *
 * 这是 HUDStudio 的资产真值层，不是界面：
 *   - PNG 不解码重编码、不缩放、不换色；`.mcmeta` 一并保留；
 *   - manifest 只记录路径、尺寸、SHA-256、九宫格/动画元数据；
 *   - 运行时不依赖 jar，UI 线直接读 public/hud/assets.json 和 public/hud/gui/**。
 *
 * 用法：npm run hud:assets
 * 可用 CLIENT_JAR 指向别的客户端 jar。
 */
//    GitHub@StarsailsClover
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { PNG } from 'pngjs';

const jarCandidates = [
  process.env.CLIENT_JAR,
  '../mcworld/dl/client.jar',
  ...(() => {
    try {
      return fs.readdirSync('../..')
        .map((d) => path.join('../..', d, 'mcworld/dl/client.jar'))
        .filter((p) => fs.existsSync(p));
    } catch { return []; }
  })(),
].filter(Boolean);
const CLIENT_JAR = jarCandidates.find((p) => fs.existsSync(p)) || jarCandidates[0];
const GUI_PREFIX = 'assets/minecraft/textures/gui/';
const EFFECT_PREFIX = 'assets/minecraft/textures/mob_effect/';
const OUT = 'public/hud';
const OUT_GUI = path.join(OUT, 'gui');
const OUT_EFFECTS = path.join(OUT, 'mob_effect');

if (!fs.existsSync(CLIENT_JAR)) {
  console.error(`HUD assets: client jar not found: ${CLIENT_JAR}`);
  console.error('Set CLIENT_JAR=/path/to/client.jar and rerun `npm run hud:assets`.');
  process.exit(1);
}

const listJar = () => {
  const raw = execFileSync('unzip', ['-Z1', CLIENT_JAR], { maxBuffer: 1 << 26 }).toString();
  return raw.split(/\r?\n/).filter(Boolean);
};

const readJar = (entry) => execFileSync('unzip', ['-p', CLIENT_JAR, entry], { maxBuffer: 1 << 24 });

const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

const entries = listJar().filter((n) => n.startsWith(GUI_PREFIX) && (n.endsWith('.png') || n.endsWith('.mcmeta')));
const pngEntries = entries.filter((n) => n.endsWith('.png')).sort();
const mcmetaEntries = new Set(entries.filter((n) => n.endsWith('.mcmeta')));
const effectEntries = listJar().filter((n) => n.startsWith(EFFECT_PREFIX) && n.endsWith('.png')).sort();

if (!pngEntries.length) {
  console.error(`HUD assets: no PNG under ${GUI_PREFIX} in ${CLIENT_JAR}`);
  process.exit(1);
}

const kindOf = (rel) => {
  if (rel.startsWith('sprites/')) return 'sprite';
  if (rel.startsWith('container/')) return 'screen';
  if (rel.startsWith('title/')) return 'title';
  return 'misc';
};

const idOf = (rel) => {
  const noExt = rel.slice(0, -4);
  if (noExt.startsWith('sprites/')) return `minecraft:${noExt.slice('sprites/'.length)}`;
  return `mccs:gui/${noExt}`;
};

const animationInfo = (anim, h) => {
  if (!anim) return null;
  const frames = Array.isArray(anim.frames) ? anim.frames.length : null;
  const frameHeight = Number(anim.height) || null;
  const frameCount = frames ?? (frameHeight ? Math.max(1, Math.floor(h / frameHeight)) : 1);
  return {
    frameCount,
    frameHeight,
    defaultTime: Number(anim.frametime) || 1,
    interpolate: !!anim.interpolate,
  };
};

fs.rmSync(OUT_GUI, { recursive: true, force: true });
fs.rmSync(OUT_EFFECTS, { recursive: true, force: true });
const assets = [];
for (const source of pngEntries) {
  const rel = source.slice(GUI_PREFIX.length);
  const dest = path.join(OUT_GUI, rel);
  const buf = readJar(source);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, buf);

  /* PNG.sync.read 同时校验签名与 IHDR；尺寸以它为准，不从文件名猜。 */
  const img = PNG.sync.read(buf);
  const metaEntry = `${source}.mcmeta`;
  let meta = null;
  if (mcmetaEntries.has(metaEntry)) {
    const raw = readJar(metaEntry).toString('utf8');
    try {
      meta = JSON.parse(raw);
    } catch (e) {
      throw new Error(`invalid mcmeta: ${metaEntry}: ${e.message}`);
    }
    fs.writeFileSync(`${dest}.mcmeta`, readJar(metaEntry));
  }

  assets.push({
    id: idOf(rel),
    kind: kindOf(rel),
    path: `hud/gui/${rel}`,
    source,
    size: [img.width, img.height],
    sha256: sha256(buf),
    meta: meta ? {
      gui: meta.gui || null,
      animation: meta.animation || null,
      animationInfo: animationInfo(meta.animation, img.height),
    } : null,
  });
}

/* 目录里可能还有没有 PNG 的纯 mcmeta；它们不进入资产表，但保留在 public 里便于审计。 */
for (const source of mcmetaEntries) {
  if (pngEntries.includes(source.slice(0, -7))) continue;
  const rel = source.slice(GUI_PREFIX.length);
  const dest = path.join(OUT_GUI, rel);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, readJar(source));
}

/* mob_effect 不在 textures/gui 下，但 H4 效果面板需要原版状态图标；单独表，保持 GUI count 不变。 */
const effects = [];
for (const source of effectEntries) {
  const rel = source.slice(EFFECT_PREFIX.length);
  const dest = path.join(OUT_EFFECTS, rel);
  const buf = readJar(source);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, buf);
  const img = PNG.sync.read(buf);
  effects.push({
    id: `minecraft:mob_effect/${rel.slice(0, -4)}`,
    kind: 'effect',
    path: `hud/mob_effect/${rel}`,
    source,
    size: [img.width, img.height],
    sha256: sha256(buf),
  });
}

effects.sort((a, b) => a.id.localeCompare(b.id));
assets.sort((a, b) => a.path.localeCompare(b.path));
const manifest = {
  schema: 1,
  client: '26.4',
  guiRoot: 'hud/gui',
  source: GUI_PREFIX,
  generatedBy: 'scripts/bake-hud.mjs',
  count: assets.length,
  effectCount: effects.length,
  mcmetaCount: mcmetaEntries.size,
  assets,
  effects,
};
fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(path.join(OUT, 'assets.json'), JSON.stringify(manifest, null, 2) + '\n');

const animated = assets.filter((a) => a.meta?.animationInfo).length;
const nineSlice = assets.filter((a) => a.meta?.gui?.scaling).length;
console.log(`hud assets: ${manifest.count} GUI PNG / ${manifest.effectCount} mob-effect PNG / ${manifest.mcmetaCount} mcmeta / ${animated} animated / ${nineSlice} nine-slice`);
console.log(`wrote ${path.join(OUT, 'assets.json')}, ${OUT_GUI}/ and ${OUT_EFFECTS}/`);
