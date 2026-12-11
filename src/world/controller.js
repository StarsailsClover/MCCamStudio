/* 键盘玩家控制器：20 Hz 固定 tick 改 charRef.pos，渲染环只读 charRef。
 *
 * 这个模块在 d45a18d 被 WorldApp 引用但漏提交，导致 vite 构建找不到文件。
 * 这里补一个最小可用的 WASD/空格控制器：不做碰撞与重力，先把 ?play=1
 * 的入口恢复；后续要接 PlayerBody 时替换 tick 内部即可。
 */
export function attachPlayerController({ charRef, window: win = window }) {
  const keys = new Set();
  const SPEED = 4.317 / 20; /* 原版步行 4.317 m/s，20 Hz 每 tick 的位移 */
  const onKey = (e, down) => {
    const k = e.key.toLowerCase();
    if (!'wasd '.includes(k)) return;
    if (down) keys.add(k); else keys.delete(k);
    if (k === ' ') e.preventDefault();
  };
  const kd = (e) => onKey(e, true);
  const ku = (e) => onKey(e, false);
  win.addEventListener('keydown', kd, { passive: false });
  win.addEventListener('keyup', ku);

  const tick = () => {
    const c = charRef?.current;
    if (!c || !c.pos) return;
    let f = 0, s = 0;
    if (keys.has('w')) f += 1;
    if (keys.has('s')) f -= 1;
    if (keys.has('a')) s -= 1;
    if (keys.has('d')) s += 1;
    if (!f && !s) return;
    const yaw = c.yaw || 0;
    /* 与 charGeom 的朝向一致：yaw=0 面向 -z，右方向 +x。 */
    const sin = Math.sin(yaw), cos = Math.cos(yaw);
    c.pos[0] += (s * cos - f * sin) * SPEED;
    c.pos[2] += (-s * sin - f * cos) * SPEED;
  };
  const timer = win.setInterval(tick, 50);

  return {
    keys,
    tick,
    dispose() {
      win.clearInterval(timer);
      win.removeEventListener('keydown', kd);
      win.removeEventListener('keyup', ku);
    },
  };
}
