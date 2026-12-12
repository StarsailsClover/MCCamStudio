/* MCCamStudio · World —— 浏览器里的 Minecraft 场景 / 动画工作台 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
//    GitHub@StarsailsClover
import { mobBones } from './world/mobs.js';
import { setBlock } from './world/props.js';
import { WorldScene } from './world/scene.js';
import { probe, wantedBackend, rememberBackend } from './world/backends/index.js';
import { decodeSkin, holeCount } from './lib/skin.js';
import { clipCamera } from './world/cameraClip.js';
import { paintFaceBase } from './lib/face.js';
import { encodeCanvas } from './lib/encode.js';
import { idlePose } from './lib/pose.js';
import { applyTrack, evaluateTrack, alignToLoops } from './lib/timeline.js';
import { blendPose, blendFace, transitionWeight } from './lib/transition.js';
import { ACTION_BY_ID, ACTION_OPTIONS } from './lib/actions.js';
import { TRACK_TIERS, tierById, isTier } from './lib/trackTiers.js';
import { trackVideo, loadEngine, mediaPipeInfer, sampleVideo, canSeek, seekOnce, probeDuration } from './lib/videoTrack.js';
import { poseFromLandmarks } from './lib/poseTrack.js';
import {
  EDIT_BONES, EDIT_AXES, BEND_BONES, FACE_CHANNELS, EXPR_PRESETS, cloneTrack, setChannel, setFace,
  insertKey, moveKey, moveKeys, removeKeys, scaleKeys, setMeta, toFile, fromFile, setEase,
  copyRange, pasteClip, mirrorTime, mirrorLR, cutRange, insertTime,
} from './lib/editor.js';
import { EASE_MODES } from './lib/timeline.js';
import { parseBVH, retarget } from './lib/bvh.js';
import { createHistory, record, endGesture, undo, redo, canUndo, canRedo } from './lib/history.js';
import { readLibrary, writeLibrary, addEntry, dropEntry, findEntry, entryLabel } from './lib/library.js';
import { blinkAt } from './lib/blink.js';
import { speakPitch, bakeSpeak } from './lib/speak.js';
import { findOnsets, speakFromOnsets } from './lib/voice.js';
import { gazeAt } from './lib/gaze.js';
import { attachPlayerController } from './world/controller.js';
import { defaultInventory } from './world/inventory.js';
import Hotbar from './world/Hotbar.jsx';
import InventoryScreen from './world/InventoryScreen.jsx';
import AtlasPicker from './components/AtlasPicker.jsx';
import { ghostTimes, ONION_PARTS, partsOf, ONION_STEPS_FRAMES, ONION_DEFAULT_FRAMES, onionStepSec } from './lib/onion.js';
import {
  channelsOf, channelsOfBone, sampleChannel, fitRange, normalizeSeries, handleAt,
  setTangent, clearTangent, offsetChannel,
  keyValue as keyValueOf,
  AXIS_COLOR, AXIS_NAME, BONE_NAME,
  HANDLE_FRAC, HANDLE_MIN,
} from './lib/curve.js';

const W = 1280, H = 960;
const DEFAULT_REGIONS = ['r.0.0', 'r.0.-1', 'r.-1.0'];

/* 曲线按钮的提示：点明「到下一帧」，否则很容易被读成「到达这一帧」
 * ——那样一来 in/out 的得失就被理解反了 */
const EASE_HINT = {
  smooth: '两端都缓（默认，这套动作一直是这条曲线）',
  linear: '匀速，机械感；走路、转盘、指针用这个',
  in: '起步慢、越走越快（发力那一侧）',
  out: '起步快、越走越慢（刹车、收势）',
  hold: '这一帧定格，到下一帧才跳变（MC 式硬切）',
  spline: '样条：按前后帧算切线。切开一段不变形，允许过冲（甩尾）',
};

