/* 旧入口停用验收：默认生产构建不得再产出 item.html / world.html。
 * 源文件仍保留 LEGACY 标记和 noindex，legacy 构建才允许它们进 dist。
 */
//    GitHub@StarsailsClover
import fs from 'node:fs';

const bad = [];
for (const f of ['dist/item.html', 'dist/world.html', 'dist/hud.html']) {
  if (fs.existsSync(f)) bad.push(`默认构建仍产出 ${f}`);
}
for (const f of ['item.html', 'world.html', 'hud.html']) {
  if (!fs.existsSync(f)) { bad.push(`源文件缺失：${f}`); continue; }
  const s = fs.readFileSync(f, 'utf8');
  if (!/LEGACY|已停止支持/.test(s)) bad.push(`${f} 缺 LEGACY 标记`);
  if (!/name="robots"\s+content="noindex"/.test(s)) bad.push(`${f} 缺 noindex`);
}
if (bad.length) {
  console.log('✗ 旧入口停用验收失败');
  for (const b of bad) console.log('  · ' + b);
  process.exit(1);
}
console.log('✓ 旧入口未进入默认构建，源文件仍标记 LEGACY / noindex');
