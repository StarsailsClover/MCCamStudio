/* 用 mdl（MCDebugLauncher）从真机实例抓一张参考帧，拿来跟浏览器渲染比对
 * 用法：node scripts/mc-ref.mjs <实例名> [输出.png]
 * 依赖：mdl 已在 PATH（`mdl --version` 能跑）；实例已启动并且在游戏里
 */
//    GitHub@StarsailsClover
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const inst = process.argv[2];
const out = process.argv[3] || path.join('ref', `${inst || 'instance'}.png`);
if (!inst) {
  console.error('用法：node scripts/mc-ref.mjs <实例名> [输出.png]');
  process.exit(1);
}

const run = (args, { quiet = false } = {}) => {
  const r = execFileSync('mdl', args, { encoding: 'utf8' });
  if (!quiet) process.stdout.write(r);
  return r;
};

console.log(`# mdl ${inst}`);
try {
  run(['game', 'status', inst, '--format', 'json']);
} catch (e) {
  console.error('读不到游戏状态（实例没启动 / Despotes 未装）：', e.message.split('\n')[0]);
}

fs.mkdirSync(path.dirname(out), { recursive: true });
run(['game', 'screenshot', inst, '-o', out, '--timeout', '15']);
if (!fs.existsSync(out)) throw new Error('截图没有落盘：' + out);
console.log(`ref → ${out} (${(fs.statSync(out).size / 1024).toFixed(0)} KB)`);
