/* 操控者控制器：把键盘/鼠标接到 20 Hz 的 PlayerBody 上，并驱动挖掘、放置、攻击、拾取。
 *
 * 键位照 26.4 的默认键位（`Options`）：
 *   W/A/S/D 移动、Space 跳、Shift 潜行、Ctrl 疾跑（双击 W 也进疾跑）
 *   1..9 选快捷栏、滚轮切格、鼠标左键挖/打、右键放置/使用、Q 丢出
 * 视角：`?play=1` 下点画面锁指针，鼠标移动转镜头（`MouseHandler`），Esc 退出。
 *
 * 运动本身全部走 motion.js 的 PlayerBody（逐条移植的 travelInAir / move），
 * 这里只负责「按键 → Input」「世界 → 碰撞查询」「点击 → 游戏模式动作」。
 */
//    GitHub@StarsailsClover

import { PlayerBody, PHYS } from './motion.js';
import {
  REACH_BLOCK, REACH_ENTITY, placeBlock, pickEntity, attackAmount, attackStrength,
  knockbackVector, dropOfBlock, toggleOpenable,
} from './interact.js';
import { attackCooldownTicks, attackDamage } from './items.js';

const SENS = 0.0024;            /* 弧度/像素，约等于原版默认灵敏度的手感 */
const PLAY_DIST = 4.0;         /* 第三人称机位距离 */
const PLACE_DELAY = 4;         /* MultiPlayerGameMode.rightClickDelay */
const PICKUP_DELAY = 10;       /* ItemEntity.PICKUP_DELAY */
const DOUBLE_TAP = 280;        /* 双击 W 进疾跑的时间窗（ms） */

function isTyping(el) {
  if (!el) return false;
  const tag = (el.tagName || '').toLowerCase();
  return tag === 'input' || tag === 'textarea' || tag === 'select' || el.isContentEditable;
}

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/* 镜头 az → 角色模型 yaw。模型空间 0 面向 +z，镜头正前方是 (−sin az, −cos az)，
 * 所以必须加 π：π−az 会把 x 分量翻反，az≠0 时角色朝反方向迈步。 */
export function playerYawForCamera(az) { return Math.PI + az; }

