/* 玩家控制器：把键盘接到世界角色的 20 Hz 固定 tick 上。
 *
 * 旧 WorldApp 用 `?play=1` 进这个模式；新外壳不依赖它，产品入口仍是统一工作台。
 * 这里只做旧页需要的最小闭环：WASD / Shift 冲刺 / Space 跳跃，方向键转镜头。
 * 碰撞用 world.occludesAt 的方块查询，脚底高度用 world.topSolid；不做流体和台阶自动抬升。
 */
//    GitHub@StarsailsClover

const HALF = 0.3;
const HEIGHT = 1.8;
const WALK = 4.317;
const SPRINT = 5.612;
const GRAVITY = 28;
const JUMP = 8.4;
const TICK = 0.05;

function isTyping(el) {
  if (!el) return false;
  const tag = (el.tagName || '').toLowerCase();
  return tag === 'input' || tag === 'textarea' || tag === 'select' || el.isContentEditable;
}

export function attachPlayerController({ scene, charRef, camRef, window: win = window }) {
  if (!charRef || !win) throw new Error('attachPlayerController: missing char/window');
  if (!camRef) camRef = { current: { az: 0, el: 0.3, dist: 10 } };

  const keys = new Set();
  const state = { grounded: false, vy: 0, sprint: false, ticks: 0 };
  let alive = true;
  let last = 0;
  let acc = 0;

  const world = () => scene?.world || null;
  const solidAt = (x, y, z) => {
    const w = world();
    if (!w) return false;
    return !!w.occludesAt(Math.floor(x), Math.floor(y), Math.floor(z));
  };
  const groundAt = (x, z) => {
    const w = world();
    if (!w) return null;
    const y = w.topSolid(Math.floor(x), Math.floor(z));
    return y == null ? null : y + 1;
  };
  const blocked = (x, y, z) => {
    for (const dx of [-HALF, HALF]) {
      for (const dz of [-HALF, HALF]) {
        for (const dy of [0.08, HEIGHT - 0.08]) {
          if (solidAt(x + dx, y + dy, z + dz)) return true;
        }
      }
    }
    return false;
  };

  const onKey = (e, down) => {
    if (!alive || isTyping(e.target)) return;
    const k = e.code;
    if (/^(KeyW|KeyA|KeyS|KeyD|Space|ShiftLeft|ShiftRight|ArrowUp|ArrowDown|ArrowLeft|ArrowRight)$/.test(k)) {
      e.preventDefault();
      if (down) keys.add(k); else keys.delete(k);
    }
  };
  const kd = (e) => onKey(e, true);
  const ku = (e) => onKey(e, false);
  const blur = () => keys.clear();
  win.addEventListener('keydown', kd);
  win.addEventListener('keyup', ku);
  win.addEventListener('blur', blur);

  const step = (dt) => {
    const c = charRef.current;
    if (!c || !Array.isArray(c.pos)) return;
    const cam = camRef.current || (camRef.current = { az: 0, el: 0.3, dist: 10 });
    if (keys.has('ArrowLeft')) cam.az += 1.9 * dt;
    if (keys.has('ArrowRight')) cam.az -= 1.9 * dt;
    if (keys.has('ArrowUp')) cam.el = Math.min(1.25, cam.el + 1.3 * dt);
    if (keys.has('ArrowDown')) cam.el = Math.max(-1.25, cam.el - 1.3 * dt);

    const f = (keys.has('KeyW') ? 1 : 0) - (keys.has('KeyS') ? 1 : 0);
    const s = (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0);
    state.sprint = keys.has('ShiftLeft') || keys.has('ShiftRight');
    const speed = state.sprint ? SPRINT : WALK;

    /* 摄像机在角色后方，朝角色看；W 沿镜头正前方走，右手边是 (cos az, -sin az)。 */
    const fx = -Math.sin(cam.az), fz = -Math.cos(cam.az);
    const rx = Math.cos(cam.az), rz = -Math.sin(cam.az);
    let mx = fx * f + rx * s;
    let mz = fz * f + rz * s;
    const len = Math.hypot(mx, mz);
    if (len > 1e-4) {
      mx /= len; mz /= len;
      c.yaw = Math.atan2(-mx, -mz);
    }

    const pos = c.pos;
    const ox = pos[0], oz = pos[2];
    if (len > 1e-4) {
      const dx = mx * speed * dt, dz = mz * speed * dt;
      if (!blocked(ox + dx, pos[1], oz)) pos[0] = ox + dx;
      if (!blocked(pos[0], pos[1], oz + dz)) pos[2] = oz + dz;
    }

    const ground = groundAt(pos[0], pos[2]);
    if (ground != null && pos[1] <= ground + 0.06 && state.vy <= 0) {
      pos[1] = ground;
      state.vy = 0;
      state.grounded = true;
    } else {
      state.grounded = false;
    }
    if (keys.has('Space') && state.grounded) {
      state.vy = JUMP;
      state.grounded = false;
    }
    /* 没有世界时不跑重力，旧页未载入存档时仍能先用键盘走动。 */
    if (world()) {
      state.vy -= GRAVITY * dt;
      if (state.vy < -45) state.vy = -45;
      pos[1] += state.vy * dt;
      const floor = groundAt(pos[0], pos[2]);
      if (floor != null && pos[1] < floor && state.vy <= 0) {
        pos[1] = floor;
        state.vy = 0;
        state.grounded = true;
      }
      /* 头顶撞到方块时把上升速度截掉，别穿进天花板。 */
      if (state.vy > 0 && blocked(pos[0], pos[1], pos[2])) {
        pos[1] -= state.vy * dt;
        state.vy = 0;
      }
    }
    state.ticks++;
  };

  const timer = win.setInterval(() => {
    if (!alive) return;
    const now = performance.now();
    const dt = Math.min(0.2, (now - last) / 1000 || TICK);
    last = now;
    acc += dt;
    let guard = 0;
    while (acc >= TICK && guard++ < 4) { step(TICK); acc -= TICK; }
  }, 50);

  return {
    keys,
    state,
    step,
    tick: step,
    dispose() {
      alive = false;
      win.clearInterval(timer);
      win.removeEventListener('keydown', kd);
      win.removeEventListener('keyup', ku);
      win.removeEventListener('blur', blur);
      keys.clear();
    },
  };
}
