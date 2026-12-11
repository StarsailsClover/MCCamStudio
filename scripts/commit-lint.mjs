/* 提交信息语言检查：主体必须是英文（允许 ASCII 标点与版本号）。
 * 用法：node scripts/commit-lint.mjs --file <path>   由 commit-msg 钩子调用
 *       node scripts/commit-lint.mjs --log [n]        审计已有历史
 */
//    GitHub@StarsailsClover
import fs from 'node:fs';
import { execSync } from 'node:child_process';

const CJK = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\u3040-\u30ff\uac00-\ud7af]/;
const a = process.argv.slice(2);

if (a[0] === '--file') {
  const lines = fs.readFileSync(a[1], 'utf8').split('\n');
  const i = lines.findIndex((l) => l.trim() && !l.startsWith('#'));
  const subject = i >= 0 ? lines[i] : '';
  if (CJK.test(subject)) {
    console.error(`commit message must be English (ASCII): ${subject}`);
    process.exit(1);
  }
  process.exit(0);
}

const n = Number(a[1] || 60);
const out = execSync(`git log --format=%h%x09%s -n ${n}`, { encoding: 'utf8' });
const bad = out.split('\n').filter((l) => l && CJK.test(l.split('\t')[1] || ''));
console.log(`检查最近 ${n} 条，非英文 ${bad.length} 条`);
for (const l of bad) console.log('  ' + l);
process.exit(0);
