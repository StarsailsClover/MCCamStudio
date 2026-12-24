/* 全量回归入口：node scripts/test-all.mjs [--node|--gpu] [--only=a,b]
 *
 * 以前这些测试是「各跑各的」：17 个文件、505 条断言，靠人记着哪些要在
 * 无头浏览器里跑、哪些纯 node 就能过。忘了跑哪一组，就等于没有回归。
 *
 * 三件事：
 * ① 分组 —— pure（纯 node，几秒）/ gpu（要 Chromium + SwiftShader，几分钟）；
 * ② 隔离 —— 每个测试独立进程，一个炸了不带走别的；
 * ③ 重试 —— 这台机器上 Chromium 偶发 dbus 起不来（`Failed to launch the
 *    browser process`），睡几秒重试一次就好，不该让人以为是真失败。
 */
//    GitHub@StarsailsClover
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const argv = process.argv.slice(2);
const onlyArg = argv.find((a) => a.startsWith('--only='));
const only = onlyArg ? onlyArg.slice(7).split(',').map((s) => s.trim()).filter(Boolean) : null;
const wantNode = argv.includes('--node') || !argv.includes('--gpu');
const wantGpu = argv.includes('--gpu') || !argv.includes('--node');
if (!argv.includes('--node') && !argv.includes('--gpu')) { /* 两个都要 */ }

const OUT = 'out/reg';
fs.mkdirSync(OUT, { recursive: true });

