/* 操控者输入 → PlayerBody：把键位接到 20 Hz 的固定 tick 上。
 * 键位照原版默认：WASD 移动、空格跳、Shift 潜行、Ctrl 疾跑（原版是双击 W 或 Ctrl）。
 * 朝向：相机在角色 +（sin az, cos az）方向，所以「向前」= 从相机指向角色 = yaw = -az。 */
//    GitHub@StarsailsClover
import { PlayerBody } from './motion.js';

const KEY_FORWARD = 'KeyW';
const KEY_BACK = 'KeyS';
const KEY_LEFT = 'KeyA';
const KEY_RIGHT = 'KeyD';
const KEY_JUMP = 'Space';
const KEY_SNEAK = 'ShiftLeft';
const KEY_SPRINT = 'ControlLeft';
const TICK_MS = 50;                 // 20 tick/s
const MAX_CATCHUP = 4;              // 掉帧后最多补 4 tick，别让角色瞬移

export function attachPlayerController({ scene, charRef, camRef, window: win = globalThis }) {
  const body = new PlayerBody({
    pos: (charRef.current?.pos || [0.5, 64, 0.5]).slice(),
    yaw: 0,
  });
  const keys = new Set();
  let digging = false;
  let jumpLatch = false;
  let disposed = false;

  const world = {
    solid: (x, y, z) => {
      const w = scene.world;
      if (!w) return false;
      const name = w.blockNameAtWorld(x, y, z);
      if (!name) return false;
      return w.occludesAt ? w.occludesAt(x, y, z) : w.occludes(name);
    },
    /* 还没有方块摩擦表，先按 Block.getFriction 的默认值 0.6 */
    friction: () => 0.6,
  };

  const onKeyDown = (e) => {
    keys.add(e.code);
    if (e.code === KEY_JUMP) jumpLatch = true;
    if ([KEY_FORWARD, KEY_BACK, KEY_LEFT, KEY_RIGHT, KEY_JUMP, KEY_SNEAK, KEY_SPRINT].includes(e.code)) e.preventDefault();
  };
  const onKeyUp = (e) => keys.delete(e.code);
  const onBlur = () => { keys.clear(); digging = false; scene.digCancel?.(); };
  /* 左键按住挖：pointerdown 开始，pointerup / 移出窗口取消。
   * 目标沿用原版规则——视线方块变了就重来（destroyDelay 也重来）。 */
  const canvas = scene.canvas;
  const onDown = (e) => { if (e.button === 0) digging = true; };
  const onUp = (e) => { if (e.button === 0) { digging = false; scene.digCancel?.(); } };
  canvas?.addEventListener('pointerdown', onDown);
  win.addEventListener('pointerup', onUp);
  win.addEventListener('keydown', onKeyDown);
  win.addEventListener('keyup', onKeyUp);
  win.addEventListener('blur', onBlur);

  const forward = () => (keys.has(KEY_FORWARD) ? 1 : 0) - (keys.has(KEY_BACK) ? 1 : 0);
  const strafe = () => (keys.has(KEY_RIGHT) ? 1 : 0) - (keys.has(KEY_LEFT) ? 1 : 0);

  const step = () => {
    if (disposed || !scene.world) return;
    /* 视线：玩家眼睛 + 相机朝向（轨道机位只是绕着看，视线方向就是相机的正前方） */
    const cp = charRef.current?.pos || [0, 0, 0];
    const az = camRef.current?.az || 0, el = camRef.current?.el || 0;
    const eye = [cp[0], cp[1] + 1.62, cp[2]];
    const ce = Math.cos(el);
    const dir = [-Math.sin(az) * ce, -Math.sin(el), -Math.cos(az) * ce];
    const dl = Math.hypot(...dir) || 1;
    if (digging) {
      const hit = scene.pickFrom(eye, dir.map((v) => v / dl), 4.5);
      const cur = scene.dig;
      if (!hit) scene.digCancel?.();
      else if (!cur || cur.block[0] !== hit.block[0] || cur.block[1] !== hit.block[1] || cur.block[2] !== hit.block[2]) {
        scene.digStart(eye, dir.map((v) => v / dl), 4.5);
      } else scene.digTick();
    }
    /* 朝向：相机 az 是弧度，向前 = -az */
    body.yaw = (-(camRef.current?.az || 0) * 180) / Math.PI;
    body.tick({
      forward: forward(),
      strafe: strafe(),
      jump: jumpLatch,
      sneak: keys.has(KEY_SNEAK),
      sprint: keys.has(KEY_SPRINT),
    }, world);
    jumpLatch = false;
    if (charRef.current) {
      charRef.current.pos = body.pos.slice();
      charRef.current.yaw = (body.yaw * Math.PI) / 180;
    }
  };

  let acc = 0;
  let last = performance.now();
  const timer = win.setInterval(() => {
    const now = performance.now();
    acc += now - last;
    last = now;
    let n = 0;
    while (acc >= TICK_MS && n < MAX_CATCHUP) { step(); acc -= TICK_MS; n++; }
    if (n === MAX_CATCHUP) acc = 0;
  }, TICK_MS);

  return {
    body,
    dispose() {
      disposed = true;
      win.clearInterval(timer);
      win.removeEventListener('keydown', onKeyDown);
      win.removeEventListener('keyup', onKeyUp);
      win.removeEventListener('blur', onBlur);
      win.removeEventListener('pointerup', onUp);
      canvas?.removeEventListener('pointerdown', onDown);
    },
  };
}