export function attachPlayerController({ scene, charRef, camRef, inv, window: win = window, canvas = null, onChange = null }) {
  if (!scene || !charRef || !win) throw new Error('attachPlayerController: missing scene/char/window');
  if (!camRef) camRef = { current: { az: 0, el: 0.3, dist: PLAY_DIST } };

  const start = Array.isArray(charRef.current?.pos) ? charRef.current.pos.slice() : [0, 64, 0];
  const body = new PlayerBody({ pos: start, yaw: 0 });
  /* 第一次落地前先把脚放到地面上，别让开场从半空掉下来 */
  if (scene.world) {
    const gy = scene.world.topSolid(Math.floor(start[0]), Math.floor(start[2]));
    if (gy != null && start[1] > gy + 1.2) body.pos[1] = gy + 1;
  }
  if (camRef.current) camRef.current.dist = PLAY_DIST;

  const keys = new Set();
  const state = {
    sneaking: false, sprinting: false, sprintLatch: false,
    swing: 0, swingT: 0, ticks: 0, eye: PHYS.eye,
    breakTicks: 0, placeTicks: 0, attackTicker: 99, lastW: -1e9,
    digKey: '',
  };
  let alive = true, last = 0, acc = 0;
  /* 背包/容器打开时暂停操控：原版这时玩家不动，鼠标也不转视角 */
  let paused = false;
  /* 区块是流式加载的：在脚下那块地没进 world 之前不跑物理，否则会直接穿进地形 */
  let spawned = false;
  let mouseL = false, mouseR = false;
  const pending = [];               /* 拾取延迟队列：[ticksLeft, id, count] */

  const world = () => scene.world || null;
  /* motion.js 要的碰撞口径：整块实心 / 脚下摩擦 */
  const phys = {
    solid: (x, y, z) => !!world()?.occludesAt(Math.floor(x), Math.floor(y), Math.floor(z)),
    friction: (x, y, z) => (world()?.friction ? world().friction(Math.floor(x), Math.floor(y), Math.floor(z)) : 0.6),
    fluidAt: (x, y, z) => (world()?.fluidAt ? world().fluidAt(Math.floor(x), Math.floor(y), Math.floor(z)) : null),
    climbable: (x, y, z) => (world()?.climbable ? world().climbable(Math.floor(x), Math.floor(y), Math.floor(z)) : null),
  };

  const lookRay = () => {
    const cam = camRef.current;
    const eye = [body.pos[0], body.pos[1] + state.eye, body.pos[2]];
    const ce = Math.cos(cam.el);
    const dir = [-Math.sin(cam.az) * ce, -Math.sin(cam.el), -Math.cos(cam.az) * ce];
    return { origin: eye, dir };
  };

  const notify = () => { if (onChange) onChange(inv, state); };

  /* ── 输入 ───────────────────────────────────────────── */

  const onKey = (e, down) => {
    if (!alive || isTyping(e.target)) return;
    const k = e.code;
    if (k === 'KeyW' && down) {
      const now = performance.now();
      if (now - state.lastW < DOUBLE_TAP) state.sprintLatch = true;
      state.lastW = now;
    }
    if (k === 'KeyQ' && down) {
      const d = inv.dropSelected(true);
      if (d) notify();
      return;
    }
    if (/^Digit[1-9]$/.test(k) && down) {
      inv.select(Number(k.slice(5)) - 1);
      notify();
      return;
    }
    const tracked = /^(KeyW|KeyA|KeyS|KeyD|Space|ShiftLeft|ShiftRight|ControlLeft|ControlRight)$/.test(k);
    if (tracked && paused) { e.preventDefault(); return; }
    if (tracked) {
      e.preventDefault();
      if (down) keys.add(k); else keys.delete(k);
      if (!down && (k === 'KeyW' || k === 'ControlLeft' || k === 'ControlRight')) state.sprintLatch = false;
    }
  };
  const kd = (e) => onKey(e, true);
  const ku = (e) => onKey(e, false);
  const blur = () => { keys.clear(); mouseL = mouseR = false; };
  win.addEventListener('keydown', kd);
  win.addEventListener('keyup', ku);
  win.addEventListener('blur', blur);

  const onMouseMove = (e) => {
    if (!alive || paused || document.pointerLockElement !== canvas) return;
    const cam = camRef.current;
    cam.az -= e.movementX * SENS;
    cam.el = clamp(cam.el + e.movementY * SENS, -1.45, 1.45);
  };
  const onWheel = (e) => {
    if (!alive || paused) return;
    if (document.pointerLockElement !== canvas) return;
    e.preventDefault();
    inv.scroll(e.deltaY);
    notify();
  };
  const onDown = (e) => {
    if (!alive || paused) return;
    /* 点面板/快捷栏不触发游戏动作；点画面先锁指针，这一下照样算动作（原版也是点一下就挥） */
    if (e.target && e.target.closest && e.target.closest('aside, .panel, .hotbar, input, button, select, textarea')) return;
    if (canvas && document.pointerLockElement !== canvas) canvas.requestPointerLock?.();
    if (e.button === 0) { mouseL = true; state.breakTicks = 0; }
    if (e.button === 2) { mouseR = true; state.placeTicks = 0; }
  };
  const onUp = (e) => {
    if (!alive) return;
    if (e.button === 0) { mouseL = false; scene.digCancel?.(); }
    if (e.button === 2) mouseR = false;
  };
  const onCtx = (e) => { if (canvas && document.pointerLockElement === canvas) e.preventDefault(); };

  win.addEventListener('mousemove', onMouseMove);
  win.addEventListener('mousedown', onDown);
  win.addEventListener('mouseup', onUp);
  win.addEventListener('contextmenu', onCtx);
  if (canvas) canvas.addEventListener('wheel', onWheel, { passive: false });

  /* ── 动作 ───────────────────────────────────────────── */

  const doAttack = () => {
    const { origin, dir } = lookRay();
    const hit = world() ? scene.pickFrom(origin, dir, REACH_ENTITY) : null;
    const blockDist = hit ? hit.t : Infinity;
    const target = pickEntity(scene.mobs, origin, dir, { reach: REACH_ENTITY, blockDist });
    if (!target) return false;
    if (state.attackTicker < attackCooldownTicks(inv.heldId)) return true;
    const cd = attackCooldownTicks(inv.heldId);
    const scale = attackStrength(state.attackTicker, cd);
    const dmg = attackAmount(attackDamage(inv.heldId), scale);
    scene.hit?.(target.index, dmg);
    const kb = knockbackVector(body.pos, [target.mob.x, target.mob.y, target.mob.z]);
    if (target.mob.brain) target.mob.brain.vx = kb[0];
    if (target.mob.brain && 'vz' in target.mob.brain) target.mob.brain.vz = kb[2];
    state.attackTicker = 0;
    startSwing();
    return true;
  };

  const doDig = (first) => {
    const { origin, dir } = lookRay();
    if (first) {
      const d = scene.digStart(origin, dir, REACH_BLOCK);
      if (!d) return false;
      state.digKey = d.block.join(',');
      startSwing();
    } else {
      const r = scene.digTick();
      if (!r) return false;
      if (r.broken) {
        /* 原版是掉 ItemEntity；视觉实体归实体线，这里先把掉落直接进背包，
         * 但保留 10 tick 的拾取延迟，手感一致。 */
        const drop = dropOfBlock(r.name);
        if (drop) pending.push({ left: PICKUP_DELAY, id: drop, count: 1 });
        startSwing();
      }
    }
    return true;
  };

  const doUse = () => {
    const { origin, dir } = lookRay();
    const hit = scene.pickFrom(origin, dir, REACH_BLOCK);
    if (!hit) return false;
    /* 原版右键先走 Block.use：门/活板门/栅栏门开合；潜行时才跳过交互去放置 */
    if (!state.sneaking && toggleOpenable(world(), hit.block)) { startSwing(); return true; }
    const id = inv.heldId;
    const placed = placeBlock(scene, world(), body.pos, hit, id, { sneaking: state.sneaking, look: dir });
    if (!placed) return false;
    if (inv.consumeSelected(1)) notify();
    startSwing();
    return true;
  };

  const startSwing = () => { state.swing = 0; state.swingT = 6; };

  /* ── tick ───────────────────────────────────────────── */

  const step = () => {
    const c = charRef.current;
    if (!c) return;
    const cam = camRef.current;

    /* 落地：等脚下区块到齐，再把角色放到地表。放好之前物理一 tick 都不跑。 */
    if (!spawned) {
      const w = world();
      if (!w) { c.pos = body.pos.slice(); return; }
      const gy = w.topSolid(Math.floor(body.pos[0]), Math.floor(body.pos[2]));
      if (gy == null) { c.pos = body.pos.slice(); return; }
      body.pos[1] = gy + 1;
      body.vel = [0, 0, 0];
      spawned = true;
    }
    /* 已经陷进方块里（例如载入后地形改了）：抬到地表，别一直窒息在里面 */
    {
      const w = world();
      if (w && w.occludesAt(Math.floor(body.pos[0]), Math.floor(body.pos[1] + 0.2), Math.floor(body.pos[2]))) {
        const gy = w.topSolid(Math.floor(body.pos[0]), Math.floor(body.pos[2]));
        if (gy != null) { body.pos[1] = gy + 1; body.vel[1] = 0; }
      }
    }

    const f = paused ? 0 : (keys.has('KeyW') ? 1 : 0) - (keys.has('KeyS') ? 1 : 0);
    const s = paused ? 0 : (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0);
    const sneak = !paused && (keys.has('ShiftLeft') || keys.has('ShiftRight'));
    const sprintKey = !paused && (keys.has('ControlLeft') || keys.has('ControlRight') || state.sprintLatch);
    const sprint = sprintKey && f > 0 && !sneak;
    state.sneaking = sneak;
    state.sprinting = sprint;

    /* 原版玩家的身体朝向跟着镜头（不是跟着移动方向）：横着走是身体正对前方侧移。
     * motion 的 yaw 约定是「前 = (sinθ, −cosθ)」，镜头正前方 = (−sin az, −cos az)，
     * 所以 θ = −az；场景里的 charYaw 用 az 本身（0 面向 −z）。 */
    body.yaw = (-cam.az * 180) / Math.PI;
    /* 场景里的 charYaw 是模型空间口径（0 = 朝 +z）；镜头正前方是
     * (−sin az, −cos az)，要让角色背对镜头、朝镜头看的方向走，yaw 必须是
     * π + az。π − az 会把 x 分量翻反，az≠0 时角色朝反方向迈步（前后/左右都反）。 */
    c.yaw = playerYawForCamera(cam.az);

    body.tick({
      forward: f, strafe: s, jump: keys.has('Space'), sneak, sprint,
      lookY: -Math.sin(cam.el),
    }, phys);
    /* 眼高：潜行 1.27、游泳 0.4，由 body 按本 tick 的姿态给出（Entity.getEyeHeight） */
    state.eye = body.eyeHeight;
    state.swimming = body.swimming;
    state.inWater = body.fluid ? body.fluid.water > 0 : false;
    c.pos = body.pos.slice();
    c.eye = state.eye;

    /* 攻击冷却 / 挥臂 / 右键节奏 */
    if (state.attackTicker < 999) state.attackTicker++;
    if (state.swingT > 0) { state.swing++; state.swingT--; }
    if (!paused && mouseL) {
      if (!doAttack()) doDig(state.breakTicks++ === 0);
    }
    if (!paused && mouseR) {
      if (state.placeTicks % PLACE_DELAY === 0) doUse();
      state.placeTicks++;
    }
    /* 拾取延迟 */
    for (let i = pending.length - 1; i >= 0; i--) {
      const p = pending[i];
      if (--p.left <= 0) {
        inv.add(p.id, p.count);
        pending.splice(i, 1);
        notify();
      }
    }
    state.ticks++;
  };

  const timer = win.setInterval(() => {
    if (!alive) return;
    const now = performance.now();
    const dt = Math.min(0.25, (now - last) / 1000 || 0.05);
    last = now;
    acc += dt;
    let guard = 0;
    while (acc >= 0.05 && guard++ < 5) { step(); acc -= 0.05; }
  }, 50);

  /* 走路姿态：腿/臂摆动。原版 `Player` 的 limbSwing 由移动距离推进（0.6662×距离），
   * 这里用同一口径：phase += speed × dt，幅度随速度。 */
  const walkPose = (base) => {
    if (!base) return base;
    const sp = Math.hypot(body.vel[0], body.vel[2]) * 20;      /* 格/秒近似 */
    const moving = sp > 0.15 && body.onGround;
    const amp = Math.min(1, sp / 4.3) * 0.85;
    const t = state.ticks;
    const swing = Math.sin(t * 0.9) * amp;
    const p = { ...base };
    const copy = (k) => ({ ...(base[k] || {}) });
    if (p.rleg) p.rleg = { ...copy('rleg'), rx: (base.rleg?.rx || 0) + swing };
    if (p.lleg) p.lleg = { ...copy('lleg'), rx: (base.lleg?.rx || 0) - swing };
    if (p.rarm) p.rarm = { ...copy('rarm'), rx: (base.rarm?.rx || 0) - swing * 0.9 };
    if (p.larm) p.larm = { ...copy('larm'), rx: (base.larm?.rx || 0) + swing * 0.9 };
    if (p.body) p.body = { ...copy('body'), ty: (base.body?.ty || 0) + Math.abs(Math.sin(t * 0.9)) * 0.03 * amp };
    /* 头跟着镜头俯仰：站定/走路都用同一份，别让角色一直平视 */
    if (p.head) {
      const el = Math.max(-0.9, Math.min(0.9, camRef.current.el));
      p.head = { ...(base.head || {}), ...p.head, rx: (p.head.rx || 0) + el };
    }
    /* 挥臂：6 tick 的余弦弧线盖掉右臂 */
    if (state.swingT > 0 && p.rarm) {
      const k = 1 - state.swingT / 6;
      p.rarm = { ...p.rarm, rx: (p.rarm.rx || 0) - Math.sin(k * Math.PI) * 1.9 };
    }
    return p;
  };

  return {
    keys, state, body, inventory: inv, walkPose,
    step,
    tick: step,
    setPaused(v) {
      paused = !!v;
      if (paused) { keys.clear(); mouseL = false; mouseR = false; scene.digCancel?.(); }
    },
    get paused() { return paused; },
    /* 无头验证用：直接喂一次输入，绕开键盘 */
    setKey(code, down) { if (down) keys.add(code); else keys.delete(code); },
    select(i) { inv.select(i); notify(); return inv.selected; },
    scroll(d) { inv.scroll(d); notify(); return inv.selected; },
    look(az, el) { camRef.current.az = az; camRef.current.el = el; },
    attack: doAttack,
    dig: doDig,
    use: doUse,
    press(button, down) { if (button === 0) { mouseL = down; state.breakTicks = 0; } else if (button === 2) { mouseR = down; state.placeTicks = 0; } },
    pending,
    dispose() {
      alive = false;
      win.clearInterval(timer);
      win.removeEventListener('keydown', kd);
      win.removeEventListener('keyup', ku);
      win.removeEventListener('blur', blur);
      win.removeEventListener('mousemove', onMouseMove);
      win.removeEventListener('mousedown', onDown);
      win.removeEventListener('mouseup', onUp);
      win.removeEventListener('contextmenu', onCtx);
      if (canvas) canvas.removeEventListener('wheel', onWheel);
      keys.clear();
    },
  };
}
