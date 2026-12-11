/* 追踪精度档的表本身：id、文件名、CDN 地址、本地文件到底在不在。
 * 用法：node scripts/track-tier-test.mjs
 *
 * 之所以要单测这张表：曾经的坑是在 videoTrack.js 顶层写死一个模型路径，
 * 于是「换档」只能靠改代码；而本地化这件事（storage.googleapis.com 在国内
 * 不可达）一旦哪次忘了拷文件，代码层面完全看不出来 —— 必须去磁盘上问。
 */
import fs from 'node:fs';
import { TRACK_TIERS, tierById, modelRelPath, isTier } from '../src/lib/trackTiers.js';

let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => {
  if (cond) { pass++; console.log('  ok   ' + name); } else { fail++; console.log('  FAIL ' + name + (extra ? '  ' + extra : '')); }
};

ok('两档：lite + full', TRACK_TIERS.length === 2 && TRACK_TIERS[0].id === 'lite' && TRACK_TIERS[1].id === 'full');
ok('id 不重复', new Set(TRACK_TIERS.map((t) => t.id)).size === TRACK_TIERS.length);
ok('文件名和 id 对得上', TRACK_TIERS.every((t) => t.file.includes(t.id) && t.file.endsWith('.task')));
ok('每一档都有标签和一句中文的代价说明', TRACK_TIERS.every((t) => t.label && /[一-龥]/.test(t.note)), JSON.stringify(TRACK_TIERS.map((t) => t.note)));
ok('CDN 地址指向同一份文件', TRACK_TIERS.every((t) => t.cdn.startsWith('https://storage.googleapis.com/')
  && t.cdn.endsWith('/' + t.file)), TRACK_TIERS.map((t) => t.cdn).join(' | '));
ok('modelRelPath 带 models/ 前缀', modelRelPath('lite') === 'models/pose_landmarker_lite.task' && modelRelPath('full') === 'models/pose_landmarker_full.task');
ok('不认识的 id 回落到第一档', tierById('heavy').id === 'lite' && tierById(undefined).id === 'lite');
ok('isTier 认两档、拒绝杂乱输入', isTier('lite') && isTier('full') && !isTier('') && !isTier('LITE') && !isTier(null));

/* 本地化验收：文件真的在、大小合理。lite 5.6 MB / full 9.4 MB */
for (const t of TRACK_TIERS) {
  const p = 'public/' + modelRelPath(t.id);
  const st = fs.existsSync(p) ? fs.statSync(p) : null;
  ok(`${t.label} 模型在 public/ 里`, !!st && st.size > 5e6, st ? String(st.size) : 'missing');
  if (st) {
    /* .task 是 zip 包，但前面有 4 个字节的 tflite 头（索引在 4），
     * 只检查「不是 <!DOCTYPE」会漏掉半截文件 */
    const fd = fs.openSync(p, 'r');
    const head = Buffer.alloc(8);
    fs.readSync(fd, head, 0, 8, 0);
    fs.closeSync(fd);
    ok(`${t.label} 模型头是 tflite 包（不是 HTML 错误页）`,
      head[2] === 0x50 && head[3] === 0x4b && head[4] === 3 && head[5] === 4, head.toString('hex'));
  }
}
const lite = fs.statSync('public/models/pose_landmarker_lite.task').size;
const full = fs.statSync('public/models/pose_landmarker_full.task').size;
ok('Full 比轻量大（多出来的才是精度）', full > lite * 1.3, `${lite} vs ${full}`);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