const TESTS = [
  { name: 'curve-test', kind: 'node', file: 'scripts/curve-test.mjs' },
  { name: 'curve-view-test', kind: 'node', file: 'scripts/curve-view-test.mjs' },
  { name: 'anim-multi-test', kind: 'node', file: 'scripts/anim-multi-test.mjs' },
  { name: 'stitch-test', kind: 'node', file: 'scripts/stitch-test.mjs' },
  { name: 'transition-test', kind: 'node', file: 'scripts/transition-test.mjs' },
  { name: 'hole-test', kind: 'node', file: 'scripts/hole-test.mjs' },
  { name: 'loop-align-test', kind: 'node', file: 'scripts/loop-align-test.mjs' },
  { name: 'tangent-split-test', kind: 'node', file: 'scripts/tangent-split-test.mjs' },
  { name: 'track-tier-test', kind: 'node', file: 'scripts/track-tier-test.mjs' },
  { name: 'brow-test', kind: 'node', file: 'scripts/brow-test.mjs' },
  { name: 'ease-test', kind: 'node', file: 'scripts/ease-test.mjs' },
  { name: 'editor-test', kind: 'node', file: 'scripts/editor-test.mjs' },
  { name: 'wgsl-layout-test', kind: 'node', file: 'scripts/wgsl-layout-test.mjs' },
  { name: 'clip-test', kind: 'node', file: 'scripts/clip-test.mjs' },
  { name: 'history-test', kind: 'node', file: 'scripts/history-test.mjs' },
  { name: 'bend-test', kind: 'node', file: 'scripts/bend-test.mjs' },
  { name: 'bvh-test', kind: 'node', file: 'scripts/bvh-test.mjs' },
  { name: 'pose-track-test', kind: 'node', file: 'scripts/pose-track-test.mjs' },
  { name: 'studio-test', kind: 'node', file: 'scripts/studio-test.mjs' },
  { name: 'encode-test', kind: 'node', file: 'scripts/encode-test.mjs' },
  { name: 'library-test', kind: 'node', file: 'scripts/library-test.mjs' },
  { name: 'expression-test', kind: 'node', file: 'scripts/expression-test.mjs' },
  { name: 'eye-rig-test', kind: 'node', file: 'scripts/eye-rig-test.mjs' },
  { name: 'speak-test', kind: 'node', file: 'scripts/speak-test.mjs' },
  { name: 'voice-test', kind: 'node', file: 'scripts/voice-test.mjs' },
  { name: 'world-light', kind: 'node', file: 'scripts/world-light-test.mjs' },
  { name: 'lightmap', kind: 'node', file: 'scripts/lightmap-test.mjs' },
  { name: 'cloud', kind: 'node', file: 'scripts/cloud-test.mjs' },
  { name: 'weather', kind: 'node', file: 'scripts/weather-test.mjs' },
  { name: 'entities', kind: 'node', file: 'scripts/entity-test.mjs' },
  { name: 'motion', kind: 'node', file: 'scripts/motion-test.mjs' },
  { name: 'entity-back', kind: 'node', file: 'scripts/entity-back-test.mjs' },
  { name: 'blockents', kind: 'node', file: 'scripts/blockent-test.mjs' },
  { name: 'world-skull', kind: 'node', file: 'scripts/world-skull-test.mjs' },
  { name: 'world-sign', kind: 'node', file: 'scripts/world-sign-test.mjs' },
  { name: 'hud-assets', kind: 'node', file: 'scripts/hud-assets-test.mjs' },
  { name: 'hud-layout', kind: 'node', file: 'scripts/hud-layout-test.mjs' },
  { name: 'hud-compose', kind: 'node', file: 'scripts/hud-compose-test.mjs' },
  { name: 'biome-tint', kind: 'node', file: 'scripts/biome-tint-test.mjs' },
  { name: 'sky-env', kind: 'node', file: 'scripts/sky-env-test.mjs' },
  { name: 'sky-mesh', kind: 'node', file: 'scripts/sky-mesh-test.mjs' },
  { name: 'model-doc', kind: 'node', file: 'scripts/model-doc-test.mjs' },
  { name: 'model-render', kind: 'node', file: 'scripts/model-render-test.mjs' },
  { name: 'model-edit', kind: 'node', file: 'scripts/model-edit-test.mjs' },
  { name: 'model-b4', kind: 'node', file: 'scripts/model-b4-test.mjs' },
  { name: 'model-b5', kind: 'node', file: 'scripts/model-b5-test.mjs' },
  { name: 'model-b6', kind: 'node', file: 'scripts/model-b6-test.mjs' },
  { name: 'model-b7', kind: 'node', file: 'scripts/model-b7-test.mjs' },
  { name: 'model-b8', kind: 'node', file: 'scripts/model-b8-test.mjs' },
  { name: 'entity-model', kind: 'node', file: 'scripts/entity-model-test.mjs' },
  { name: 'entity-anim-b9', kind: 'node', file: 'scripts/entity-animation-b9-test.mjs' },
  { name: 'struct-edit', kind: 'node', file: 'scripts/struct-edit-test.mjs' },
  { name: 'firstpaint', kind: 'gpu', file: 'scripts/firstpaint.mjs' },
  { name: 'shell-anim', kind: 'gpu', file: 'scripts/shell-anim.mjs' },
  { name: 'transition-gpu', kind: 'gpu', file: 'scripts/transition-gpu.mjs' },
  { name: 'transition-world', kind: 'gpu', file: 'scripts/transition-world.mjs' },
  { name: 'studio-floor', kind: 'gpu', file: 'scripts/studio-floor.mjs' },
  { name: 'pose-video', kind: 'gpu', file: 'scripts/pose-video.mjs' },
  { name: 'video-track', kind: 'gpu', file: 'scripts/video-track.mjs' },
  { name: 'onion-test', kind: 'gpu', file: 'scripts/onion-test.mjs' },
  { name: 'timeline-drag', kind: 'gpu', file: 'scripts/timeline-drag.mjs' },
  { name: 'curve-ui', kind: 'gpu', file: 'scripts/curve-ui.mjs' },
  { name: 'library-ui', kind: 'gpu', file: 'scripts/library-ui.mjs' },
  { name: 'loop-ui', kind: 'gpu', file: 'scripts/loop-ui.mjs' },
  { name: 'cut-ui', kind: 'gpu', file: 'scripts/cut-ui.mjs' },
  { name: 'expr-ui', kind: 'gpu', file: 'scripts/expr-ui.mjs' },
  { name: 'speak-ui', kind: 'gpu', file: 'scripts/speak-ui.mjs' },
  { name: 'fps-ui', kind: 'gpu', file: 'scripts/fps-ui.mjs' },
  { name: 'mp4-test', kind: 'gpu', file: 'scripts/mp4-test.mjs' },
];

