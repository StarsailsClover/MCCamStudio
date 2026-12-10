/* 端云同步：两端都以 GitHub 的 v26.1 分支为准，谁改了谁推，另一边拉
 * 用法：
 *   node scripts/sync.mjs push ["commit message"]   # 本地/云端提交并推送
 *   node scripts/sync.mjs pull                      # 拉到最新并（必要时）重装依赖
 *   node scripts/sync.mjs status                    # 看两边差多少
 * 认证走 git 自身的凭据（Windows 凭据管理器 / 云端 remote 里的 token），脚本不碰密钥
 */
//    GitHub@StarsailsClover
import { execSync } from 'node:child_process';
import fs from 'node:fs';

const BRANCH = 'v26.1';
const [action = 'status', msg] = process.argv.slice(2);
const sh = (cmd, opts = {}) => execSync(cmd, { stdio: 'inherit', ...opts });

const lockHash = () => {
  const p = 'package-lock.json';
  return fs.existsSync(p) ? fs.statSync(p).size + ':' + fs.readFileSync(p, 'utf8').length : '';
};

if (action === 'push') {
  const message = msg || `chore(sync): ${new Date().toISOString().slice(0, 16).replace('T', ' ')}`;
  sh('git add -A');
  try {
    sh(`git -c commit.gpgsign=false commit -m "${message.replace(/"/g, "'")}"`);
  } catch {
    console.log('没有新改动，直接同步远端');
  }
  sh(`git pull --rebase --autostash origin ${BRANCH}`);
  sh(`git push origin ${BRANCH}`);
  sh('git log --oneline -1');
} else if (action === 'pull') {
  const before = lockHash();
  sh('git fetch origin');
  sh(`git reset --hard origin/${BRANCH}`);
  if (lockHash() !== before) {
    console.log('依赖清单变了，重装');
    sh('npm install --no-fund --no-audit');
  } else {
    console.log('依赖没变，跳过 npm install');
  }
  sh('git log --oneline -1');
} else {
  sh('git fetch origin');
  sh(`git status -sb`);
  sh(`git log --oneline -3 origin/${BRANCH}`);
}