export default function App() {
  const canvasRef = useRef(null);
  const sceneRef = useRef(null);
  /* 相机初值就是「载入世界之后」那一套：现在首屏不自动拉地形，
   * 但角色已经站在那儿了，初值再给个远景会显得它很远很小 */
  const camRef = useRef({ az: 0.75, el: 0.20, dist: 5.6 });
  const padRef = useRef(null);
  const [digPct, setDigPct] = useState(0);
  const charRef = useRef({ pos: [0.5, 64, 0.5], yaw: 0.45 });
  /* ?play=1：操控者模式。物品栏和热键状态挂在 ref 里，渲染循环和控制器共用 */
  const playMode = new URLSearchParams(location.search).get('play') === '1';
  const invRef = useRef(null);
  if (!invRef.current) {
    const sp = new URLSearchParams(location.search);
    invRef.current = defaultInventory({ creative: sp.get('creative') === '1' });
  }
  const [hbVersion, setHbVersion] = useState(0);
  const [hbSel, setHbSel] = useState(0);
  const [invOpen, setInvOpen] = useState(false);
  const skinPixelsRef = useRef(null);
  const fovRef = useRef({ mod: 1, value: 0.9, last: 0 });
  /* F5：1 第三人称背后 → 2 第三人称正面 → 0 第一人称 → 1（Camera.setup 的循环） */
  const camModeRef = useRef(1);
  const secRef = useRef(6);
  /* 无头取片用 __cam/__char 钉住的机位： reload 不许把它按回默认机位 */
  const pinRef = useRef({ cam: false, char: false });
  /* 预览时钟：暂停时姿势定格，拖动播放头能停在任意一帧。
   * 导出不走它 —— renderMp4 自己从 0 推进，和预览互不干扰。 */
  const clockRef = useRef({ t: 0, playing: true });
  const durRef = useRef(4);
  const radiusRef = useRef(4);
  const playerRef = useRef(new URLSearchParams(location.search).get('skin') || 'character');

  const [stats, setStats] = useState(null);
  /* 渲染器起来了 = 可以导出。以前导出的开关挂在 stats 上，而 stats 只有载入世界
   * 才会填 —— 于是「站在摄影棚地面上导出角色」这条唯一不需要世界的用法被禁掉了。 */
  const [ready, setReady] = useState(false);
  const [status, setStatus] = useState('未载入');
  const [radius, setRadiusState] = useState(4);
  const [player, setPlayerState] = useState('character');
  const [seconds, setSeconds] = useState(6);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  /* 传送到指定坐标：世界页看不到远处的楼梯朝向，靠它把相机挪过去 */
  const [tp, setTp] = useState({ x: 0, y: 70, z: 0 });
  /* 粘贴结构：存档里没有楼梯，靠这一步把带属性的方块摆进世界做真实验证 */
  const [pasteName, setPasteName] = useState('plains_house');
  const [pasteYaw, setPasteYaw] = useState(0);
  const [head, setHead] = useState(0.08);
  const [dayCycle, setDayCycle] = useState(false);
  const [hour, setHour] = useState(() => {
    const q = new URLSearchParams(location.search);
    /* Number(null) 是 0 而不是 NaN —— 没带参数时不能拿它去算，否则默认掉进午夜，
     * 打开页面一片黑。显式判 null，再退回默认的 9.5 时。 */
    const raw = q.get('time') ?? q.get('hour');
    const h = raw == null ? NaN : Number(raw);
    return Number.isFinite(h) ? Math.max(0, Math.min(24, h)) : 9.5;
  });
  const [faceOn, setFaceOn] = useState(true);
  const [action, setAction] = useState('idle');
  /* 自定义轨道：非空时 'custom' 这一项才可用。ref 给渲染循环读，state 给 UI 读 */
  const [custom, setCustom] = useState(null);
  const customRef = useRef(null);
  /* 本地动作库：localStorage 在隐私模式/被禁时 setItem 会抛，拿到 null 就当没有库，
   * 页面照常能开 —— 动画工具的第一职责是能打开。 */
  const libStore = (() => { try { return window.localStorage; } catch { return null; } })();
  const [lib, setLib] = useState(() => readLibrary(libStore));
  const [libName, setLibName] = useState('');
  const [libPick, setLibPick] = useState('');
  const libRef = useRef({ lib: [], pick: '' });
  const [selKey, setSelKey] = useState(0);
  /* 曲线视图看哪个通道。存 id（'head.rx'），换轨道后如果这个通道没了就退回第一个 */
  const [curveCh, setCurveCh] = useState('');
  /* 总览：同一根骨骼的所有活通道一起画，各轴按自己的值域归一。
   * 单通道看「形状」，总览看「哪条是平的」 —— 两条都是调动作时真的会问的问题 */
  const [curveAll, setCurveAll] = useState(false);
  /* 框选：一批帧一起抬压。时间轴上的多选是「帧」，曲线上的多选是「点」——
   * 曲线里通常是想「这一段整体抬起来」，所以框出来的值要能一起动 */
  const [curveSel, setCurveSel] = useState([]);
  /* state 是给渲染用的；调试钩子挂在 ref 上，否则拿到的是第一次渲染那个空数组
   * （`__curveSel` 第一版就是这么一直返回 []，功能其实好的） */
  const curveSelRef = useRef([]);
  const putCurveSel = (v) => { curveSelRef.current = v; setCurveSel(v); };
  const [curveBox, setCurveBox] = useState(null);
  /* 同步副本：pointerup 有可能赶在最后一次 setCurveBox 之前，
   * 那时 state 里还是上一个矩形，框会「小一格」（丢帧） */
  const curveBoxRef = useRef(null);
  const putCurveBox = (b) => { curveBoxRef.current = b; setCurveBox(b); };
  const [curveW, setCurveW] = useState(0);
  /* 值/切线的输入框：打字时不回写 state，否则每敲一个字符就被覆盖一次 */
  const [curveDraft, setCurveDraft] = useState({ v: '', m: '' });
  const curveTypingRef = useRef(false);
  /* 多选的额外成员（不含 selKey 本身）。selKey 永远是「主动帧」：
   * 下面的属性面板、单帧滑杆都只认它，批量操作认整个组。 */
  const [selExtra, setSelExtra] = useState([]);
  const selAll = [selKey, ...selExtra].filter((i, n, a) => a.indexOf(i) === n);
  /* 撤销栈放 ref（渲染循环不该为它重跑），另用一个空 state 当「脏标记」
   * 逼按钮刷新 —— 值本身没人读，只靠 setState 触发重渲染 */
  const histRef = useRef(createHistory());
  const [, setHistN] = useState(0);
  /* 导出机位：默认沿用成片运镜（绕圈拉近），勾上就用预览机位原样不动 */
  const [pinCam, setPinCam] = useState(false);
  /* 60 fps 导出：机位运动在 30 fps 下会顿（一圈 5 s 就是 150 个采样）。
   * 码率跟着抬：同样的量化参数下，帧多一倍不等于每帧便宜一半 */
  const [expFps, setExpFps] = useState(30);
  const fpsRef = useRef(30);
  const pinCamRef = useRef(false);
  /* 视频动作追踪：忙碌时的提示文案 / 失败信息 / 左右镜像 */
  const [vidBusy, setVidBusy] = useState(null);
  const vidAbortRef = useRef(null);
  const exportAbortRef = useRef(null);
  const [vidErr, setVidErr] = useState('');
  const [vidMirror, setVidMirror] = useState(false);
  const vidMirrorRef = useRef(false);
  /* 追踪精度档：lite 默认。存在 localStorage 里 —— 换过一次档的人
   * 不该每次开页面都回到 lite */
  const [vidTier, setVidTier] = useState(() => {
    try { const v = localStorage.getItem('mccam.trackTier'); return isTier(v) ? v : 'lite'; } catch { return 'lite'; }
  });
  const vidTierRef = useRef(vidTier);
  const pickTier = (id) => {
    vidTierRef.current = id;
    setVidTier(id);
    try { localStorage.setItem('mccam.trackTier', id); } catch { /* 无痕模式 */ }
    setStatus(`追踪精度：${tierById(id).label} —— ${tierById(id).note}`);
  };
  const vidRef = useRef(null);
  const [playing, setPlaying] = useState(true);
  const [playhead, setPlayhead] = useState(0);
  /* 说话：不靠嘴形，靠上下点头（Blockbuster 那一代工具的通行做法）。
   * 可叠加在任何动作上，和 idle 呼吸同一条路子；想进成片再「烘成关键帧」 */
  const [speakOn, setSpeakOn] = useState(false);
  const [speakAmt, setSpeakAmt] = useState(0.1);
  const speakRef = useRef(false);
  const speakAmtRef = useRef(0.1);
  /* 有语音就用语音的音节，没有就用节拍合成：前者对得上画面里的台词，
   * 后者在没有音轨时也能让角色「动起来像在说话」 */
  const [voice, setVoice] = useState(null);
  const voiceRef = useRef(null);
  const SPEAK_RATE = 4.2;
  const SPEAK_SEED = 7;

  /* 循环开关：轨道的 loop 字段决定求值（首尾补帧 / 末帧夹住），
   * 但这个字段以前没有 UI —— 只能手改 JSON，「· 循环」那行字永远亮着。 */
  const [loopOn, setLoopOn] = useState(true);
  const loopRef = useRef(true);
  /* 轨道缩放：1 = 整条轨道正好铺满面板。视频追踪一次能出 50 帧，9 px 宽的帧块
   * 在 287 px 里平均只隔 5.7 px，物理上叠在一起 —— 放大是唯一解。 */
  const [zoom, setZoom] = useState(1);
  /* 洋葱皮：把前后各一帧的姿态以半透明叠影画出来，判断动作接不接得上用。
   * ref 给渲染循环读（每帧都要），state 只负责让勾选框重画 */
  const [onion, setOnion] = useState(false);
  const onionRef = useRef(false);
  /* 步长按帧算（20 fps）。默认 3 帧：真机验收时用默认的 1 帧（0.05s），
   * 挥手这种快动作前后两张几乎与本体重合，画面上根本看不出是洋葱皮 */
  const [onionStep, setOnionStep] = useState(() => {
    const v = +(localStorage.getItem('mccam.onionStep') || ONION_DEFAULT_FRAMES);
    return ONION_STEPS_FRAMES.includes(v) ? v : ONION_DEFAULT_FRAMES;
  });
  const onionStepRef = useRef(onionStep);
  /* 只叠哪些部位：看手臂弧线时整身的鬼影是噪声 */
  const [onionPart, setOnionPart] = useState('all');
  const onionPartRef = useRef('all');
  /* 渲染循环是挂载时建的闭包，读 state 只会读到第一次的值 —— 缩放要走 ref */
  const zoomRef = useRef(1);
  const ktsRef = useRef(null);
  const ktInnerRef = useRef(null);
  const kfListRef = useRef(null);
  const curveCvRef = useRef(null);
  const curveHitRef = useRef(null);
  const curveDragRef = useRef(null);
  const [ktW, setKTW] = useState(0);
  /* 关键帧剪贴板：只存相对偏移的纯数据（见 editor.copyRange），所以换轨道、
   * 导入别的动作都还能贴。放 ref 是给键盘处理用，state 是给按钮文案用。 */
  const [clip, setClip] = useState(null);
  const clipRef = useRef(null);
  const headRef = useRef(0.08);
  /* idle 动画参数：滑杆只改头部幅度（弧度 → 度），其余沿用参考片量出来的默认值 */
  const DEG = 180 / Math.PI;
  const idleRef = useRef({ headDeg: 0.08 * DEG, tilt: 0.06, armDeg: 1.8, bob: 0.12 });
  /* 表情开关：眼睛的眨眼与眼动，同时让视线带一点头部跟随 */
  const faceRef = useRef({ on: true, look: 0.012 });
  /* 面部面板：手动试眼 / 眼层样式。只影响预览，不写进动作轨道；
   * 这样调眼位时不会把正在编辑的关键帧改脏。 */
  const faceTuneRef = useRef({ on: false, gazeX: 0, gazeY: 0, blinkL: 0, blinkR: 0 });
  const [faceTune, setFaceTune] = useState({ on: false, gazeX: 0, gazeY: 0, blinkL: 0, blinkR: 0 });
  const faceStyleRef = useRef({ lashMode: 'brow', lidHex: '#e8cdba', lidOn: false, irisMode: 'skin', irisDark: 0, irisAlign: 0, irisLock: true, irisGap: 0 });
  const [faceStyle, setFaceStyle] = useState({ lashMode: 'brow', lidHex: '#e8cdba', lidOn: false, irisMode: 'skin', irisDark: 0, irisAlign: 0, irisLock: true, irisGap: 0 });
  /* TNPmeme AtlasPicker：原始 64×64 皮肤 + 当前眼带/虹膜选区 */
  const [faceAtlas, setFaceAtlas] = useState(null);
  const faceAtlasRef = useRef(null);
  const [faceRects, setFaceRects] = useState(null);
  const faceRectsRef = useRef(null);
  const [atlasActive, setAtlasActive] = useState('iris');
  const facePrevRef = useRef(null);
  const facePrevTmpRef = useRef(null);
  const faceRawTmpRef = useRef(null);
  const [rigInfo, setRigInfo] = useState(null);
  const rigInfoRef = useRef('');
  /* 无头验证用：强制闭眼量 / 强制视线位移 / 抬高镜头目标点（默认看腰，拍脸要抬到 1.75） */
  const blinkForceRef = useRef(null);
  const bendForceRef = useRef(null);
  const gazeForceRef = useRef(null);
  const lookYRef = useRef(1.05);
  /* 当前动作轨道；'idle' 表示不编排 */
  const actionRef = useRef('idle');
  /* 世界页换动作的短过渡：只在播放中生效，暂停时保持原来的硬切，
   * 否则钉在第 0 帧会一直停在旧姿势。 */
  const transRef = useRef(null);

  /* 渲染循环每帧都要问「现在跑哪条轨道」，所以走 ref 而不是 state */
  const activeTrack = () => (actionRef.current === 'custom' ? customRef.current : ACTION_BY_ID[actionRef.current]) || null;

  /* 真正把轨道换上去（不记历史） */
  const setTrack = (next) => {
    transRef.current = null;
    customRef.current = next;
    setCustom(next);
    actionRef.current = next ? 'custom' : 'idle';
    setAction(actionRef.current);
    if (next && durRef.current !== next.duration) {
      durRef.current = next.duration;
      secRef.current = next.duration;
      setSeconds(next.duration);
    }
  };

  /* ── 本地动作库 ────────────────────────────────────────────────────────
   * 存的是 `mccam-track/1` 原件，读回来一律过 fromFile()。刷新之后还在，
   * 这是「能做出动作」和「能当工作台用」之间最硬的那条线。 */
  const saveLib = () => {
    const tr = customRef.current;
    if (!tr) { setStatus('先有一份可编辑的动作，再存'); return; }
    const r = addEntry(lib, libName || tr.name, tr, Date.now());
    if (!writeLibrary(libStore, r.list)) { setStatus('本地库写不进去（存储满了或被浏览器禁用）'); return; }
    setLib(r.list);
    setLibPick(r.entry.id);
    setLibName(r.entry.name);
    setStatus(`${r.replaced ? '覆盖' : '存到本地'}：${r.entry.name} · ${r.entry.track.keys.length} 帧`);
  };
  const loadLib = () => {
    const e = findEntry(lib, libPick);
    if (!e) return;
    applyCustom(cloneTrack(e.track));
    setSelKey(0);
    setLibName(e.name);
    setStatus(`已载入本地动作：${e.name}`);
  };
  const delLib = () => {
    const e = findEntry(lib, libPick);
    if (!e) return;
    const list = dropEntry(lib, libPick);
    writeLibrary(libStore, list);
    setLib(list);
    setStatus(`已删除本地动作：${e.name}`);
  };

  /* 编辑入口：所有会改轨道的操作都从这里过，所以历史只用在这一个地方记。
   * histKey 相同的连续改动会合并成一步撤销（拖动、滑杆）。 */
  const applyCustom = (next, histKey) => {
    if (next !== customRef.current) record(histRef.current, customRef.current, histKey);
    setTrack(next);
    setHistN((n) => n + 1);
  };

  const doUndo = () => {
    const r = undo(histRef.current, customRef.current);
    if (!r) { setStatus('没有可撤销的操作了'); return; }
    setTrack(r.track);
    setSelExtra([]);
    setSelKey((k) => Math.max(0, Math.min(k, (r.track?.keys.length ?? 1) - 1)));
    setHistN((n) => n + 1);
  };

  const doRedo = () => {
    const r = redo(histRef.current, customRef.current);
    if (!r) { setStatus('没有可重做的操作了'); return; }
    setTrack(r.track);
    setSelExtra([]);
    setSelKey((k) => Math.max(0, Math.min(k, (r.track?.keys.length ?? 1) - 1)));
    setHistN((n) => n + 1);
  };

  /* ── 复制 / 粘贴 / 反向 / 镜像 ──────────────────────────────────
   * 四个都是「对多选那批帧动手」，所以共用 selAll；粘贴的落点是播放头。 */
  const doCopy = () => {
    const c = copyRange(customRef.current, selAll);
    if (!c) { setStatus('没有可复制的帧'); return; }
    clipRef.current = c;
    setClip(c);
    setStatus(`复制 ${c.keys.length} 帧 · ${c.span.toFixed(2)}s · 贴到播放头`);
  };

  const doPaste = () => {
    const c = clipRef.current;
    if (!c) { setStatus('剪贴板是空的，先「复制」'); return; }
    const r = pasteClip(customRef.current, c, playhead);
    if (r.error) { setStatus(r.error); return; }
    applyCustom(r.track);
    setSelKey(r.index);
    setSelExtra(r.indices.filter((i) => i !== r.index));
    const bits = [`粘贴 ${r.indices.length} 帧`];
    if (r.replaced) bits.push(`覆盖 ${r.replaced} 处`);
    /* 落点放不下时整段回挪过，这件事必须说出来，否则用户会以为贴错了位置 */
    if (r.shift) bits.push(`放不下，整段回挪 ${Math.abs(r.shift).toFixed(2)}s`);
    setStatus(bits.join(' · '));
  };

  const doReverse = () => {
    const r = mirrorTime(customRef.current, selAll);
    if (r.track === customRef.current) { setStatus('时间反向至少要两帧，而且不能都在同一时刻'); return; }
    applyCustom(r.track);
    setSelKey(r.index);
    setSelExtra(r.indices.filter((i) => i !== r.index));
    setStatus(`时间反向 ${r.indices.length} 帧 · 缓入↔缓出已互换`);
  };

  const doMirrorLR = () => {
    const next = mirrorLR(customRef.current, selAll);
    if (next === customRef.current) { setStatus('这几帧没有姿势可镜像'); return; }
    applyCustom(next);
    setStatus(`左右镜像 ${selAll.length} 帧 · 手臂/腿互换，ry/rz 反号`);
  };
  /* 掐掉一段时间：多选时按选区（首尾帧之间），没多选时是播放头起 0.5s。
   * 掐的是时间轴不是帧值 —— 后面的帧整体前移，不留空转。 */
  const doCutRange = () => {
    const cur = customRef.current;
    if (!cur) return;
    const idx = selAll;
    const a = idx.length >= 2 ? Math.min(...idx.map((i) => cur.keys[i].t)) : Math.min(playhead, cur.duration);
    const b = idx.length >= 2 ? Math.max(...idx.map((i) => cur.keys[i].t)) : Math.min(cur.duration, a + 0.5);
    const next = cutRange(cur, a, b);
    if (next === cur) {
      setStatus('这段掐不了：切口两边至少要各留一帧（整条都在区间里就用「删帧」）');
      return;
    }
    applyCustom(next);
    setSelExtra([]);
    setSelKey(0);
    setStatus(`掐掉 ${a.toFixed(2)}–${b.toFixed(2)}s · ${cur.keys.length} → ${next.keys.length} 帧 · 时长 ${cur.duration.toFixed(2)} → ${next.duration.toFixed(2)}s`);
  };
  const doInsertGap = () => {
    const cur = customRef.current;
    if (!cur) return;
    const at = Math.min(playhead, cur.duration);
    const next = insertTime(cur, at, 0.5);
    applyCustom(next);
    setStatus(`在 ${at.toFixed(2)}s 插入 0.5s 空档 · 时长 ${cur.duration.toFixed(2)} → ${next.duration.toFixed(2)}s`);
  };

  /* 视频 → 关键点 → 轨道。模型按需从 CDN 拉，第一次会慢几秒 */
  const onVideo = async (e) => {
    const f = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!f) return;
    setVidErr('');
    setVidBusy('准备…');
    /* 20 秒的实时抽帧是「等 20 秒」，中途没有退路是不行的 */
    const ac = new AbortController();
    vidAbortRef.current = ac;
    try {
      const { track, report } = await trackVideo(f, {
        maxSeconds: 20,
        mirror: vidMirrorRef.current,
        tier: vidTierRef.current,
        signal: ac.signal,
        onStatus: (s2) => setVidBusy(s2),
        onProgress: (r) => setVidBusy(`推理 ${Math.round(r * 100)}%`),
      });
      if (!track) throw new Error((report && report.error) || '没生成轨道');
      applyCustom(track);
      setSelKey(0); setSelExtra([]);
      /* 走的是 seek 还是实时播放，直接写在按钮文案里 —— 20 s 片子「秒出」和
       * 「等 20 s」是两种体验，用户得知道自己在等什么 */
      const how = report?.sample === 'play' ? ' · 实时抽帧' : '';
      setVidBusy(`完成 · ${track.keys.length} 帧${how}`);
      setTimeout(() => setVidBusy(null), 2600);
    } catch (err) {
      setVidBusy(null);
      if (err && err.name === 'AbortError') { setStatus('视频追踪已取消'); return; }
      setVidErr(String((err && err.message) || err).slice(0, 100));
    } finally {
      if (vidAbortRef.current === ac) vidAbortRef.current = null;
    }
  };

  /* 时间轴时长：选了动作就跟动作走，否则跟导出时长 */
  useEffect(() => {
    durRef.current = (action === 'custom' ? custom?.duration : ACTION_BY_ID[action]?.duration) ?? Math.max(1, seconds);
    /* 循环开关也跟着轨道走：切到一条不循环的自定义动作，勾选框要跟着灭 */
    const lv = (action === 'custom' ? custom?.loop : ACTION_BY_ID[action]?.loop) !== false;
    loopRef.current = lv;
    setLoopOn(lv);
  }, [action, custom, seconds]);

  /* 勾选框：自定义动作写回轨道（导出/存档时 loop 跟着走），
   * 内置动作只影响「这一次预览要不要播完就停」——它的 loop 改不了，那是预设的一部分 */
  const toggleLoop = (v) => {
    loopRef.current = v;
    setLoopOn(v);
    if (actionRef.current === 'custom' && customRef.current) {
      applyCustom(setMeta(customRef.current, { loop: v }), 'loop');
      setStatus(v ? '循环播放：播到末尾接回开头' : '只播一遍：到末尾停住');
    } else if (actionRef.current !== 'idle') {
      setStatus(v ? '循环预览' : '只播一遍（内置动作本身的 loop 不变，想改先复制成可编辑副本）');
    }
  };

  /* 手势边界：任何一次指针抬起都算「这一步用完了」。
   * 没有它，先拖一下滑杆、隔一会儿再拖同一个滑杆，会被合并成一步撤销。 */
  useEffect(() => {
    const end = () => endGesture(histRef.current);
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
    return () => {
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
    };
  }, []);

  /* Ctrl/Cmd+Z 撤销，Ctrl+Shift+Z 或 Ctrl+Y 重做，Ctrl+C / Ctrl+V 复制粘贴关键帧。
   * 焦点在文本框里时不抢 —— 那里该由浏览器自己做文本撤销/复制。 */
  useEffect(() => {
    const onKey = (e) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      const tag = (e.target?.tagName || '').toLowerCase();
      const typing = tag === 'textarea'
        || (tag === 'input' && !['range', 'checkbox', 'radio', 'file', 'button'].includes((e.target.type || '').toLowerCase()));
      if (typing) return;
      const k = e.key.toLowerCase();
      /* 先判 Shift+Z 再判 Z：反过来的话 Shift+Z 会被当成撤销，两个栈一起退 */
      if (k === 'y' || (k === 'z' && e.shiftKey)) { e.preventDefault(); doRedo(); }
      else if (k === 'z') { e.preventDefault(); doUndo(); }
      else if (k === 'c') { e.preventDefault(); doCopy(); }
      else if (k === 'v') { e.preventDefault(); doPaste(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  /* 换动作 = 回到第 0 帧；导出时长自动对齐到一个完整循环，
   * 不然「挥手 4 s」只录到 2 s 就断在半空 */
  const pickAction = (id, smooth = false) => {
    /* 播放中才做过渡：暂停时权重不会前进，用户会以为「选了动作没反应」。 */
    const wasPlaying = clockRef.current.playing;
    const old = smooth && wasPlaying ? buildPose(clockRef.current.t) : null;
    actionRef.current = id;
    setAction(id);
    transRef.current = old ? { pose: old.pose, face: old.face, start: 0, duration: 0.3 } : null;
    clockRef.current.t = 0;
    setPlayhead(0);
    const d = id === 'custom' ? customRef.current?.duration : ACTION_BY_ID[id]?.duration;
    /* durRef 也当场写：useEffect 要等下一帧才跑，range 的 max 会闪一下旧值 */
    if (d) { durRef.current = d; secRef.current = d; setSeconds(d); }
  };

  /* 导出时长对齐整循环。动作是按一个循环写的，录 1.5 个循环会断在半空；
   * 按钮只改「这一次录多长」，不动预览时长/轨道时长 —— 那是两件事。 */
  const alignLoops = () => {
    const d = durRef.current || 0;
    const r = alignToLoops(secRef.current, d);
    if (!r.loops) { setStatus('先选一条动作：没有循环长度可以对'); return; }
    secRef.current = r.seconds;
    setSeconds(r.seconds);
    setStatus(`导出时长对齐到 ${r.loops} 个循环：${d.toFixed(2)}s × ${r.loops} = ${r.seconds.toFixed(2)}s`
      + (r.capped ? '（撞到 60s 上限）' : ''));
  };

  const fileRef = useRef(null);

  /* ── 关键帧轨道上的拖拽 ──────────────────────────────────────────
   * 指针捕获挂在**轨道容器**上而不是帧元素上：拖动会让 keys 重排，
   * React 可能重建帧元素，捕获在元素身上就断了。
   * 时间吸附到 0.05 s（Mine-imator 的 20 fps 帧格），手抖一个像素不至于
   * 把帧挪到 0.013 秒；而且 0.05 的倍数正好能被 moveKey 的两位小数表示。 */
  const ktRef = useRef(null);
  const ktDrag = useRef(null);

  /* 轨道内层宽度 = 缩放后的实际像素宽。尺子要靠它算刻度密度，所以观察它而不是
   * 猜面板宽：面板宽度随窗口/字体变化，猜出来总会错一档。 */
  useEffect(() => {
    const el = ktInnerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(() => setKTW(el.offsetWidth));
    ro.observe(el);
    setKTW(el.offsetWidth);
    return () => ro.disconnect();
  }, [!!custom, zoom]); // eslint-disable-line

  /* 选中的帧要自己滚进帧列表的可见区：50 帧时列表只有一行的宽度 */
  useEffect(() => {
    const el = kfListRef.current;
    if (!el) return;
    const b = el.children[selKey];
    if (!b) return;
    const lo = b.offsetLeft, hi = lo + b.offsetWidth;
    if (lo < el.scrollLeft) el.scrollLeft = Math.max(0, lo - 6);
    else if (hi > el.scrollLeft + el.clientWidth) el.scrollLeft = hi - el.clientWidth + 6;
  }, [selKey, custom]);

  /* 缩放倍数同时写进 ref：渲染循环里的播放跟随要用它，闭包读 state 会永远读到 1 */
  useEffect(() => { zoomRef.current = zoom; }, [zoom]);

  /* 放大之后轨道比面板宽，点到看不见的帧就把它滚进来。只在「定位」时滚
   * （点空白/点帧列表），拖动中途不滚 —— 边拖边滚会让指针下的时间不断变化。 */
  const revealTime = (t) => {
    const box = ktsRef.current, cur = customRef.current;
    if (!box || !cur || zoomRef.current <= 1) return;
    const x = (t / Math.max(cur.duration, 1e-6)) * box.scrollWidth;
    const pad = box.clientWidth * 0.18;
    if (x < box.scrollLeft + pad) box.scrollLeft = Math.max(0, x - pad);
    else if (x > box.scrollLeft + box.clientWidth - pad) box.scrollLeft = x - box.clientWidth + pad;
  };
  const ktTimeAt = (clientX) => {
    const el = ktRef.current, cur = customRef.current;
    if (!el || !cur) return 0;
    const r = el.getBoundingClientRect();
    const p = Math.max(0, Math.min(1, (clientX - r.left) / Math.max(1, r.width)));
    return Math.round(p * cur.duration * 20) / 20;
  };
  const ktDown = (e) => {
    if (!customRef.current) return;
    const hit = e.target.closest('[data-key]');
    const t = ktTimeAt(e.clientX);
    if (!hit) { scrub(Math.round(t * 100) / 100); revealTime(t); return; }
    const i = +hit.dataset.key;

    /* Shift 点选只改选择、不起拖拽 —— 不然想加选一帧就得先把它拖歪 */
    if (e.shiftKey) {
      setSelExtra((xs) => (xs.includes(i) ? xs.filter((x) => x !== i) : [...xs, i]));
      e.preventDefault();
      return;
    }

    /* 点在已经选中的帧上 = 拖着整组走；点在别处 = 选择重置成这一帧 */
    const group = selAll.includes(i) && selAll.length > 1 ? selAll.slice() : [i];
    if (group.length === 1) setSelExtra([]);
    setSelKey(i);
    /* base 是拖拽开始时的快照：每次移动都从它算绝对位移，不累加 */
    ktDrag.current = { pid: e.pointerId, base: customRef.current, group, primary: i, t0: t };
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* 老浏览器没有捕获 */ }
    e.preventDefault();
  };
  const ktMove = (e) => {
    const d = ktDrag.current;
    if (!d || d.pid !== e.pointerId || !d.base) return;
    const dt = ktTimeAt(e.clientX) - d.t0;
    if (!dt) return;
    const r = moveKeys(d.base, d.group, dt, d.primary);
    applyCustom(r.track, 'drag');
    if (r.indices.length) {
      setSelKey(r.index);
      setSelExtra(r.indices.filter((i) => i !== r.index));
    }
    /* 拖到哪就预览哪一帧：跟的是主动帧的新时刻 */
    const k = r.track.keys[r.index];
    if (k) scrub(Math.round(k.t * 100) / 100);
  };
  const ktUp = (e) => {
    if (!ktDrag.current) return;
    ktDrag.current = null;
    try { e.currentTarget.releasePointerCapture(e.pointerId); } catch { /* 已释放 */ }
  };

  /* 编辑器动作全部走不到不可变更新：每次都拿 customRef 当前值算新对象，
   * 再 applyCustom 换引用，渲染循环下一帧就读到新轨道 */
  const editCh = (bone, axis, v) => applyCustom(setChannel(customRef.current, selKey, bone, axis, v), `ch:${bone}.${axis}`);

  const addKeyHere = () => {
    const r = insertKey(customRef.current, playhead);
    if (r.index < 0) { setStatus('这一秒已经有帧了，拖开一点再插'); return; }
    applyCustom(r.track);
    setSelKey(r.index);
  };

  /* ── 曲线视图 ──────────────────────────────────────────────────────────
   * 时间轴看「什么时候有个姿势」，曲线看「从这一帧到下一帧怎么走」。
   * 画布只有 287×96，所以只画一个通道、只给选中那一帧画手柄 ——
   * 50 帧全画手柄会糊成一片，那时反而看不出形状。 */
  const curveChannels = custom ? channelsOf(custom) : [];
  const cch = curveChannels.find((c) => c.id === curveCh) || curveChannels[0] || null;
  /* 选中帧两只臂的斜率：分叉时读出来不一样，界面上要能看见这个数 */
  const hvNow = custom && cch ? handleAt(custom, selKey, cch.bone, cch.axis) : null;

  /* 宽度变化时重画（面板宽度跟着窗口走） */
  useEffect(() => {
    const cv = curveCvRef.current;
    if (!cv) return undefined;
    const ro = new ResizeObserver(() => setCurveW(cv.clientWidth || 0));
    ro.observe(cv);
    setCurveW(cv.clientWidth || 0);
    return () => ro.disconnect();
  }, [custom]);

  useEffect(() => {
    const cv = curveCvRef.current;
    if (!cv) return;
    const w = cv.clientWidth || curveW || 280;
    const h = 96;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    cv.width = Math.max(1, Math.round(w * dpr));
    cv.height = Math.round(h * dpr);
    const g = cv.getContext('2d');
    if (!g) return;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = '#0b0e14';
    g.fillRect(0, 0, w, h);
    curveHitRef.current = null;
    if (!custom || !cch) return;

    const dur = Math.max(custom.duration, 1e-6);
    const padL = 6, padR = 6, padT = 7, padB = 7;
    const iw = Math.max(10, w - padL - padR);
    const ih = Math.max(10, h - padT - padB);
    const pts = sampleChannel(custom, cch.bone, cch.axis, Math.max(32, Math.min(200, Math.round(iw))));
    const [lo, hi] = fitRange(pts);
    const span = Math.max(1e-9, hi - lo);
    const X = (t) => padL + (t / dur) * iw;
    const Y = (v) => padT + ih - ((v - lo) / span) * ih;

    g.strokeStyle = '#151b26';
    g.lineWidth = 1;
    for (let i = 1; i < 4; i++) {
      const x = Math.round(padL + (iw * i) / 4) + 0.5;
      g.beginPath(); g.moveTo(x, padT); g.lineTo(x, padT + ih); g.stroke();
    }
    if (lo < 0 && hi > 0) {
      const y = Math.round(Y(0)) + 0.5;
      g.strokeStyle = '#233049';
      g.beginPath(); g.moveTo(padL, y); g.lineTo(padL + iw, y); g.stroke();
    }

    /* 曲线本体：直接采 evaluateTrack 的结果，所以画出来的就是真正播放的形状 */
    const chips = [];
    if (curveAll) {
      /* 总览：各轴量纲不同（弧度 vs 方块位移），只能各自归一后共用一块画布。
       * 这不是「数值比较」，是「形状密度」——哪条在动、哪条整段是平的 */
      for (const ch of channelsOfBone(custom, cch.bone)) {
        const s2 = sampleChannel(custom, ch.bone, ch.axis, Math.max(32, Math.min(200, Math.round(iw))));
        const { unit } = normalizeSeries(s2);
        const active = ch.axis === cch.axis;
        g.strokeStyle = AXIS_COLOR[ch.axis] || '#8ea6c8';
        g.globalAlpha = active ? 1 : 0.5;
        g.lineWidth = active ? 1.8 : 1;
        g.lineJoin = 'round';
        g.beginPath();
        unit.forEach((p, i) => {
          const x = X(p.t), y = padT + ih - p.u * ih;
          if (i) g.lineTo(x, y); else g.moveTo(x, y);
        });
        g.stroke();
        if (active) {
          g.fillStyle = '#dbe6ff';
          custom.keys.forEach((k, i) => {
            const v = (k.pose && k.pose[ch.bone] && k.pose[ch.bone][ch.axis]) || 0;
            const u = (v - fitRange(s2)[0]) / Math.max(1e-12, fitRange(s2)[1] - fitRange(s2)[0]);
            g.beginPath();
            g.arc(X(k.t), padT + ih - u * ih, i === selKey ? 3 : 1.6, 0, Math.PI * 2);
            g.fill();
          });
        }
      }
      g.globalAlpha = 1;
      /* 图例：颜色是认轴的唯一线索，得能点 —— 点一下切到那条轴 */
      let cx = padL;
      g.font = '9px ui-monospace, Menlo, monospace';
      g.textAlign = 'left';
      for (const ch of channelsOfBone(custom, cch.bone)) {
        const label = AXIS_NAME[ch.axis] || ch.axis;
        const wch = g.measureText(label).width + 12;
        g.fillStyle = AXIS_COLOR[ch.axis] || '#8ea6c8';
        g.globalAlpha = ch.axis === cch.axis ? 1 : 0.55;
        g.fillRect(cx, 4, 4, 4);
        g.fillText(label, cx + 6, 10);
        g.globalAlpha = 1;
        chips.push({ axis: ch.axis, x0: cx - 2, x1: cx + wch, y0: 0, y1: 13 });
        cx += wch;
      }
    } else {
      g.strokeStyle = '#79a9f7';
      g.lineWidth = 1.5;
      g.lineJoin = 'round';
      g.beginPath();
      pts.forEach((p, i) => { const x = X(p.t), y = Y(p.v); if (i) g.lineTo(x, y); else g.moveTo(x, y); });
      g.stroke();

      g.fillStyle = '#8ea6c8';
      custom.keys.forEach((k, i) => {
        const v = (k.pose && k.pose[cch.bone] && k.pose[cch.bone][cch.axis]) || 0;
        g.beginPath();
        g.arc(X(k.t), Y(v), i === selKey ? 3.2 : 1.8, 0, Math.PI * 2);
        g.fill();
      });
      /* 框选中的帧：套个圈，不然「选了哪些」只能从数值框猜 */
      if (curveSel.length) {
        g.strokeStyle = '#ffcf6b';
        g.lineWidth = 1.2;
        for (const i of curveSel) {
          const k = custom.keys[i];
          if (!k) continue;
          const v = (k.pose && k.pose[cch.bone] && k.pose[cch.bone][cch.axis]) || 0;
          g.beginPath();
          g.arc(X(k.t), Y(v), 4.2, 0, Math.PI * 2);
          g.stroke();
        }
      }
    }

    const phx = X(Math.min(playhead, dur));
    g.strokeStyle = 'rgba(226,236,255,.6)';
    g.lineWidth = 1;
    g.beginPath(); g.moveTo(phx, padT); g.lineTo(phx, padT + ih); g.stroke();

    /* 选中帧：方块 + 一条穿过它的切线（两端各一个可拖的圆） */
    const hv = handleAt(custom, selKey, cch.bone, cch.axis);
    const hit = {
      lo, hi, padT, ih, key: null, ends: [], v0: hv ? hv.v : 0, chips, all: curveAll,
      /* 两只臂的斜率也挂上来：测试要读「分叉了没有」，不能只靠像素 */
      mIn: hv ? hv.mIn : 0, mOut: hv ? hv.mOut : 0,
      pinnedIn: !!(hv && hv.pinnedIn), pinnedOut: !!(hv && hv.pinnedOut), split: !!(hv && hv.split),
    };
    if (hv && !curveAll) {
      const x0 = X(hv.t), y0 = Y(hv.v);
      hit.key = { x: x0, y: y0 };
      const HT = Math.max(HANDLE_MIN, dur * HANDLE_FRAC);
      const ta = Math.max(0, hv.t - HT), tb = Math.min(dur, hv.t + HT);
      /* 两只臂各画各的斜率：分叉时它们不共线，硬拐才看得出来 */
      const ya = Y(hv.v - hv.mIn * (hv.t - ta)), yb = Y(hv.v + hv.mOut * (tb - hv.t));
      g.lineWidth = 1.2;
      g.strokeStyle = hv.pinnedIn ? '#ffb066' : '#55647f';
      g.beginPath(); g.moveTo(X(ta), ya); g.lineTo(x0, y0); g.stroke();
      g.strokeStyle = hv.pinnedOut ? '#ffb066' : '#55647f';
      g.beginPath(); g.moveTo(x0, y0); g.lineTo(X(tb), yb); g.stroke();
      for (const [xe, ye, st, side, which, pin] of [
        [X(ta), ya, hv.t - ta, -1, 'in', hv.pinnedIn],
        [X(tb), yb, tb - hv.t, 1, 'out', hv.pinnedOut],
      ]) {
        if (st < 1e-6) continue;
        g.beginPath(); g.arc(xe, ye, 3, 0, Math.PI * 2);
        g.fillStyle = pin ? '#ffb066' : '#1b2537';
        g.fill();
        g.strokeStyle = pin ? '#ffd7ad' : '#55647f';
        g.stroke();
        hit.ends.push({ x: xe, y: ye, span: st, side, which });
      }
      /* 分叉时方块描一道白边：一眼看出这一帧两侧的斜率不一样 */
      g.fillStyle = hv.pinned ? '#ffb066' : '#cfe0ff';
      g.fillRect(x0 - 3, y0 - 3, 6, 6);
      if (hv.split) {
        g.strokeStyle = '#ffd7ad';
        g.lineWidth = 1;
        g.strokeRect(x0 - 5, y0 - 5, 10, 10);
      }
    }
    /* 正在拉的选框：虚线，不填色（填色会盖住正在被框的曲线） */
    if (curveBox) {
      g.setLineDash([3, 3]);
      g.strokeStyle = 'rgba(255,207,107,.9)';
      g.lineWidth = 1;
      g.strokeRect(Math.min(curveBox.x0, curveBox.x1), Math.min(curveBox.y0, curveBox.y1),
        Math.abs(curveBox.x1 - curveBox.x0), Math.abs(curveBox.y1 - curveBox.y0));
      g.setLineDash([]);
    }
    /* 右上角写选中帧的数值：拖的时候状态栏有，松手就没了，
     * 而「这一帧到底是 0.85 还是 0.9」是调动作时最常问的一句话 */
    const kv = keyValueOf(custom, selKey, cch.bone, cch.axis);
    g.font = '9px ui-monospace, Menlo, monospace';
    g.textAlign = 'right';
    g.fillStyle = 'rgba(160,178,204,.85)';
    g.fillText(`${selKey + 1}/${custom.keys.length}  ${kv.toFixed(3)}${curveAll ? '  总览' : ''}`, w - padR, 10);

    hit.X = X;
    hit.Y = Y;
    curveHitRef.current = hit;
  }, [custom, selKey, curveCh, playhead, curveW, cch && cch.id, curveAll, curveSel, curveBox]);

  /* 换通道就清空框选：索引是按当前通道的点算的，换了通道那些圈会落在别处 */
  useEffect(() => { putCurveSel([]); }, [curveCh]);

  /* 输入框跟着选择走，但正在打字时不抢 */
  const cchId = cch ? cch.id : '';
  useEffect(() => {
    if (curveTypingRef.current || !custom || !cch) return;
    const hv = handleAt(custom, selKey, cch.bone, cch.axis);
    setCurveDraft({
      v: keyValueOf(custom, selKey, cch.bone, cch.axis).toFixed(3),
      m: hv ? hv.m.toFixed(2) : '0.00',
    });
  }, [custom, selKey, cchId]);

  const applyDraft = (which) => {
    if (!customRef.current || !cch) return;
    const num = parseFloat(curveDraft[which]);
    if (!Number.isFinite(num)) return;
    if (which === 'v') {
      applyCustom(setChannel(customRef.current, selKey, cch.bone, cch.axis, num), 'cv' + selKey);
      setStatus(`第 ${selKey + 1} 帧 · ${cch.label} = ${num.toFixed(3)}`);
      return;
    }
    const hv = handleAt(customRef.current, selKey, cch.bone, cch.axis);
    if (hv && hv.pinned && Math.abs(hv.m - num) < 1e-9) return;
    applyCustom(setTangent(customRef.current, selKey, cch.bone, cch.axis, num), 'tan' + selKey);
    setStatus(`第 ${selKey + 1} 帧 切线 ${num.toFixed(2)}/s`);
  };

  /* 选中的帧整段抬/压：曲线视图里「这段太浅」是一句话的事 */
  const nudge = (dv) => {
    if (!customRef.current || !cch) return;
    /* 曲线里框过的点优先于时间轴的多选：人刚在曲线上框完，抬压就是抬框里的 */
    const idx = curveSel.length ? curveSel : selAll;
    const next = offsetChannel(customRef.current, idx, cch.bone, cch.axis, dv);
    if (next === customRef.current) { setStatus('没有可动的帧'); return; }
    applyCustom(next, 'nudge' + cch.id);
    setStatus(`${idx.length} 帧 · ${cch.label} ${dv > 0 ? '抬' : '压'} ${Math.abs(dv).toFixed(2)}`);
  };

  const curveValueAt = (hit, py) => hit.lo + ((hit.padT + hit.ih - py) / hit.ih) * (hit.hi - hit.lo);

  const curveDown = (e) => {
    const cv = curveCvRef.current;
    const hit = curveHitRef.current;
    if (!cv || !hit || !cch) return;
    const r = cv.getBoundingClientRect();
    const px = e.clientX - r.left, py = e.clientY - r.top;
    const near = (p) => p && Math.hypot(p.x - px, p.y - py) <= 9;
    /* 总览时点图例切轴：颜色是唯一线索，光看不能点等于没做 */
    const chip = (hit.chips || []).find((c) => px >= c.x0 && px <= c.x1 && py >= c.y0 && py <= c.y1);
    if (chip) { setCurveCh(`${cch.bone}.${chip.axis}`); return; }
    const end = hit.ends.find(near);
    if (near(hit.key)) {
      /* 按在框选中的某一帧上：整批一起动（Blender 里也是这样，抓一个就是抓一把） */
      const onSelected = curveSel.some((i) => {
        const k = custom.keys[i];
        if (!k) return false;
        const v = (k.pose && k.pose[cch.bone] && k.pose[cch.bone][cch.axis]) || 0;
        return Math.hypot(hit.X(k.t) - px, hit.Y(v) - py) <= 9;
      });
      curveDragRef.current = onSelected && curveSel.length > 1
        ? { kind: 'multi', base: customRef.current, py0: py, v0: curveValueAt(hit, py) }
        : { kind: 'val' };
    } else if (end) {
      curveDragRef.current = { kind: 'tan', end };
    } else {
      /* 空白处按下 = 拉选框 */
      curveDragRef.current = { kind: 'box' };
      putCurveBox({ x0: px, y0: py, x1: px, y1: py });
    }
    cv.setPointerCapture?.(e.pointerId);
    e.preventDefault();
  };

  const curveMove = (e) => {
    const d = curveDragRef.current;
    const hit = curveHitRef.current;
    const cv = curveCvRef.current;
    if (!d || !hit || !cv || !cch) return;
    const r = cv.getBoundingClientRect();
    const py = e.clientY - r.top;
    if (d.kind === 'box') {
      const b = curveBoxRef.current;
      if (b) putCurveBox({ ...b, x1: e.clientX - r.left, y1: py });
      e.preventDefault();
      return;
    }
    const v = curveValueAt(hit, py);
    if (d.kind === 'multi') {
      const dv = v - d.v0;
      const next = offsetChannel(d.base, curveSel, cch.bone, cch.axis, dv);
      applyCustom(next, 'multi' + cch.id);
      setStatus(`${curveSel.length} 帧一起 · ${cch.label} ${dv >= 0 ? '+' : ''}${dv.toFixed(3)}`);
      e.preventDefault();
      return;
    }
    if (d.kind === 'val') {
      const nv = Math.round(v * 1000) / 1000;
      applyCustom(setChannel(customRef.current, selKey, cch.bone, cch.axis, nv), 'cv' + selKey);
      setStatus(`第 ${selKey + 1} 帧 · ${cch.label} = ${nv.toFixed(3)}`);
    } else {
      const which = d.end.which || 'both';
      const m = (d.end.side * (v - hit.v0)) / d.end.span;
      applyCustom(setTangent(customRef.current, selKey, cch.bone, cch.axis, m, which), 'tan' + selKey + which);
      setStatus(`第 ${selKey + 1} 帧 ${which === 'in' ? '左臂' : '右臂'}切线 ${m.toFixed(2)}/s`
        + `${which === 'in' ? '（只管进来那一段）' : '（只管出去那一段）'} · 相邻段已切成样条`);
    }
  };

  const curveUp = () => {
    const d = curveDragRef.current;
    const hit = curveHitRef.current;
    curveDragRef.current = null;
    const box = curveBoxRef.current;
    if (d && d.kind === 'box' && hit && box) {
      const x0 = Math.min(box.x0, box.x1), x1 = Math.max(box.x0, box.x1);
      const y0 = Math.min(box.y0, box.y1), y1 = Math.max(box.y0, box.y1);
      /* 划一下不到 3px 当误触，别把已有选区清掉 */
      if (x1 - x0 > 3 || y1 - y0 > 3) {
        const picked = [];
        customRef.current?.keys.forEach((k, i) => {
          const v = (k.pose && k.pose[cch.bone] && k.pose[cch.bone][cch.axis]) || 0;
          const x = hit.X(k.t), y = hit.Y(v);
          if (x >= x0 && x <= x1 && y >= y0 && y <= y1) picked.push(i);
        });
        putCurveSel(picked);
        setStatus(picked.length ? `框到 ${picked.length} 帧 · ${cch.label}（拖任一帧整批动，或抬/压）` : '框里没有帧');
      }
    }
    putCurveBox(null);
  };

  const saveTrack = () => {
    const t = customRef.current;
    if (!t) return;
    const blob = new Blob([JSON.stringify(toFile(t), null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = (t.name || 'track') + '.json';
    a.click();
    setStatus(`已导出 ${t.keys.length} 帧`);
  };

  const loadTrack = async (e) => {
    const f = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!f) return;
    try {
      const r = fromFile(JSON.parse(await f.text()));
      if (r.error) { setStatus('导入失败：' + r.error); return; }
      applyCustom(r.track);
      setSelKey(0); setSelExtra([]);
      setStatus(`已导入「${r.track.name}」${r.track.keys.length} 帧`);
    } catch (err) {
      setStatus('导入失败：' + err.message);
    }
  };

  const bvhRef = useRef(null);

  const loadBVH = async (e) => {
    const f = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!f) return;
    try {
      const bvh = parseBVH(await f.text());
      const { track, report } = retarget(bvh, {
        fps: 15, maxSeconds: 8, name: f.name.replace(/\.bvh$/i, ''),
      });
      if (!track) { setStatus('BVH 导入失败：' + report.error); return; }
      applyCustom(track);
      setSelKey(0); setSelExtra([]);
      setStatus(`BVH 导入 ${report.frames} 帧 / ${report.fps}fps`
        + (report.missing.length ? ` · 缺关节：${report.missing.join(' ')}` : ''));
    } catch (err) {
      setStatus('BVH 导入失败：' + err.message);
    }
  };

  const scrub = (v) => {
    transRef.current = null;
    const c = clockRef.current;
    c.t = v; c.playing = false;
    setPlaying(false);
    setPlayhead(v);
  };

  /* 把眼部状态并进 pose：视线偏移顺带推一点头，MC 角色没有眼球骨骼，
   * 头部跟动是唯一能被看见的「视线」信号。 */
  const buildPose = (t) => {
    const idle = idlePose(t, idleRef.current);
    const g = gazeForceRef.current || gazeAt(t);
    const b = blinkForceRef.current || blinkAt(t);
    /* 有动作轨道就叠加在 idle 上，没有就是纯待机。
     * 动作只写「和静止姿态的差」，呼吸和浮沉照旧由 idle 提供。 */
    const track = activeTrack();
    let pose, face;
    if (track) {
      const r = applyTrack(idle, track, t, { autoBlink: { L: b.L, R: b.R }, autoGaze: g });
      pose = r.pose;
      face = r.face;
    } else {
      pose = idle;
      face = { gaze: g, blinkL: b.L, blinkR: b.R };
    }
    /* 换动作的短过渡：从切换瞬间的姿势淡到新动作；和外壳的 transition 同语义，
     * 只是世界页没有可编辑轨道，旧的一侧用快照。 */
    const tr = transRef.current;
    if (tr) {
      const w = transitionWeight({ start: tr.start, duration: tr.duration }, t);
      if (w >= 1) transRef.current = null;
      else { pose = blendPose(tr.pose, pose, w); face = blendFace(tr.face, face, w); }
    }
    /* 弯折调试：直接盖掉四肢的 bend，无头取图用；正常路径走动作/编辑器的 bend 通道 */
    if (bendForceRef.current) {
      for (const k in bendForceRef.current) if (pose[k]) pose[k].bend = bendForceRef.current[k];
    }
    /* 说话点头：叠加层，所以任何动作（内置/自定义/BVH/视频追踪）都能直接说话。
     * 有语音分析结果时跟着真实音节走（语音驱动），否则用节拍合成 */
    if (speakRef.current && pose.head) {
      const v = voiceRef.current;
      pose.head.rx += (v && v.onsets && v.onsets.length)
        ? speakFromOnsets(t, v.onsets, { amount: speakAmtRef.current })
        : speakPitch(t, { rate: SPEAK_RATE, amount: speakAmtRef.current, seed: SPEAK_SEED });
    }
    /* 视线带着头动一点：MC 角色没有眼球骨骼，头是唯一看得见的视线信号 */
    if (faceRef.current.on) {
      pose.head.ry += face.gaze.x * faceRef.current.look;
      pose.head.rx += face.gaze.y * faceRef.current.look * 0.7;
    }
    /* 面板手动试眼：只覆盖这一帧的 face，不碰轨道 */
    if (faceRef.current.on && faceTuneRef.current.on) {
      face = {
        ...face,
        gaze: { x: faceTuneRef.current.gazeX, y: faceTuneRef.current.gazeY },
        blinkL: faceTuneRef.current.blinkL,
        blinkR: faceTuneRef.current.blinkR,
      };
    }
    if (faceRef.current.on) {
      const st = faceStyleRef.current;
      face = { ...face, lashMode: st.lashMode, irisMode: st.irisMode, irisDark: st.irisDark, irisAlign: st.irisAlign || 0, irisLock: st.irisLock !== false, irisGap: st.irisGap || 0 };
      if (st.lidOn) {
        const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(st.lidHex);
        if (m) face.lidColor = [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)];
      }
    }
    return { pose, face: faceRef.current.on ? face : null };
  };
  const [fps, setFps] = useState(0);
  const [caps, setCaps] = useState(null);
  const [backendInfo, setBackendInfo] = useState(null);
  const [prefer, setPrefer] = useState(wantedBackend());
  const [mount, setMount] = useState(0);

  const setRadius = (v) => { radiusRef.current = v; setRadiusState(v); };
  const setPlayer = (v) => { playerRef.current = v; setPlayerState(v); };

  useEffect(() => { probe().then(setCaps).catch(() => {}); }, []);

  /* 面部面板的 8×8 放大预览：直接复用 face.js 的贴图渲染做近似。
   * 真正的画面走 scene 的独立虹膜/眼皮层；这里只负责让调眼位时有个近景。 */
  useEffect(() => {
    let raf = 0, last = 0;
    const tick = (ts) => {
      raf = requestAnimationFrame(tick);
      if (ts - last < 100) return;
      last = ts;
      const sc = sceneRef.current, cv = facePrevRef.current;
      if (!sc || !sc.faceRig || !cv) return;
      const rig = sc.faceRig;
      const sig = `${rig.eye.x}|${rig.eye.y}|${rig.eye.w}|${rig.eye.h}|${rig.row}|${rig.iris.x}|${rig.iris.y}|${rig.iris.w}|${rig.iris.h}`;
      if (rigInfoRef.current !== sig) {
        rigInfoRef.current = sig;
        setRigInfo({ row: rig.row, iris: { ...rig.iris }, eye: { ...rig.eye }, lid: rig.lid && [...rig.lid] });
      }
      /* 皮肤换了一张才重置图集；拖选区只改 rig，不重铺底图，避免每拖一下闪一下。 */
      if (!faceAtlasRef.current || faceAtlasRef.current.base !== rig.base) {
        const eye = { x: 8, y: rig.iris.y, w: 8, h: rig.iris.h };
        const iris = { ...rig.iris };
        const a = { base: new Uint8Array(rig.base), eye, iris };
        faceAtlasRef.current = a;
        faceRectsRef.current = { eye, iris };
        setFaceAtlas(a);
        setFaceRects({ eye, iris });
      }
      const f = sc.lastFace || { gaze: { x: 0, y: 0 }, blinkL: 0, blinkR: 0 };
      const st = faceStyleRef.current;
      /* 底图只烘嘴/眉；虹膜按 TNPmeme 的 2×2 眼窝在 canvas 上单独合成，
       * 和 3D 的 decal quad 同一套选区，不是重新画一对眼睛。 */
      const buf = paintFaceBase({ ...rig, buf: new Uint8Array(64 * 64 * 4) },
        f.mouth || 0, f.open || 0, f.brow || 0, f.browH || 0);
      let tmp = facePrevTmpRef.current;
      if (!tmp) {
        tmp = document.createElement('canvas'); tmp.width = 64; tmp.height = 64;
        facePrevTmpRef.current = tmp;
      }
      let raw = faceRawTmpRef.current;
      if (!raw) {
        raw = document.createElement('canvas'); raw.width = 64; raw.height = 64;
        const rc = raw.getContext('2d');
        rc.putImageData(new ImageData(new Uint8ClampedArray(rig.base), 64, 64), 0, 0);
        faceRawTmpRef.current = raw;
      }
      const tc = tmp.getContext('2d');
      tc.putImageData(new ImageData(new Uint8ClampedArray(buf), 64, 64), 0, 0);
      const c = cv.getContext('2d');
      c.imageSmoothingEnabled = false;
      c.clearRect(0, 0, cv.width, cv.height);
      c.drawImage(tmp, 8, 8, 8, 8, 0, 0, cv.width, cv.height);

      const u = (tx) => (tx - 8) / 8 * cv.width;
      const v = (ty) => (ty - 8) / 8 * cv.height;
      const gx = Math.max(-0.5, Math.min(0.5, f.gaze?.x || 0));
      const gy = Math.max(-0.275, Math.min(0.275, (f.gaze?.y || 0) * 0.5));
      const mirror = st.irisMode === 'mirror';
      const darkK = 1 - 0.45 * Math.max(0, Math.min(1, Number(st.irisDark) || 0));
      const irisW = Math.max(1, rig.iris.w || 1);
      const eyeW = Math.max(irisW + 1, 2);
      const centerX = (rig.eye?.x ?? 8) + (rig.eye?.w ?? 8) / 2 - 0.5;
      const leftEyeX = Math.max(8, Math.min(15, rig.iris.x + irisW - eyeW));
      const rightEyeX = Math.max(8, Math.min(15, 2 * centerX - (leftEyeX + eyeW - 1)));
      const offL = rig.iris.x - leftEyeX;
      const offR = eyeW - irisW - offL;
      const rightIrisX = rightEyeX + offR;
      const gap = st.irisLock === false ? Math.max(0, Math.min(2, Number(st.irisGap) || 0)) : 0;
      const align = Number(st.irisAlign) || 0;
      c.imageSmoothingEnabled = true;
      if (darkK < 0.999) c.filter = `brightness(${darkK})`;
      for (let i = 0; i < 2; i++) {
        const socketX = i === 0 ? leftEyeX : rightEyeX;
        const homeIris = i === 0 ? rig.iris.x : rightIrisX;
        const baseX = homeIris + align + gx + (i === 0 ? -gap / 2 : gap / 2);
        /* 镜像只影响“采样哪一只眼的虹膜”，不影响它在眼窝里的位置。 */
        const srcX = (i === 1 && mirror) ? rig.iris.x : baseX;
        const destY = rig.iris.y + gy;
        c.drawImage(raw, srcX, rig.iris.y, irisW, rig.iris.h,
          u(baseX), v(destY), u(baseX + irisW) - u(baseX), (cv.height / 8) * rig.iris.h);
        const p = Math.max(0, Math.min(1, i === 0 ? (f.blinkL || 0) : (f.blinkR || 0)));
        if (p > 0.02) {
          c.filter = 'none';
          const lid = rig.lid || [232, 205, 186];
          const lashY = Math.max(8, rig.row - 1);
          /* TNPmeme 的 brow 模式：睫毛行就是眉毛行，眼皮必须从原行
           * 实心盖到新睫毛位；用半透明会透出旧眉，看起来像两条眉毛。 */
          const home = st.lashMode === 'merged' ? rig.iris.y : lashY;
          const vEnd = rig.iris.y + rig.iris.h - 1;
          const lashTop = home + (vEnd - home) * p;
          c.fillStyle = `rgb(${lid.map((q) => Math.round(q)).join(',')})`;
          c.fillRect(u(socketX), v(home), u(socketX + eyeW) - u(socketX), v(lashTop) - v(home));
          c.imageSmoothingEnabled = false;
          c.drawImage(raw, socketX, lashY, eyeW, 1,
            u(socketX), v(lashTop), u(socketX + eyeW) - u(socketX), v(lashTop + 1) - v(lashTop));
          c.imageSmoothingEnabled = true;
        }
      }
      c.filter = 'none';
      c.imageSmoothingEnabled = false;
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  const setTune = (patch) => {
    const next = { ...faceTuneRef.current, ...patch, on: true };
    faceTuneRef.current = next;
    setFaceTune(next);
  };
  const applyFaceStyle = (patch) => {
    const next = { ...faceStyleRef.current, ...patch };
    faceStyleRef.current = next;
    setFaceStyle(next);
  };
  /* AtlasPicker 拖完就热更新：选区进 rig，3D 眼层下一帧按新孔/新虹膜绘制。
   * 不做镜像，左右眼各自从皮肤原位置取；镜像只是 ④ 的手动选项。 */
  const onAtlasChange = (kind, r) => {
    const cur = faceRectsRef.current;
    if (!cur || !sceneRef.current) return;
    const next = { ...cur, [kind]: { ...r } };
    faceRectsRef.current = next;
    setFaceRects(next);
    sceneRef.current.setFaceRects(next.eye, next.iris);
  };
  /* 把面板当前眼动/眨眼写进选中关键帧。TNPmeme 面板是「调完直接生效」，
   * 工作台需要能落盘，所以这里显式写当前帧，不偷偷改整条轨。 */
  const writeFaceKey = () => {
    const tr = customRef.current;
    if (!tr || !tr.keys.length) {
      setStatus('先在动作面板复制一个动作，再写眼部关键帧');
      return;
    }
    const i = Math.max(0, Math.min(selKey, tr.keys.length - 1));
    const f = faceTuneRef.current;
    let next = tr;
    next = setFace(next, i, 'gazeX', f.gazeX);
    next = setFace(next, i, 'gazeY', f.gazeY);
    next = setFace(next, i, 'blinkL', f.blinkL);
    next = setFace(next, i, 'blinkR', f.blinkR);
    applyCustom(next, 'face');
    setStatus(`眼部关键帧已写入第 ${i + 1} 帧`);
  };

  /* 时刻滑杆：只改场景里的 hour，下一帧就生效，不用重载世界。
   * load() 是空依赖的 useCallback，拿不到最新 state，所以另存一份 ref。 */
  const hourRef = useRef(hour);
  const setTimeOfDay = (h) => {
    const v = Math.max(0, Math.min(24, h));
    hourRef.current = v;
    setHour(v);
    const sc = sceneRef.current;
    if (sc) { sc.hour = v; sc.hourBase = v; }
  };
  /* 日夜循环：1.5 小时 / 秒，一整天 16 秒走完。起点取当前预览时刻，
   * 不然打开循环会从 0 点起跳（预览时钟 t=0 时就是 hourBase）。 */
  const setCycle = (on) => {
    setDayCycle(on);
    const sc = sceneRef.current;
    if (sc) { sc.dayRate = on ? 1.5 : 0; sc.hourBase = sc.hour; }
  };

  /* 载入世界（scene 已经就绪时） */
  const load = useCallback(async (sceneArg) => {
    const scene = sceneArg || sceneRef.current;
    if (!scene) return;
    setBusy(true); setProgress(0); setStatus('载入资源…');
    try {
      /* ?loadradius= 只影响首次载入（用来演示流式加载：先载一小块，其余靠 stream 补） */
      const lr = parseInt(new URLSearchParams(location.search).get('loadradius'), 10);
      const s = await scene.load({
        radius: Number.isFinite(lr) ? Math.max(1, Math.min(12, lr)) : radiusRef.current,
        regions: DEFAULT_REGIONS,
        onProgress: (p, msg) => { setProgress(p); setStatus(msg); },
      });
      scene.hour = hourRef.current;
      const skin = await loadSkin(playerRef.current);
      skinPixelsRef.current = skin;
      scene.setSkin(skin);
      const sp = scene.world.findSpawn() || { x: 0, z: 0, y: scene.world.topSolid(0, 0) ?? 64 };
      if (!pinRef.current.char) charRef.current.pos = [sp.x + 0.5, sp.y + 1, sp.z + 0.5];
      if (!pinRef.current.cam) { camRef.current.az = 0.75; camRef.current.el = 0.14; camRef.current.dist = playMode ? 4.0 : 5.6; }
      setStats(s);
      setStatus(`就绪 · ${s.backend} · ${s.chunks} 区块 / ${s.quads.toLocaleString()} 面`);
    } catch (e) {
      setStatus('失败：' + e.message);
    } finally {
      setBusy(false); setProgress(0);
    }
  }, []);

  /* 预览循环：先建后端，再自动载入一次 */
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    /* 分辨率缩放：`?scale=0.75` 让画布 backing store 小一圈，CSS 再拉满 —— 填充率吃紧时最划算的一刀 */
    const sc = Math.max(0.4, Math.min(1, Number(new URLSearchParams(location.search).get('scale')) || 1));
    canvas.width = Math.round(W * sc); canvas.height = Math.round(H * sc);
    canvas.style.width = '100%'; canvas.style.height = '100%';
    let scene = null, raf = 0, timer = 0, disposed = false;
    sceneRef.current = null;

    (async () => {
      try {
        scene = await WorldScene.create(canvas, { prefer });
        if (disposed) { scene.dispose(); return; }
        sceneRef.current = scene;
        setBackendInfo(scene.info());
        window.__mccam = {
          scene, info: scene.info(),
          video: { trackVideo, loadEngine, mediaPipeInfer, poseFromLandmarks, sampleVideo, canSeek, seekOnce, probeDuration },
          /* 撤销栈的只读窗口：无头测试要能看清「现在第几步、能不能退」，
           * 而不是靠数 UI 上的按钮状态去猜 */
          /* 洋葱皮：无头测试要能确认「开了之后到底画了几张、画在哪两个时刻」 */
          onion: {
            on: () => onionRef.current,
            ghosts: () => {
              const tr = customRef.current;
              const t = clockRef.current.t;
              if (!onionRef.current || clockRef.current.playing || !tr) return [];
              return ghostTimes(t, tr.duration, onionStepSec(onionStepRef.current))
                .map((g) => ({ t: g.t, side: g.side, tint: g.tint, parts: partsOf(onionPartRef.current) }));
            },
          },
          hist: {
            len: () => histRef.current.stack.length,
            redoLen: () => histRef.current.redo.length,
            key: () => histRef.current.key,
            undo: doUndo,
            redo: doRedo,
          },
        };
        /* 皮肤跟世界解耦：地形要等用户点「载入 / 重载」才拉（7.7 MB 的 .mca），
         * 但角色应该一打开就站在那儿——否则首屏只有一片天空，看着像坏了。 */
        try {
          const skin0 = await loadSkin(playerRef.current);
          skinPixelsRef.current = skin0;
          if (!disposed) scene.setSkin(skin0);
        } catch (e) { console.warn('[skin] 首屏皮肤加载失败：', e.message); }

        /* 生物图集（四种人形生物共用一张 128×128 方格图）：
         * 每次重新载入世界都补一遍——scene.load() 之后 VBO 是新的，图集也要跟上。 */
        try {
          const meta = await (await fetch('/entity/atlas.json')).json();
          const img = await blobToImage(await (await fetch('/entity/atlas.png')).blob());
          if (!disposed) {
            const c = document.createElement('canvas');
            c.width = meta.width; c.height = meta.height;
            const g = c.getContext('2d');
            g.drawImage(img, 0, 0);
            scene.setMobAtlas(meta, new Uint8Array(g.getImageData(0, 0, meta.width, meta.height).data));
          }
        } catch (e) { console.warn('[mobs] 图集加载失败：', e.message); }

        let frames = 0, last = performance.now(), prev = last, headTick = 0, ticking = false;
        /* rAF 调度 + 兜底：Chrome 在窗口失焦 / 远程桌面 / 省电模式下会把 rAF 完全停掉
         * （不是降到 1 fps，是 0）。此时页面状态一切正常、就绪，但画布永远停在黑屏。
         * 所以每次只挂一对「rAF + 250 ms 定时器」，谁先到谁推一帧；ticking 防重入。
         * ?raf=timer 直接走纯定时器（60 fps），用来在没有 rAF 的机器上验后端能不能出图。 */
        const timerOnly = new URLSearchParams(location.search).get('raf') === 'timer';
        const arm = () => {
          if (disposed) return;
          cancelAnimationFrame(raf);
          clearTimeout(timer);
          if (!timerOnly) raf = requestAnimationFrame(tick);
          timer = setTimeout(tick, timerOnly ? 16 : 250);
        };
        const tick = () => {
          if (disposed || ticking) return;
          ticking = true;
          /* 控制器等到渲染器真的跑起来再挂：那时 sceneRef 已经有值，canvas 也拿到了 */
          if (playMode && sceneRef.current && !padRef.current) {
            padRef.current = attachPlayerController({
              scene: sceneRef.current, charRef, camRef, inv: invRef.current, window, canvas: canvasRef.current,
              onChange: (inv) => { setHbSel(inv.selected); setHbVersion((v) => v + 1); },
            });
            window.__pad = padRef.current;
            window.__game = padRef.current;
          }
          const { az, el, dist } = camRef.current;
          const { pos, yaw } = charRef.current;
          const clk = clockRef.current;
          const now0 = performance.now();
          /* 单帧最多推进 0.5 s：切标签页回来别让角色瞬移一大段。
           * 别压低到 0.1 —— 软件渲染只有 4~6 fps，会被这个上限拖慢成慢动作。 */
          if (clk.playing) {
            clk.t += Math.min(0.5, (now0 - prev) / 1000);
            /* 不循环的轨道播到末尾就停：不求值成「永远停在最后一帧还显示在播」——
             * 那会让人以为暂停键坏了（点了没反应，因为它本来就停着） */
            const dl = durRef.current;
            if (!loopRef.current && dl > 0 && clk.t >= dl) {
              clk.t = dl;
              clk.playing = false;
              setPlaying(false);
            }
          }
          prev = now0;
          const t = clk.t;
          const look = [pos[0], pos[1] + lookYRef.current, pos[2]];
          /* 第三人称镜头碰撞（Camera.getMaxZoom）：操控模式下镜头被墙挡住就缩进来，
           * 轨道/取景模式不动——那是用户自己摆的机位，穿墙是刻意的。 */
          const back = [Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)];
          const fwd = [-Math.sin(az) * Math.cos(el), -Math.sin(el), -Math.cos(az) * Math.cos(el)];
          const cmode = playMode ? camModeRef.current : 1;
          const eyeH0 = charRef.current.eye ?? 1.62;
          const aspect0 = canvasRef.current ? canvasRef.current.width / canvasRef.current.height : 16 / 9;
          let camDist = dist;
          let eye;
          if (cmode === 0) {
            /* 第一人称：相机就在眼睛上，角色本体不画 */
            camDist = 0;
            eye = [pos[0], pos[1] + eyeH0, pos[2]];
          } else if (cmode === 2) {
            /* 正面第三人称：机位在镜头前方向前推，看向角色；碰撞用反方向射线 */
            camDist = playMode && sceneRef.current?.world
              ? clipCamera(sceneRef.current.world, look, fwd, dist, { fov: 0.9, aspect: aspect0 }).dist
              : dist;
            eye = [look[0] - fwd[0] * camDist, look[1] - fwd[1] * camDist, look[2] - fwd[2] * camDist];
          } else {
            camDist = playMode && sceneRef.current?.world
              ? clipCamera(sceneRef.current.world, look, back, dist, { fov: 0.9, aspect: aspect0 }).dist
              : dist;
            eye = [look[0] + back[0] * camDist, look[1] + back[1] * camDist, look[2] + back[2] * camDist];
          }
          const camView = cmode === 0 ? fwd : cmode === 2 ? [-fwd[0], -fwd[1], -fwd[2]] : [-back[0], -back[1], -back[2]];
          try {
            const { pose, face } = buildPose(t);
            /* Camera.tickFov / AbstractClientPlayer.getFieldOfViewModifier：
             * modifier = (movementSpeed/0.1 + 1)/2 —— 疾跑属性 0.13 → 1.15，潜行 0.03 → 0.65。
             * 每 tick 往目标插 0.5（这里按真实 dt 折成连续形式），再按介质乘 0.85714287。 */
            {
              const fv = fovRef.current;
              const nowF = performance.now();
              const dtF = Math.min(0.2, (nowF - (fv.last || nowF)) / 1000);
              fv.last = nowF;
              const st = padRef.current?.state;
              const speedAttr = st?.sneaking ? 0.03 : st?.sprinting ? 0.13 : 0.1;
              const targetMod = (speedAttr / 0.1 + 1) / 2;
              const k = 1 - Math.pow(0.5, dtF / 0.05);
              fv.mod = Math.max(0.1, Math.min(1.5, fv.mod + (targetMod - fv.mod) * k));
              const med = sceneRef.current?.mediumAt ? sceneRef.current.mediumAt(eye) : null;
              fv.value = 0.9 * fv.mod * (med === 'water' || med === 'lava' ? 0.85714287 : 1);
            }
            if (sceneRef.current) {
              sceneRef.current.lastEye = eye;
              sceneRef.current.lastCamDist = camDist;
              sceneRef.current.lastFov = fovRef.current.value;
              sceneRef.current.lastCamMode = cmode;
            }
            /* 操控模式下把待机姿态叠上走路/挥臂：腿和手臂跟着速度摆，站定就回待机 */
            const poseRig = playMode && padRef.current?.walkPose ? padRef.current.walkPose(pose) : pose;
            /* 洋葱皮只在暂停时出现：播放中前后帧本来就一闪而过，叠影只会糊成一片 */
            const track = customRef.current;
            const ghosts = onionRef.current && !clk.playing && track
              ? ghostTimes(t, track.duration, onionStepSec(onionStepRef.current))
                .map((g) => ({ pose: buildPose(g.t).pose, tint: g.tint, parts: partsOf(onionPartRef.current) }))
              : null;
            /* 视线给选中框和挖方块用：玩家眼睛 + 相机正前方（轨道机位只是绕着看） */
            const ce = Math.cos(el);
            const eyeH = charRef.current.eye ?? 1.62;
            const lookRay = { origin: [pos[0], pos[1] + eyeH, pos[2]], dir: camView };
            scene.render({
              eye, target: cmode === 0 ? [eye[0] + fwd[0], eye[1] + fwd[1], eye[2] + fwd[2]] : look,
              fov: fovRef.current.value, charPos: pos, charYaw: yaw, pose: poseRig, face, ghosts, t, look: lookRay,
              charVisible: cmode !== 0,
            });
          } catch (err) {
            /* 设备在运行中丢失（驱动崩溃 / SwiftShader 掉线）：换 canvas 退 WebGL2 */
            console.error('[render]', err);
            if (scene.backendName === 'webgpu' && prefer !== 'webgl2') {
              setStatus('WebGPU 运行中断，切 WebGL2：' + err.message);
              setPrefer('webgl2');
              setMount((m) => m + 1);
            } else {
              setStatus('渲染中断：' + err.message);
            }
            ticking = false;
            return;
          }
          frames++;
          const now = performance.now();
          if (now - last > 500) { setFps((frames * 1000) / (now - last)); frames = 0; last = now; }
          /* 播放头每 100 ms 回写一次：60 fps 逐帧 setState 会把整个面板重渲染 */
          if (now - headTick > 100) {
            headTick = now;
            /* 挖掘进度：只在按住时更新，松手会自动回到 0 */
            const dg = scene.dig;
            setDigPct(dg ? Math.min(1, dg.progress) : 0);
            const d = durRef.current;
            /* 只有**在播**时才取模。暂停时也取模的话，把播放头拖到正好等于
             * duration 会被写成 0 —— 也就是拖到最右端就弹回开头。 */
            const wrap = loopRef.current && clk.playing && d > 0;
            setPlayhead(wrap ? clk.t % d : Math.min(Math.max(clk.t, 0), d || clk.t));
            /* 播放中让播放头留在可视范围里：放大到 ×4 以上时，
             * 4 秒的轨道只有 1 秒在屏幕上，不跟就看着播放头跑出画外 */
            if (clk.playing) revealTime(loopRef.current && d > 0 ? clk.t % d : Math.min(clk.t, d || clk.t));
          }
          ticking = false;
          arm();
        };
        arm();
        /* 不自动拉 region：7.7MB 的 .mca 只在真正要看世界时才值得下载 */
        setStatus('就绪 · 点「载入 / 重载」拉取世界');
        setReady(true);
      } catch (e) {
        /* WebGPU 初始化失败会把 canvas 绑死，换一张新 canvas 用 WebGL2 重来 */
        if (e.poisoned && prefer !== 'webgl2') {
          setStatus(`WebGPU 不可用，回退 WebGL2：${e.message}`);
          setPrefer('webgl2');
          setMount((m) => m + 1);
        } else {
          setStatus('渲染初始化失败：' + e.message);
        }
      }
    })();

    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
      clearTimeout(timer);
      scene?.dispose();
    };
  }, [prefer, mount, load]);

  const applySkin = async () => {
    const scene = sceneRef.current;
    if (!scene) return;
    scene.setSkin(await loadSkin(playerRef.current));
    setStatus('皮肤已更新');
  };

  const upload = async (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    const img = await blobToImage(f);
    sceneRef.current?.setSkin(decodeSkin(img));
    setStatus('载入本地皮肤');
  };

  const renderMp4 = async () => {
    const scene = sceneRef.current;
    if (!scene || busy) return null;
    setBusy(true); setProgress(0);
    /* 一次导出最多几十秒，中途没有退路就只能刷新页面（视频追踪已经能取消了） */
    const ac = new AbortController();
    exportAbortRef.current = ac;
    const { pos, yaw } = charRef.current;
    const look = [pos[0], pos[1] + lookYRef.current, pos[2]];
    try {
      const secs = secRef.current;
      /* 机位在开录前取一次：录到一半拖滑杆不该让成片里的镜头跳 */
      const fixed = pinCamRef.current ? { ...camRef.current } : null;
      const { blob, ms } = await encodeCanvas(scene.canvas, {
        seconds: secs, fps: fpsRef.current, bitrate: fpsRef.current >= 60 ? 14e6 : 9e6,
        blit: scene.backendName === 'webgpu',
        signal: ac.signal,
        onProgress: (p) => setProgress(p),
        draw: (t) => {
          const k = secs > 0 ? t / secs : 0;
          const az = fixed ? fixed.az : 0.55 + (1.75 - 0.55) * ease(k);
          const dist = fixed ? fixed.dist : 11.5 - 4.7 * ease(k);
          const el = fixed ? fixed.el : 0.32 - 0.16 * ease(k);
          const eye = [look[0] + Math.sin(az) * Math.cos(el) * dist, look[1] + Math.sin(el) * dist, look[2] + Math.cos(az) * Math.cos(el) * dist];
          const { pose, face } = buildPose(t + 0.35);   /* 成片起手错开一点，别一开机就眨 */
          scene.render({
            eye, target: look, charPos: pos, charYaw: yaw,
            /* 成片固定带一点低头，比纯正视更有镜头感 */
            pose: { ...pose, head: { ...pose.head, rx: pose.head.rx + 5.5 / DEG } },
            face,
            t,
          });
        },
      });
      return { blob, ms };
    } catch (e) {
      if (e && e.name === 'AbortError') { setStatus('导出已取消'); return null; }
      setStatus('导出失败：' + e.message);
      return null;
    } finally {
      if (exportAbortRef.current === ac) exportAbortRef.current = null;
      setBusy(false); setProgress(0);
    }
  };

  /* 单帧 PNG：MP4 是有损的，缩略图、对比图、发群里都要一张干净的静帧。
   * 同步 toDataURL —— 中间不能有 await，否则下一帧已经画上去了，
   * 存下来的就不是播放头那一刻了。 */
  const snapshotPng = () => {
    const scene = sceneRef.current;
    if (!scene || busy) return;
    try {
      const { pos, yaw } = charRef.current;
      const cam = { ...camRef.current };
      const t = Math.min(playhead, durRef.current || playhead);
      const look = [pos[0], pos[1] + lookYRef.current, pos[2]];
      const eye = [
        look[0] + Math.sin(cam.az) * Math.cos(cam.el) * cam.dist,
        look[1] + Math.sin(cam.el) * cam.dist,
        look[2] + Math.cos(cam.az) * Math.cos(cam.el) * cam.dist,
      ];
      const { pose, face } = buildPose(t);
      scene.render({ eye, target: look, charPos: pos, charYaw: yaw, pose, face, t });
      const url = scene.canvas.toDataURL('image/png');
      const a = document.createElement('a');
      a.href = url;
      a.download = `mccam_${t.toFixed(2)}s.png`;
      a.click();
      setStatus(`已保存当前帧 ${t.toFixed(2)}s · PNG`);
    } catch (e) {
      setStatus('单帧 PNG 失败：' + e.message);
    }
  };

  /* 加载一段语音：解码 → 混单声道 → 切音节。不解码就没法知道「哪一刻在说话」 */
  const loadVoice = async (e) => {
    const f = e.target.files && e.target.files[0];
    if (!f) return;
    try {
      const raw = await f.arrayBuffer();
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) { setStatus('这个浏览器没有 WebAudio，读不了音频'); return; }
      const ac = new AC();
      const ab = await ac.decodeAudioData(raw);
      try { await ac.close(); } catch { /* 有些实现关不掉，不影响分析 */ }
      const n = ab.length;
      const mono = new Float32Array(n);
      for (let c = 0; c < ab.numberOfChannels; c++) {
        const d = ab.getChannelData(c);
        for (let i = 0; i < n; i++) mono[i] += d[i] / ab.numberOfChannels;
      }
      const onsets = findOnsets(mono, ab.sampleRate);
      voiceRef.current = { name: f.name, onsets, dur: ab.duration };
      setVoice({ name: f.name, n: onsets.length, dur: ab.duration });
      setStatus(`语音：${f.name} · ${onsets.length} 个音节 / ${ab.duration.toFixed(1)}s —— 勾上「说话」听节奏`);
    } catch (err) {
      voiceRef.current = null; setVoice(null);
      setStatus('这段音频解不开：' + (err && err.message ? err.message : err));
    }
  };

  /* 把说话点头烘进轨道：整条重采样成 20 fps，之后它就是一串普通关键帧，
   * 能进导出、能进本地库、也能再手改 */
  const doBakeSpeak = () => {
    const cur = customRef.current;
    if (!cur) { setStatus('先有一份可编辑的动作，再烘'); return; }
    const v = voiceRef.current;
    const voiceOn = !!(v && v.onsets && v.onsets.length);
    /* 语音驱动的音节只有 100~200ms，20 fps 采不到顶点，30 fps 才够 */
    const next = bakeSpeak(cur, evaluateTrack, {
      fps: voiceOn ? 30 : 20,
      amount: speakAmtRef.current, rate: SPEAK_RATE, seed: SPEAK_SEED,
      source: voiceOn ? 'voice' : 'beat',
      pitch: voiceOn ? (t) => speakFromOnsets(t, v.onsets, { amount: speakAmtRef.current }) : undefined,
    });
    endGesture(histRef.current);
    applyCustom(next, 'speak-bake');
    setStatus(`已烘说话点头：${next.keys.length} 帧 / ${next.duration.toFixed(2)}s · 幅度 ${speakAmtRef.current.toFixed(2)}rad`);
  };

  const exportMp4 = async () => {
    const r = await renderMp4();
    if (!r) return;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(r.blob);
    a.download = 'mccam_world.mp4';
    a.click();
    setStatus(`导出完成 · ${fpsRef.current}fps · ${(r.blob.size / 1048576).toFixed(1)}MB · ${(r.ms / 1000).toFixed(1)}s`);
  };

  /* 库变了就把选中项拉回一条存在的（删掉当前项、刷新后空库都走这里） */
  useEffect(() => {
    if (!lib.length) { if (libPick) setLibPick(''); return; }
    if (!lib.some((e) => e.id === libPick)) setLibPick(lib[0].id);
  }, [lib]); // eslint-disable-line

  libRef.current = { lib: lib.map((e) => e.id), pick: libPick, names: lib.map((e) => e.name) };

  /* 背包开合：E 打开、E/Esc 关闭；打开时放开指针锁并暂停操控（原版开背包不会边跑边打） */
  useEffect(() => {
    if (!playMode) return undefined;
    const onKey = (e) => {
      if (e.code === 'KeyE' && !e.repeat) {
        e.preventDefault();
        setInvOpen((v) => !v);
      } else if (e.code === 'Escape') {
        setInvOpen(false);
      } else if (e.code === 'F5' && !e.repeat) {
        /* 原版 Camera.setup：背后 → 正面 → 第一人称 → 背后 */
        e.preventDefault();
        if (!invOpen) camModeRef.current = camModeRef.current === 1 ? 2 : camModeRef.current === 2 ? 0 : 1;
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [playMode]);

  useEffect(() => {
    const pad = padRef.current;
    if (!playMode || !pad) return;
    pad.setPaused(invOpen);
    if (invOpen) {
      document.exitPointerLock?.();
      setHbVersion((v) => v + 1);
    }
  }, [invOpen, playMode, ready]);

  useEffect(() => {
    window.__cam = (az, el, dist) => { pinRef.current.cam = true; camRef.current.az = az; camRef.current.el = el; camRef.current.dist = dist; };
    window.__paste = (n, x, y, z, k = 0) => sceneRef.current?.paste(n, x, y, z, k);
    window.__char = (x, y, z, yaw) => { pinRef.current.char = true; charRef.current.pos = [x, y, z]; charRef.current.yaw = yaw; };
    /* ?play=1 的控制器在 ready 之后由单独的 effect 挂（那时 sceneRef 才有值） */
    if (playMode && sceneRef.current && !padRef.current) {
      padRef.current = attachPlayerController({
        scene: sceneRef.current, charRef, camRef, inv: invRef.current, window, canvas: canvasRef.current,
        onChange: (inv, st) => { setHbSel(inv.selected); setHbVersion((v) => v + 1); window.__hint = st?.ticks; },
      });
      window.__pad = padRef.current;
      window.__game = padRef.current;
    }
    window.__charState = () => ({ ...charRef.current, cam: { ...camRef.current } });
    window.__prof = () => {
      const p = sceneRef.current?.prof;
      if (!p || !p.n) return null;
      const r = (v) => +(v / p.n).toFixed(2);
      return { frames: p.n, preMs: r(p.pre), drawMs: r(p.draw), totalMs: r(p.total), face: r(p.face), mobs: r(p.mobs), shad: r(p.shad), sky: r(p.sky) };
    };
    window.__profReset = () => { const sc = sceneRef.current; if (sc?.prof) sc.prof = null; };
    window.__dig = () => sceneRef.current?.dig || null;
    window.__digStart = (dx, dy, dz) => {
      const s = sceneRef.current; const c = charRef.current.pos;
      const eye = [c[0], c[1] + 1.62, c[2]];
      const n = Math.hypot(dx, dy, dz) || 1;
      return s.digStart(eye, [dx / n, dy / n, dz / n]);
    };
    window.__digTick = (n = 1) => { const s = sceneRef.current; let r = null; for (let i = 0; i < n; i++) r = s.digTick(); return r; };
    window.__pickLook = (reach = 4.5) => {
      const s = sceneRef.current;
      if (!s) return null;
      const { az, el, dist } = camRef.current;
      const c = charRef.current.pos;
      const look = [c[0], c[1] + 1.6, c[2]];
      const eye = [look[0] + Math.sin(az) * Math.cos(el) * dist, look[1] + Math.sin(el) * dist, look[2] + Math.cos(az) * Math.cos(el) * dist];
      const d = [look[0] - eye[0], look[1] - eye[1], look[2] - eye[2]];
      const n = Math.hypot(...d) || 1;
      return s.pickFrom(eye, d.map((v) => v / n), Math.max(reach, n + 1));
    };
    window.__world = () => ({ stats, scene: sceneRef.current });
    /* 调试：直接改一格方块 + 重建网格（无头取片摆头颅/方块实体样例用） */
    window.__block = (x, y, z, name, props = null) => sceneRef.current ? setBlock(sceneRef.current.world, x, y, z, name, props) : false;
    window.__rebuild = () => sceneRef.current?.rebuild();
    window.__lib = () => libRef.current;
    /* 生物调参：__mob('zombie', x, y, z, yaw, pose?) 往世界里放一只，返回当前数量 */
    window.__mob = (kind, x, y, z, yaw = 0, pose = {}, anim = null) => sceneRef.current?.addMob({ kind, x, y, z, yaw, pose, anim }) ?? 0;
    /* 让一只生物沿折线走：__walk('zombie', [[x,z],[x,z],…], 1.2, { loop:true, snap:true, y }) */
    window.__walk = (kind, points, speed = 1.2, opts = {}) => {
      const base = charRef.current?.pos || [0, 0, 0];
      const y = opts.y ?? base[1];
      /* 起点默认接在「现在」——否则 t 已经是几十秒，第一帧就走到终点被 clamp 了 */
      const start = opts.start ?? (sceneRef.current?.time || 0);
      return sceneRef.current?.addMob({
        kind, x: points[0][0], y, z: points[0][1], yaw: 0, pose: opts.pose || {},
        anim: { walk: speed, phase: 0 },
        motion: { path: points, speed, loop: opts.loop !== false, snap: opts.snap !== false, start },
      }) ?? 0;
    };
    /* 行为机：__agent('zombie', x, z, { sight, speed, hp }) 放一只有脑子的生物 */
    window.__agent = (kind, x, z, opts = {}) => {
      const sc = sceneRef.current;
      if (!sc) return 0;
      const gy = opts.y ?? (sc.world ? (sc.world.topSolid(Math.floor(x), Math.floor(z)) ?? 0) + 1 : 64);
      return sc.addMob({ kind, x, y: gy, z, yaw: opts.yaw ?? 0, brain: { ...opts } });
    };
    window.__hit = (i, dmg = 1) => sceneRef.current?.hit(i, dmg) ?? null;
    window.__brain = (i) => sceneRef.current?.mobs[i]?.brainState ?? null;

    /* 动作片段：__clip(0, 'death') 让第 0 只生物躺下；传 null 取消 */
    window.__clip = (i, name, at, phase = null) => sceneRef.current?.setClip(i, name, at, phase) ?? null;
    window.__clearMobs = () => { sceneRef.current?.clearMobs(); return 0; };
    window.__mobs = () => sceneRef.current?.mobs ?? [];
    window.__mobBones = (kind, pose = {}) => Array.from(mobBones?.(kind, pose) || []);
    /* 面板不再自动拉 region（7.7 MB 的 .mca 只在真要看世界时才下）：无头取片得自己按「载入」。
       挂载那一刻 scene 还没建好（WebGPU 要等 adapter/device），此时 load() 会静默 return ——
       无头脚本只看得到“什么都不发生”。所以先等 sceneRef 落地，等不到就明确抛错。 */
    window.__load = async () => {
      for (let i = 0; i < 600 && !sceneRef.current; i++) await new Promise((r) => setTimeout(r, 50));
      if (!sceneRef.current) throw new Error('scene 未就绪，load() 无法执行');
      return load();
    };
    window.__fog = (a, b) => { if (sceneRef.current) sceneRef.current.fog = [a, b]; };
    window.__sec = (v) => { secRef.current = v; setSeconds(v); };
    /* 整循环对齐：不传参数只读，传 true 就按当前动作对齐一次（导出面板那个按钮的等价物） */
    /* 追踪精度档：读/写都走它，headless 测试要能确认选了 full 真的传下去了 */
    window.__trackTier = (id) => {
      if (id && isTier(id)) pickTier(id);
      return vidTierRef.current;
    };
    /* 选中第几帧：曲线视图的手柄、数值框都跟着它，headless 测试要能点名 */
    window.__selKey = (i) => { setSelKey(Math.max(0, i | 0)); };

    window.__alignLoops = (go) => {
      const d = durRef.current || 0;
      const r = alignToLoops(secRef.current, d);
      if (go) { secRef.current = r.seconds; setSeconds(r.seconds); }
      return { ...r, now: secRef.current };
    };
    window.__export = () => exportMp4();
    window.__pinCam = (v) => { pinCamRef.current = !!v; setPinCam(!!v); return pinCamRef.current; };
    window.__backend = () => ({ name: sceneRef.current?.backendName, info: backendInfo, caps, prefer });
    window.__probe = () => probe();
    /* 时刻调试：传小时数，返回当前值 */
    window.__time = (h) => { if (h != null) setTimeOfDay(h); return sceneRef.current?.hour; };
    window.__day = (rate) => { if (rate != null) setCycle(rate > 0); return sceneRef.current?.dayRate; };
    /* 姿态调试：改 idle 幅度 / 读当前参数，无头取图时用得上 */
    window.__idle = (o) => { Object.assign(idleRef.current, o); return { ...idleRef.current }; };
    window.__poseNow = () => buildPose(clockRef.current.t).pose;
    /* __bend({rleg:-1.2, rarm:0.8}) 锁死四肢折角（弧度）；传 null 交回动作/编辑器 */
    window.__bend = (b) => { bendForceRef.current = b ? { ...b } : null; return bendForceRef.current; };
    /* 表情调试：开关注释、读当前 gaze / blink */
    window.__face = (on) => { faceRef.current.on = !!on; setFaceOn(!!on); return { ...faceRef.current }; };
    window.__faceNow = () => buildPose(clockRef.current.t).face;
    /* 补洞验收：报当前贴图第一层还剩几个透明格子（0 = 干净）。
     * 皮肤在 decodeSkin 里已经补过，所以读的就是画到屏幕上的那份。 */
    window.__holes = () => {
      const sk = sceneRef.current?.lastSkin;
      return sk ? { holes: holeCount(sk), skin: sceneRef.current?.skinKey } : null;
    };

    /* L/R 传 null 解除强制；传数值就锁死在那个闭合量上，方便截睁眼/闭眼对比 */
    window.__blink = (L, R) => {
      blinkForceRef.current = L == null ? null : { L, R: R ?? L };
      return blinkForceRef.current;
    };
    window.__lookY = (v) => { lookYRef.current = v; return v; };
    window.__action = (id) => { pickAction(id || 'idle'); return actionRef.current; };
    window.__actionSmooth = (id) => { pickAction(id || 'idle', true); return actionRef.current; };
    /* __freeze(秒) 钉住时间；传 null 放开 */
    window.__freeze = (v) => {
      const c = clockRef.current;
      if (v == null) { c.playing = true; setPlaying(true); } else { c.t = v; c.playing = false; setPlaying(false); setPlayhead(durRef.current > 0 ? v % durRef.current : v); }
      return { t: c.t, playing: c.playing };
    };
    window.__clock = () => ({ ...clockRef.current, dur: durRef.current });
    window.__track = () => customRef.current;
    /* 曲线视图的命中框（方块 + 两个手柄端），只给无头验证用 */
    window.__curveHit = () => curveHitRef.current;
    window.__curveSel = () => curveSelRef.current;
    window.__play = (p) => { clockRef.current.playing = !!p; setPlaying(!!p); return clockRef.current.playing; };
    /* 视线调试：传 {x,y} 锁死 texel 位移（只给无头验证用），传 null 交回自动扫视 */
    window.__gaze = (g) => {
      gazeForceRef.current = g == null ? null : { x: g.x || 0, y: g.y || 0, ...(g.L ? { L: g.L } : {}), ...(g.R ? { R: g.R } : {}) };
      return gazeForceRef.current;
    };
    /* 无头取片：把 mp4 以 base64 交回，绕过浏览器下载目录 */
    /* 只验「编码器 + 封装」那一层：draw 不做事，所以同一帧编 N 次，
     * 不花 SwiftShader 的渲染时间（真机一次 2s 导出要 66s，全套回归扛不住） */
    window.__expFps = () => fpsRef.current;
    /* 无头测试塞一段合成波形：与真实路径共用 findOnsets */
    window.__voiceFromSamples = (arr, sr) => {
      const onsets = findOnsets(Float32Array.from(arr), sr);
      voiceRef.current = { name: 'test', onsets, dur: arr.length / sr };
      setVoice({ name: 'test', n: onsets.length, dur: arr.length / sr });
      return onsets;
    };
    window.__voiceNow = () => (voiceRef.current ? { n: voiceRef.current.onsets.length, name: voiceRef.current.name } : null);
    window.__encodeShort = async (sec = 0.4, fps = 30) => {
      const sc = sceneRef.current;
      if (!sc) return null;
      const r = await encodeCanvas(sc.canvas, {
        seconds: sec, fps, bitrate: 4e6, draw: () => {}, blit: sc.backendName === 'webgpu',
      });
      const buf = new Uint8Array(await r.blob.arrayBuffer());
      let s = '';
      for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
      return { size: buf.length, frames: r.frames, ms: r.ms, fps, b64: btoa(s) };
    };
    window.__exportB64 = async () => {
      const r = await renderMp4();
      if (!r) return null;
      const buf = new Uint8Array(await r.blob.arrayBuffer());
      let s = '';
      const CH = 0x8000;
      for (let i = 0; i < buf.length; i += CH) s += String.fromCharCode(...buf.subarray(i, i + CH));
      return { b64: btoa(s), size: buf.length, ms: r.ms, backend: sceneRef.current?.backendName };
    };
  }, [stats, backendInfo, caps, prefer]); // eslint-disable-line

  const cam = camRef.current;

  /* 尺子刻度：间距靠**实际像素**决定，不按时长拍脑袋。12 s 轨道上 13 个
   * 「12s」标签会叠死，所以先算每像素多少秒，再挑一个能把标签拉开的步长。 */
  const tickStep = (() => {
    if (!custom) return 1;
    const pps = Math.max(1, ktW) / Math.max(0.1, custom.duration);
    /* 只给整秒/半秒，不给 0.25：动作的刻度是 0.05 s，尺子上标到 0.25
     * 只会多出一堆小数点，反而看不清「现在是第几秒」。 */
    return [0.5, 1, 2, 5, 10, 20].find((s) => s * pps >= 44) || 20;
  })();
  const ticks = (() => {
    if (!custom) return [];
    const dur = Math.max(0.1, custom.duration);
    const out = [];
    for (let t = 0; t <= dur + 1e-9; t += tickStep) out.push(+t.toFixed(4));
    return out;
  })();

  return (
    <div className={`app${new URLSearchParams(location.search).get('embed') === '1' ? ' embedded' : ''}`}>
      <aside className="panel">
        <header>
          <h1>MCCamStudio</h1>
          <p className="sub">{backendInfo?.label || '…'} · 真实存档 · v26.1</p>
          <a className="crosslink" href="./struct.html">StructureStudio · 原版结构 →</a>
          <a className="crosslink" href="./entity.html">EntityStudio · 实体骨骼 →</a>
        </header>

        <section>
          <h2>渲染后端</h2>
          <div className="row">
            <select value={prefer} onChange={(e) => { setPrefer(e.target.value); rememberBackend(e.target.value); }}>
              <option value="auto">自动（WebGPU 优先）</option>
              <option value="webgpu">WebGPU</option>
              <option value="webgl2">WebGL2</option>
            </select>
            <span className="mono">{fps ? fps.toFixed(0) + ' fps' : ''}</span>
          </div>
          <p className="mono dim">{backendInfo?.renderer || '检测中…'}</p>
          <details>
            <summary>能力探测</summary>
            <pre className="mono caps">{JSON.stringify(caps, null, 1)}</pre>
          </details>
        </section>

        <section>
          <h2>世界</h2>
          <label>半径 {radius}
            <input type="range" min="2" max="6" step="1" value={radius} onChange={(e) => setRadius(+e.target.value)} />
          </label>
          <label>时刻 {hour.toFixed(1)} 时
            <input type="range" min="0" max="24" step="0.1" value={hour} onChange={(e) => setTimeOfDay(+e.target.value)} />
          </label>
          <div className="tp">
            {['x', 'y', 'z'].map((k) => (
              <input key={k} type="number" value={tp[k]} aria-label={k}
                onChange={(e) => setTp({ ...tp, [k]: +e.target.value })} />
            ))}
            <button onClick={() => {
              const c = charRef.current;
              if (c) c.pos = [tp.x, tp.y, tp.z];
            }}>传送</button>
          </div>
          <div className="tp">
            <select value={pasteName} onChange={(e) => setPasteName(e.target.value)} aria-label="结构">
              {['plains_house', 'campsite', 'desert_well', 'end_tower', 'watchtower', 'accessory'].map((n) => (
                <option key={n} value={n}>{n}</option>
              ))}
            </select>
            <select value={pasteYaw} onChange={(e) => setPasteYaw(+e.target.value)} aria-label="旋转">
              {[0, 90, 180, 270].map((d) => (
                <option key={d} value={d / 90}>{d}°</option>
              ))}
            </select>
            <button onClick={async () => {
              const c = charRef.current;
              if (!c) return;
              const [x, y, z] = c.pos;
              await sceneRef.current?.paste(pasteName, Math.round(x) + 4, Math.round(y), Math.round(z) + 4, pasteYaw);
            }}>贴到面前</button>
          </div>
          <label className="check">
            <input type="checkbox" checked={dayCycle} onChange={(e) => setCycle(e.target.checked)} />
            {' '}日夜循环
          </label>
          <button onClick={() => load()} disabled={busy}>载入 / 重载</button>
          <p className="status">{status}</p>
          {busy && progress > 0 && <div className="bar"><i style={{ width: `${progress * 100}%` }} /></div>}
          {stats && (
            <p className="mono">
              {stats.chunks} chunks · {stats.quads.toLocaleString()} quads<br />
              load {stats.loadMs.toFixed(0)}ms · mesh {stats.meshMs.toFixed(0)}ms · light {(stats.lightMs || 0).toFixed(0)}ms<br />
              vram {stats.mb.toFixed(1)}MB
            </p>
          )}
        </section>

        <section>
          <h2>角色</h2>
          <div className="row">
            <input value={player} onChange={(e) => setPlayer(e.target.value)} placeholder="character / Steve / 网络名" />
            <button onClick={applySkin}>取皮肤</button>
          </div>
          <input type="file" accept="image/png" onChange={upload} />
          <label>转头幅度 {(head * 100).toFixed(0)}%
            <input type="range" min="0" max="0.3" step="0.01" value={head} onChange={(e) => { const v = +e.target.value; headRef.current = v; idleRef.current.headDeg = v * DEG; setHead(v); }} />
          </label>
          <label className="check">
            <input type="checkbox" checked={faceOn} onChange={(e) => { faceRef.current.on = e.target.checked; setFaceOn(e.target.checked); }} />
            {' '}眨眼 / 眼动
          </label>
          <section className="face-panel">
            <h2>面部 / 眼动</h2>

            {/* 直接照 TNPmeme：64×64 原皮肤图集，不是另画眼睛。
                蓝框选整条眼带，红框选一只虹膜；拖完就热更新三层眼。 */}
            <div className="atlas-block">
              <div className="face-seg">
                <button aria-pressed={atlasActive === 'eye'} className={atlasActive === 'eye' ? 'on' : ''}
                  onClick={() => setAtlasActive('eye')}>眼睛区域</button>
                <button aria-pressed={atlasActive === 'iris'} className={atlasActive === 'iris' ? 'on' : ''}
                  onClick={() => setAtlasActive('iris')}>虹膜区域</button>
              </div>
              {faceAtlas
                ? <AtlasPicker base={faceAtlas.base} eyeRect={faceRects?.eye} irisRect={faceRects?.iris}
                    active={atlasActive} onChange={onAtlasChange} />
                : <p className="mono dim">载入皮肤后显示 64×64 图集</p>}
              <div className="face-seg" style={{ marginTop: 6 }}>
                <button aria-pressed={faceStyle.irisLock !== false} className={faceStyle.irisLock !== false ? 'on' : ''}
                  onClick={() => applyFaceStyle({ irisLock: true })}>虹膜间距锁定</button>
                <button aria-pressed={faceStyle.irisLock === false} className={faceStyle.irisLock === false ? 'on' : ''}
                  onClick={() => applyFaceStyle({ irisLock: false })}>间距可调</button>
              </div>
              {faceStyle.irisLock === false && (
                <div className="face-sl"><b>间距</b>
                  <input type="range" min="0" max="2" step="0.1" value={faceStyle.irisGap}
                    onChange={(e) => applyFaceStyle({ irisGap: +e.target.value })} />
                  <output>+{faceStyle.irisGap.toFixed(1)}</output>
                </div>
              )}
              <p className="mono dim">
                {faceRects
                  ? `眼 ${faceRects.eye.w}×${faceRects.eye.h} · 虹膜 ${faceRects.iris.w}×${faceRects.iris.h}　拖动框选`
                  : '拖动框选；虹膜决定位移与眼球颜色'}
              </p>
            </div>

            <div className="face-preview">
              <canvas ref={facePrevRef} width="168" height="168" aria-label="面部放大预览" />
              <p className="mono dim">实时眼层 · 8×8 真实皮肤像素</p>
              {rigInfo && <p className="mono dim">眼带 y{rigInfo.row} · 虹膜 ({rigInfo.iris.x},{rigInfo.iris.y}) {rigInfo.iris.w}×{rigInfo.iris.h}</p>}
            </div>

            <div className="face-block">
              <div className="face-block-head">
                <b>① 视线</b>
                <button className={faceTune.on ? '' : 'on'} onClick={() => {
                  const next = { ...faceTuneRef.current, on: false };
                  faceTuneRef.current = next; setFaceTune(next);
                }}>自动</button>
              </div>
              <div className="face-sl"><b>X</b>
                <input type="range" min="-1" max="1" step="0.01" value={faceTune.gazeX}
                  onChange={(e) => setTune({ gazeX: +e.target.value })} />
                <output>{faceTune.gazeX.toFixed(2)}</output>
              </div>
              <div className="face-sl"><b>Y</b>
                <input type="range" min="-1" max="1" step="0.01" value={faceTune.gazeY}
                  onChange={(e) => setTune({ gazeY: +e.target.value })} />
                <output>{faceTune.gazeY.toFixed(2)}</output>
              </div>
            </div>

            <div className="face-block">
              <div className="face-block-head"><b>② 闭眼</b><span className="mono dim">0 睁 · 1 闭</span></div>
              <div className="face-sl"><b>L</b>
                <input type="range" min="0" max="1" step="0.01" value={faceTune.blinkL}
                  onChange={(e) => setTune({ blinkL: +e.target.value })} />
                <output>{faceTune.blinkL.toFixed(2)}</output>
              </div>
              <div className="face-sl"><b>R</b>
                <input type="range" min="0" max="1" step="0.01" value={faceTune.blinkR}
                  onChange={(e) => setTune({ blinkR: +e.target.value })} />
                <output>{faceTune.blinkR.toFixed(2)}</output>
              </div>
              <button className="face-key" onClick={writeFaceKey} title="把当前视线/眨眼写进选中的动作关键帧">
                写入当前关键帧
              </button>
            </div>

            <div className="face-block">
              <div className="face-block-head"><b>③ 睫毛 / 眼皮</b></div>
              <div className="face-seg">
                <button aria-pressed={faceStyle.lashMode === 'brow'} className={faceStyle.lashMode === 'brow' ? 'on' : ''}
                  onClick={() => applyFaceStyle({ lashMode: 'brow' })}>眉毛下滑</button>
                <button aria-pressed={faceStyle.lashMode === 'merged'} className={faceStyle.lashMode === 'merged' ? 'on' : ''}
                  onClick={() => applyFaceStyle({ lashMode: 'merged' })}>睫毛合并</button>
              </div>
              <div className="face-color">
                <label className="check"><input type="checkbox" checked={faceStyle.lidOn}
                  onChange={(e) => applyFaceStyle({ lidOn: e.target.checked })} /> 自定义眼皮色</label>
                <input type="color" value={faceStyle.lidHex} disabled={!faceStyle.lidOn}
                  onChange={(e) => applyFaceStyle({ lidHex: e.target.value })} />
              </div>
            </div>

            <div className="face-block">
              <div className="face-block-head"><b>④ 虹膜</b><span className="mono dim">默认原皮肤</span></div>
              <div className="face-seg">
                <button aria-pressed={faceStyle.irisMode === 'skin'} className={faceStyle.irisMode === 'skin' ? 'on' : ''}
                  onClick={() => applyFaceStyle({ irisMode: 'skin' })}>原皮肤</button>
                <button aria-pressed={faceStyle.irisMode === 'mirror'} className={faceStyle.irisMode === 'mirror' ? 'on' : ''}
                  onClick={() => applyFaceStyle({ irisMode: 'mirror' })}>镜像左眼</button>
              </div>
              <div className="face-sl"><b>加深</b>
                <input type="range" min="0" max="1" step="0.05" value={faceStyle.irisDark}
                  onChange={(e) => applyFaceStyle({ irisDark: +e.target.value })} />
                <output>{faceStyle.irisDark.toFixed(2)}</output>
              </div>
              <div className="face-sl"><b>对齐</b>
                <input type="range" min="-0.5" max="0.5" step="0.01" value={faceStyle.irisAlign}
                  onChange={(e) => applyFaceStyle({ irisAlign: +e.target.value })} />
                <output>{faceStyle.irisAlign.toFixed(2)}</output>
              </div>
              <p className="mono dim">对齐调虹膜在 2×2 眼窝里的静止位置；视线仍独立。</p>
            </div>
          </section>
          <label className="check" title="MC 的脸只有 8×8，嘴表达不了「在说话」；动画圈的做法是每个音节点一下头">
            <input type="checkbox" checked={speakOn}
              onChange={(e) => { speakRef.current = e.target.checked; setSpeakOn(e.target.checked); }} />
            {' '}说话（上下点头，不靠嘴形）
          </label>
          {speakOn && (
            <label>点头幅度 {speakAmt.toFixed(2)}rad
              <input type="range" min="0.03" max="0.22" step="0.01" value={speakAmt}
                onChange={(e) => { const v = +e.target.value; speakAmtRef.current = v; setSpeakAmt(v); }} />
            </label>
          )}
          <div className="row voice">
            <input type="file" accept="audio/*" title="载入一段语音，点头会跟着音节走"
              onChange={loadVoice} />
            {voice ? (
              <>
                <span className="mono dim">{voice.n} 音节 · {voice.dur.toFixed(1)}s</span>
                <button onClick={() => { voiceRef.current = null; setVoice(null); setStatus('已清除语音，回到节拍合成'); }}>清除</button>
              </>
            ) : (
              <span className="mono dim">没载语音 → 用节拍合成</span>
            )}
          </div>
          <label>动作
            <select data-act="action" value={action} onChange={(e) => pickAction(e.target.value, true)}>
              {ACTION_OPTIONS.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
              {custom && <option value="custom">自定义 · {custom.name}</option>}
            </select>
          </label>
          <div className="row">
            <button onClick={() => vidRef.current && vidRef.current.click()} disabled={!!vidBusy}>
              {vidBusy || '视频动作追踪'}
            </button>
            {vidBusy && (
              <button className="stop" title="停止抽帧（已经抽到的帧不会保留）"
                onClick={() => vidAbortRef.current?.abort()}>取消</button>
            )}
            <input ref={vidRef} type="file" accept="video/*" style={{ display: 'none' }} onChange={onVideo} />
          </div>
          <div className="row seg" title="轻量 5.6 MB / Full 9.4 MB，两个都随页面本地加载；换档会重建引擎">
            <span className="mono dim">精度</span>
            {TRACK_TIERS.map((t) => (
              <button key={t.id} className={vidTier === t.id ? 'on' : ''}
                disabled={!!vidBusy}
                title={t.note}
                onClick={() => pickTier(t.id)}>
                {t.label}
              </button>
            ))}
          </div>
          <label className="check">
            <input
              type="checkbox"
              checked={vidMirror}
              onChange={(e) => { vidMirrorRef.current = e.target.checked; setVidMirror(e.target.checked); }}
            />
            {' '}镜像（背朝/侧身时勾上，左右互换）
          </label>
          {vidErr && <p className="err">{vidErr}</p>}
        </section>

        <section>
          <h2>时间轴</h2>
          <div className="row">
            <button onClick={() => { clockRef.current.playing = !playing; setPlaying(!playing); }}>
              {playing ? '暂停' : '播放'}
            </button>
            <button onClick={() => { clockRef.current.t = 0; setPlayhead(0); }}>回到开头</button>
            <span className="mono">{playhead.toFixed(2)} / {durRef.current.toFixed(2)}s</span>
          </div>
          <label className="check">
            <input type="checkbox" checked={loopOn} onChange={(e) => toggleLoop(e.target.checked)} disabled={action === 'idle'} />
            {' '}循环（关掉就只播一遍，到末尾停住）
          </label>
          <div className="scrub">
            <input type="range" min="0" max={durRef.current} step="0.01"
              value={Math.min(playhead, durRef.current)}
              onChange={(e) => scrub(+e.target.value)} />
            <div className="ticks">
              {(ACTION_BY_ID[action]?.keys || []).map((k, i) => (
                <i key={i} style={{ left: `${(k.t / durRef.current) * 100}%` }} />
              ))}
            </div>
          </div>
          <p className="mono dim">
            导出 {seconds}s · 关键帧 {(activeTrack()?.keys || []).length}
            {activeTrack()?.loop ? ' · 循环' : ''}
          </p>
        </section>

        <section>
          <h2>本地动作库</h2>
          <div className="row lib">
            <input value={libName} placeholder={custom ? custom.name : '动作名'}
              onChange={(e) => setLibName(e.target.value)} />
            <button onClick={saveLib} disabled={!custom} title={custom ? '存进浏览器，刷新之后还在' : '先复制/导入一份可编辑的动作'}>存到本地</button>
          </div>
          <div className="row">
            <select value={libPick} onChange={(e) => setLibPick(e.target.value)} disabled={!lib.length}>
              {!lib.length && <option value="">（还没有存过动作）</option>}
              {lib.map((e) => <option key={e.id} value={e.id}>{entryLabel(e)}</option>)}
            </select>
            <button onClick={loadLib} disabled={!libPick}>载入</button>
            <button className="stop" onClick={delLib} disabled={!libPick}>删</button>
          </div>
        </section>

        <section>
          <details className="editor" open={!!custom}>
            <summary>关键帧编辑{custom ? ` · ${custom.keys.length} 帧` : ''}</summary>
            {!custom ? (
              <>
                <p className="mono dim">先在上面选一个内置动作，再复制成可编辑副本</p>
                <button disabled={!ACTION_BY_ID[action]} onClick={() => { applyCustom(cloneTrack(ACTION_BY_ID[action])); setSelKey(0); }}>
                  复制「{ACTION_BY_ID[action]?.name || '—'}」
                </button>
              </>
            ) : (
              <>
                <div className="row ktz">
                  <span className="mono">轨道 ×{zoom}</span>
                  <button onClick={() => setZoom((z) => Math.max(1, z / 2))} disabled={zoom <= 1}
                    title="缩到能看全整条轨道">缩小</button>
                  <button onClick={() => setZoom((z) => Math.min(16, z * 2))} disabled={zoom >= 16}
                    title="放大到帧与帧不再重叠（50 帧的追踪结果需要它）">放大</button>
                </div>
                <div className="ktscroll" ref={ktsRef}>
                  <div className="kt-inner" ref={ktInnerRef} style={{ width: `${zoom * 100}%` }}>
                    <div className="kt-ruler">
                      {ticks.map((t, i) => (
                        <span key={t} className={i === ticks.length - 1 && t > 0 ? 'last' : ''}
                          style={i === ticks.length - 1 && t > 0
                            /* 最后一格右对齐：左对齐会被右边界裁掉半截 */
                            ? { right: 2, left: 'auto' }
                            : { left: `${(t / Math.max(custom.duration, 1e-6)) * 100}%` }}>
                          {`${+t.toFixed(2)}s`}
                        </span>
                      ))}
                    </div>
                    <div className="keytrack" ref={ktRef}
                      onPointerDown={ktDown} onPointerMove={ktMove}
                      onPointerUp={ktUp} onPointerCancel={ktUp}
                      title="拖帧改时间 · Shift 点选多帧 · 拖任一选中帧整组平移 · 点空白定位播放头">
                      {custom.keys.map((k, i) => (
                        <i key={i} data-key={i}
                          title={k.t.toFixed(2) + 's · ' + (EASE_MODES.find((m) => m.id === (k.ease || 'smooth')) || {}).label}
                          className={'kt-key e-' + (k.ease || 'smooth') + (i === selKey ? ' on' : selExtra.includes(i) ? ' on2' : '')}
                          style={{ left: `${(k.t / Math.max(custom.duration, 1e-6)) * 100}%` }} />
                      ))}
                      <i className="kt-ph"
                        style={{ left: `${(Math.min(playhead, custom.duration) / Math.max(custom.duration, 1e-6)) * 100}%` }} />
                    </div>
                  </div>
                </div>
                <div className="kf-list" ref={kfListRef}>
                  {custom.keys.map((k, i) => (
                    <button key={i} className={'kf' + (i === selKey ? ' on' : selExtra.includes(i) ? ' on2' : '')}
                      onClick={(e) => {
                        if (e.shiftKey) { setSelExtra((xs) => (xs.includes(i) ? xs.filter((x) => x !== i) : [...xs, i])); return; }
                        setSelKey(i);
                        setSelExtra([]);
                        /* 放大时点第 40 帧要能看到它 —— 顺带把播放头也挪过去 */
                        revealTime(k.t);
                        scrub(Math.round(k.t * 100) / 100);
                      }}>
                      {k.t.toFixed(2)}
                    </button>
                  ))}
                </div>
                <div className="curve-head">
                  <label className="check" title="同一根骨骼的所有通道一起画，各轴按自己的值域归一；点图例切轴">
                    <input type="checkbox" checked={curveAll} onChange={(e) => setCurveAll(e.target.checked)} />
                    {' '}总览
                  </label>
                  <span className="mono">曲线</span>
                  <select value={cch ? cch.id : ''} onChange={(e) => setCurveCh(e.target.value)}
                    title="看哪个通道的走势（只列轨道里真正动过的通道）">
                    {!curveChannels.length && <option value="">这个动作没有可看的通道</option>}
                    {curveChannels.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
                  </select>
                  <button disabled={!cch} title="把这一帧的切线恢复成自动"
                    onClick={() => {
                      const next = clearTangent(customRef.current, selKey, cch.bone, cch.axis);
                      if (next === customRef.current) { setStatus('这一帧本来就是自动切线'); return; }
                      applyCustom(next);
                      setStatus(`第 ${selKey + 1} 帧 切线恢复自动`);
                    }}>自动</button>
                </div>
                <canvas className="curve" ref={curveCvRef}
                  onPointerDown={curveDown} onPointerMove={curveMove}
                  onPointerUp={curveUp} onPointerCancel={curveUp}
                  title="拖方块改这一帧的值 · 拖两端的小圆改切线：左圈管进来那一段，右圈管出去那一段（相邻段自动切成样条）" />
                <div className="curve-ops">
                  <label className="num">值
                    <input type="number" step="0.01" value={curveDraft.v} disabled={!cch}
                      onFocus={() => { curveTypingRef.current = true; }}
                      onChange={(e) => setCurveDraft((d) => ({ ...d, v: e.target.value }))}
                      onBlur={() => { curveTypingRef.current = false; applyDraft('v'); }}
                      onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
                  </label>
                  <label className="num">切线
                    <input type="number" step="0.05" value={curveDraft.m} disabled={!cch}
                      onFocus={() => { curveTypingRef.current = true; }}
                      onChange={(e) => setCurveDraft((d) => ({ ...d, m: e.target.value }))}
                      onBlur={() => { curveTypingRef.current = false; applyDraft('m'); }}
                      onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
                  </label>
                  {hvNow && (
                    <span className="mono dim" title="左臂（进来那一段）/ 右臂（出去那一段）的斜率，小数点后两位">
                      ←{hvNow.mIn.toFixed(2)} | {hvNow.mOut.toFixed(2)}→
                    </span>
                  )}
                  {hvNow?.split && (
                    <button title="把右臂的斜率写到两侧，这一帧回到一条直线"
                      onClick={() => {
                        applyCustom(setTangent(customRef.current, selKey, cch.bone, cch.axis, hvNow.mOut, 'both'), 'tanboth' + selKey);
                        setStatus(`第 ${selKey + 1} 帧 两侧同值 ${hvNow.mOut.toFixed(2)}/s`);
                      }}>两侧同值</button>
                  )}
                  <button title="选中的帧在这个通道上整体抬 0.05" onClick={() => nudge(0.05)}>抬</button>
                  <button title="选中的帧在这个通道上整体压 0.05" onClick={() => nudge(-0.05)}>压</button>
                </div>
                <label className="check onion">
                  <input type="checkbox" checked={onion}
                    onChange={(e) => { onionRef.current = e.target.checked; setOnion(e.target.checked); }} />
                  {' '}洋葱皮
                  <span className="mono dim">
                    {onion ? '前冷后暖（播放时自动隐藏）' : '叠出前后各一帧，看动作接不接得上'}
                  </span>
                </label>
                {onion && (
                  <div className="row onion-step">
                    {ONION_STEPS_FRAMES.map((n) => (
                      <button key={n} className={onionStep === n ? 'on' : ''}
                        title={`前后各 ${n} 帧（${(n / 20).toFixed(2)}s）`}
                        onClick={() => {
                          onionStepRef.current = n; setOnionStep(n);
                          try { localStorage.setItem('mccam.onionStep', String(n)); } catch { /* 无痕窗口 */ }
                        }}>
                        {n} 帧
                      </button>
                    ))}
                    <span className="mono dim">{onionStepSec(onionStep).toFixed(2)}s</span>
                  </div>
                )}
                {onion && (
                  <div className="row onion-part">
                    <select value={onionPart} title="只叠这些部位；其余部位在叠影里不画"
                      onChange={(e) => { onionPartRef.current = e.target.value; setOnionPart(e.target.value); }}>
                      {ONION_PARTS.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                    </select>
                    <span className="mono dim">只叠</span>
                  </div>
                )}
                <div className="row">
                  <button onClick={addKeyHere}>在 {playhead.toFixed(2)}s 插帧</button>
                  <button disabled={custom.keys.length <= selAll.length}
                    onClick={() => {
                      const next = removeKeys(customRef.current, selAll);
                      applyCustom(next);
                      setSelKey(Math.max(0, Math.min(selKey, next.keys.length - 1)));
                      setSelExtra([]);
                    }}>
                    {selAll.length > 1 ? `删 ${selAll.length} 帧` : '删帧'}
                  </button>
                </div>
                <div className="row">
                  <button onClick={doCopy} title="Ctrl+C · 复制选中的帧（连曲线一起）">
                    复制{selAll.length > 1 ? ` ${selAll.length} 帧` : ''}
                  </button>
                  <button onClick={doPaste} disabled={!clip} title="Ctrl+V · 贴到播放头，放不下就整段回挪">
                    粘贴{clip ? ` ${clip.keys.length} 帧` : ''}
                  </button>
                </div>
                <div className="row">
                  <button onClick={doMirrorLR} title="左右手/腿互换，ry / rz / tx 反号，rx 与 bend 不变">
                    左右镜像
                  </button>
                  <button onClick={doReverse} disabled={selAll.length < 2}
                    title="把这段在时间上反过来（挑两帧以上）">
                    时间反向
                  </button>
                </div>
                <div className="row">
                  <button onClick={doCutRange}
                    title={selAll.length > 1 ? '掐掉选中这段时间，后面的帧整体前移' : '掐掉播放头起 0.5s，后面的帧整体前移'}>
                    掐掉区间
                  </button>
                  <button onClick={doInsertGap} title="在播放头插入 0.5 秒空档，后面的帧整体后移">
                    插入 0.5s
                  </button>
                </div>
                <div className="row">
                  <button disabled={!canUndo(histRef.current)} onClick={doUndo} title="Ctrl+Z">撤销</button>
                  <button disabled={!canRedo(histRef.current)} onClick={doRedo} title="Ctrl+Shift+Z">重做</button>
                  <span className="mono">{histRef.current.stack.length} 步</span>
                </div>
                {selAll.length > 1 && (
                  <>
                    <p className="mono">已选 {selAll.length} 帧 · 拖任一帧整组平移（相对间距不变）</p>
                    <div className="row scale">
                      <span className="mono">区间</span>
                      {[0.5, 0.8, 1.25, 2].map((f) => (
                        <button key={f} title={`把这段的时间乘以 ${f}（左端不动）`}
                          onClick={() => {
                            const r = scaleKeys(customRef.current, selAll, f);
                            applyCustom(r.track);
                            setSelKey(r.index);
                            setSelExtra(r.indices.filter((i) => i !== r.index));
                            if (r.clamped) {
                              setStatus(`拉长到 ${customRef.current.duration.toFixed(2)}s 就到头了，想更长先把「时长」调大`);
                            } else if (r.factor !== 1) {
                              setStatus(`区间 ×${r.factor.toFixed(2)} · 左端不动`);
                            }
                          }}>
                          ×{f}
                        </button>
                      ))}
                    </div>
                  </>
                )}
                {custom.keys[selKey] && (
                  <>
                    <label>第 {selKey + 1} 帧 · {custom.keys[selKey].t.toFixed(2)}s
                      <input type="range" min="0" max={custom.duration} step="0.01" value={custom.keys[selKey].t}
                        onChange={(e) => { const r = moveKey(customRef.current, selKey, +e.target.value); applyCustom(r.track, 't'); setSelKey(r.index); }} />
                    </label>
                    <div className="row ease">
                      <span className="mono">过渡</span>
                      {EASE_MODES.map((m) => (
                        <button key={m.id} title={EASE_HINT[m.id] || m.label}
                          className={(custom.keys[selKey].ease || 'smooth') === m.id ? 'on' : ''}
                          onClick={() => {
                            const next = setEase(customRef.current, selAll, m.id);
                            applyCustom(next);
                            setStatus(selAll.length > 1
                              ? `已选 ${selAll.length} 帧 → ${m.label}`
                              : `第 ${selKey + 1} 帧 → ${m.label}（到下一帧）`);
                          }}>{m.label}</button>
                      ))}
                    </div>
                    <label>时长 {custom.duration.toFixed(1)}s
                      <input type="range" min="0.5" max="12" step="0.1" value={custom.duration}
                        onChange={(e) => applyCustom(setMeta(customRef.current, { duration: +e.target.value }), 'dur')} />
                    </label>
                    {EDIT_BONES.map((b) => (
                      <details key={b} open={b === 'head' || b === 'rarm'}>
                        <summary>{b}</summary>
                        {[...EDIT_AXES, ...(BEND_BONES.includes(b) ? ['bend'] : [])].map((a) => {
                          const v = (custom.keys[selKey].pose && custom.keys[selKey].pose[b] && custom.keys[selKey].pose[b][a]) || 0;
                          const lim = a === 'bend' ? 2.0 : 2.8;
                          return (
                            <label key={a}>{a} {v.toFixed(2)}
                              <input type="range" min={-lim} max={lim} step="0.01" value={v}
                                data-ch={`${b}.${a}`} onChange={(e) => editCh(b, a, +e.target.value)} />
                            </label>
                          );
                        })}
                      </details>
                    ))}
                    <details>
                      <summary>面部</summary>
                      <div className="row expr">
                        {EXPR_PRESETS.map((p) => (
                          <button key={p.id} title={`嘴形 ${p.mouth} · 张嘴 ${p.open} · 眉毛 ${p.brow || 0} · 抬眉 ${p.browH || 0}`}
                            onClick={() => {
                              /* 预设里有的通道全部写进去（没写的归零）：从「大笑」切到「自然」，
                               * 张嘴和抬眉都得收回来，否则脸会停在半笑 */
                              let next = customRef.current;
                              for (const id of ['mouth', 'open', 'brow', 'browH']) {
                                next = setFace(next, selKey, id, p[id] || 0);
                              }
                              /* 一次点击 = 一步撤销：不结掉上一步的话，连着点三个表情
                               * 会合并成一步，撤销一下直接回到「什么都没改」 */
                              endGesture(histRef.current);
                              applyCustom(next, 'face:expr');
                              const kt = customRef.current.keys[selKey]?.t ?? 0;
                              setStatus(`表情「${p.name}」写在 ${kt.toFixed(2)}s`);
                            }}>
                            {p.name}
                          </button>
                        ))}
                      </div>
                      {FACE_CHANNELS.map((c) => {
                        const f = custom.keys[selKey].face || {};
                        const v = c.id === 'gazeX' ? ((f.gaze && f.gaze.x) || 0)
                          : c.id === 'gazeY' ? ((f.gaze && f.gaze.y) || 0) : (f[c.id] || 0);
                        return (
                          <label key={c.id}>{c.name} {v.toFixed(2)}
                            <input type="range" min={c.min} max={c.max} step={c.step} value={v}
                              data-ch={`face.${c.id}`}
                              onChange={(e) => applyCustom(setFace(customRef.current, selKey, c.id, +e.target.value), `face:${c.id}`)} />
                          </label>
                        );
                      })}
                    </details>
                    <div className="row">
                      <button onClick={doBakeSpeak} title="把当前的说话点头按 20 fps 烘成关键帧（在已烘过的轨道上再烘会叠两层）">
                        烘说话点头
                      </button>
                      <button onClick={() => { speakRef.current = !speakRef.current; setSpeakOn(speakRef.current); }}
                        title="开关预览（烘焙之前先听节奏）">
                        {speakOn ? '关掉说话' : '试说话'}
                      </button>
                    </div>
                    <div className="row">
                      <button onClick={saveTrack}>导出动作文件</button>
                      <button onClick={() => fileRef.current && fileRef.current.click()}>导入</button>
                      <button onClick={() => bvhRef.current && bvhRef.current.click()}>导入 BVH</button>
                    </div>
                    <button onClick={() => { customRef.current = null; setCustom(null); actionRef.current = 'idle'; setAction('idle'); }}>放弃修改</button>
                  </>
                )}
              </>
            )}
          </details>
          <input ref={fileRef} type="file" accept=".json,application/json" hidden onChange={loadTrack} />
          <input ref={bvhRef} type="file" accept=".bvh,text/plain" hidden onChange={loadBVH} />
        </section>

        <section>
          <h2>镜头</h2>
          <label>方位 {cam.az.toFixed(2)}
            <input type="range" min="-3.14" max="3.14" step="0.01" defaultValue={cam.az} onChange={(e) => { camRef.current.az = +e.target.value; }} />
          </label>
          <label>俯仰 {cam.el.toFixed(2)}
            <input type="range" min="-0.2" max="1.2" step="0.01" defaultValue={cam.el} onChange={(e) => { camRef.current.el = +e.target.value; }} />
          </label>
          <label>距离 {cam.dist.toFixed(1)}
            <input type="range" min="3" max="60" step="0.5" defaultValue={cam.dist} onChange={(e) => { camRef.current.dist = +e.target.value; }} />
          </label>
        </section>

        <section>
          <h2>导出</h2>
          <label>时长 {seconds}s
            <input type="range" min="2" max="60" step="0.5" value={seconds}
              onChange={(e) => { secRef.current = +e.target.value; setSeconds(+e.target.value); }} />
          </label>
          <div className="row">
            <button onClick={alignLoops} disabled={!durRef.current}
              title="按当前动作的长度往上取整循环，成片首尾能接上">对齐整循环</button>
            <span className="mono dim">{
              durRef.current
                ? `${durRef.current.toFixed(2)}s × ${Math.max(1, Math.ceil((seconds - 1e-6) / durRef.current))} = ${(Math.max(1, Math.ceil((seconds - 1e-6) / durRef.current)) * durRef.current).toFixed(2)}s`
                : '没有动作长度'
            }</span>
          </div>
          <label className="check">
            <input type="checkbox" checked={pinCam} onChange={(e) => { pinCamRef.current = e.target.checked; setPinCam(e.target.checked); }} />
            {' '}用当前机位录（不自动运镜）
          </label>
          <div className="row seg">
            {[30, 60].map((f) => (
              <button key={f} className={expFps === f ? 'on' : ''}
                title={f === 60 ? '机位运动更顺；码率自动抬到 14Mbps' : '兼容性最好'}
                onClick={() => { fpsRef.current = f; setExpFps(f); }}>
                {f} fps
              </button>
            ))}
          </div>
          <div className="row">
            <button onClick={exportMp4} disabled={busy || !ready}>导出 MP4</button>
            <button onClick={snapshotPng} disabled={busy || !ready} title="当前播放头那一帧，无损 PNG">当前帧 PNG</button>
            {busy && (
              <button className="stop" onClick={() => exportAbortRef.current?.abort()}>取消</button>
            )}
          </div>
        </section>
      </aside>

      <main>
        <canvas key={mount} ref={canvasRef} className="view" />
        {playMode && <div className="crosshair" aria-hidden="true" />}
        {digPct > 0 && (
          <div className="dig-hud" aria-label="挖掘进度">
            <i style={{ width: `${Math.round(digPct * 100)}%` }} />
          </div>
        )}
        {playMode && invOpen && (
          <InventoryScreen
            inv={invRef.current}
            skinPixels={skinPixelsRef.current}
            version={hbVersion}
            onChange={() => { setHbSel(invRef.current.selected); setHbVersion((v) => v + 1); }}
            onClose={() => setInvOpen(false)}
          />
        )}
        {playMode && (
          <>
            <Hotbar
              inv={invRef.current}
              version={hbVersion}
              onSelect={(i) => { padRef.current?.select(i); setHbSel(i); setHbVersion((v) => v + 1); }}
            />
            <div className="play-hint">点击画面锁定鼠标 · WASD 走 · Shift 潜行 · Ctrl/双击 W 疾跑 · 左键挖/打 · 右键放置 · 1-9/滚轮换格 · Esc 释放</div>
          </>
        )}
      </main>
    </div>
  );
}

function ease(x) { return x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2; }

function blobToImage(blob) {
  return new Promise((res, rej) => {
    const i = new Image();
    i.onload = () => res(i);
    i.onerror = rej;
    i.src = URL.createObjectURL(blob);
  });
}

/* 调试用皮肤：每 8×8 一格不同颜色，用来核对 UV 是否落在该落的地方 */
function debugSkin() {
  const d = new Uint8Array(64 * 64 * 4);
  for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) {
    const i = (y * 64 + x) * 4;
    const cx = (x / 8) | 0, cy = (y / 8) | 0;
    d[i] = (cx * 36) % 256; d[i + 1] = (cy * 48) % 256; d[i + 2] = ((cx + cy) * 24) % 256; d[i + 3] = 255;
  }
  return d;
}

/* 本地皮肤表：仓库自带的角色皮肤与调试图，不用联网 */
const LOCAL_SKINS = {
  character: 'skins/character.png',
  steve: 'skins/default.png',
  default: 'skins/default.png',
  /* 两张用户上传的皮肤，留着验「左右肢是不是各用各的贴图区」 */
  a: 'skins/test_a.png',
  b: 'skins/test_b.png',
};

async function loadSkin(name) {
  if (name && name.toLowerCase() === 'debug') return debugSkin();
  const key = (name || 'character').toLowerCase();
  if (LOCAL_SKINS[key]) {
    const r = await fetch(LOCAL_SKINS[key]);
    if (!r.ok) throw new Error(`皮肤 ${LOCAL_SKINS[key]} HTTP ${r.status}`);
    return decodeSkin(await blobToImage(await r.blob()));
  }
  const r = await fetch(`https://mc-heads.net/skin/${encodeURIComponent(name)}`);
  if (!r.ok) throw new Error('皮肤 HTTP ' + r.status);
  return decodeSkin(await blobToImage(await r.blob()));
}