const LAUNCH_FAIL = /Failed to launch the browser process|Target closed|Session closed/;

const run = (t) => new Promise((res) => {
  const env = { ...process.env };
  if (t.kind === 'gpu') env.SWIFTSHADER = '1';
  const args = [t.file];
  if (t.kind === 'gpu') args.push(OUT);
  const p = spawn(process.execPath, args, { env, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '';
  p.stdout.on('data', (d) => { out += d; });
  p.stderr.on('data', (d) => { out += d; });
  p.on('close', (code) => res({ code, out }));
});

const lastLine = (s) => {
  const lines = s.split('\n').map((x) => x.trim()).filter(Boolean);
  return lines.length ? lines[lines.length - 1] : '';
};

const picked = TESTS.filter((t) => (!only || only.includes(t.name))
  && ((t.kind === 'node' && wantNode) || (t.kind === 'gpu' && wantGpu)));

console.log(`\n跑 ${picked.length} 个测试（pure ${picked.filter((t) => t.kind === 'node').length} / gpu ${picked.filter((t) => t.kind === 'gpu').length}）\n`);

const rows = [];
const t0 = Date.now();
for (const t of picked) {
  process.stdout.write(`  ${t.name.padEnd(18)} `);
  const started = Date.now();
  let r = await run(t);
  let tries = 1;
  /* 无头 Chromium 起不来的重试只给 gpu 组，且必须看到那个特征才重试 */
  while (r.code !== 0 && t.kind === 'gpu' && tries < 3 && LAUNCH_FAIL.test(r.out)) {
    tries++;
    await new Promise((s) => setTimeout(s, 4000));
    process.stdout.write('↻ ');
    r = await run(t);
  }
  /* 一次失败不等于坏：gpu 组跑在 SwiftShader 上，两组挨着跑时偶发超时
   * （洋葱皮那次 32 条里挂 1 条，单跑就过）。给一次干净的重跑，并在汇总里
   * 标出来 —— 「重试后通过」和「通过」不是一回事，不能悄悄抹平。 */
  let flaky = false;
  if (r.code !== 0 && t.kind === 'gpu' && !LAUNCH_FAIL.test(r.out)) {
    await new Promise((s) => setTimeout(s, 3000));
    process.stdout.write('↻ ');
    r = await run(t);
    flaky = r.code === 0;
  }
  const ms = Date.now() - started;
  const okRun = r.code === 0;
  console.log(okRun ? `✓  ${(ms / 1000).toFixed(1)}s` : `✗  ${(ms / 1000).toFixed(1)}s`);
  if (!okRun) {
    /* 失败时把整段输出吐出来：这一行上面就是现场，不用再回头找 */
    console.log('─'.repeat(70));
    console.log(r.out.trim().split('\n').slice(-40).join('\n'));
    console.log('─'.repeat(70));
  }
  rows.push({ name: t.name, kind: t.kind, ok: okRun, ms, note: okRun ? lastLine(r.out) : '', tries, flaky });
  if (t.kind === 'gpu') await new Promise((s) => setTimeout(s, 1500));
}

const bad = rows.filter((r) => !r.ok);
const total = ((Date.now() - t0) / 1000).toFixed(1);
console.log(`\n${'测试'.padEnd(20)}${'结果'.padEnd(8)}${'用时'.padEnd(10)}备注`);
for (const r of rows) {
  console.log(`${r.name.padEnd(22)}${(r.ok ? '✓' : '✗').padEnd(10)}${((r.ms / 1000).toFixed(1) + 's').padEnd(10)}${r.note}${r.flaky ? '（重试后通过：这组不稳）' : ''}${r.tries > 1 ? `（重试 ${r.tries - 1} 次）` : ''}`);
}
console.log(`\n${rows.length - bad.length} / ${rows.length} 组通过 · 总用时 ${total}s`);

if (bad.length) {
  console.log('失败的：' + bad.map((b) => b.name).join(', '));
  console.log('提示：gpu 组的 Chromium 启动偶发 dbus 报错，单跑一次通常就过 —— 脚本已经自动重试过 2 次。');
  process.exit(1);
}
console.log('全部通过。');
