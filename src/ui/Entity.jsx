/* 实体工作区：真骨架 + boxUV 贴图 + 片段/AI 驱动
 *
 * 远端 EntityStudio 是绑死 #cv 的单页脚本，这里抽成 EntityView 类后挂到 React 区域。
 * 纹理：public/entity/<kind>.png 不在仓库时回退 public/skins/character.png；
 * 骨架、UV、片段和 AI 仍是真数据，先把第六工作区跑通。
 */
import React, { useEffect, useRef, useState } from 'react';
import { AreaHeader } from './AreaTree.jsx';
import { IconButton, NumberField } from './widgets.jsx';
import { Bone, Image as ImageIcon, PersonStanding, Play, Pause, RotateCw, Palette, Shapes, Layers, Square, Plus, Trash2, Undo2, Redo2, Download, Eye, EyeOff, Lock, GripVertical, Copy, ClipboardPaste, Activity, SlidersHorizontal } from './icons.jsx';
import { EntityView, ENTITY_MOBS, ENTITY_TEXTURES, ARMOR_MATS, ARMOR_MOBS, HORSE_ARMOR_MATS, AI_MOBS } from '../entity/EntityView.js';
import { BACK_ITEMS, CAPE_STYLES, isPlayer } from '../entity/back.js';
import { CLIPS } from '../entity/clips.js';
import { TRIM_HEX, TRIM_PATTERNS } from '../shared/trim.js';
import { VILLAGER_TYPES, VILLAGER_PROFESSIONS, VILLAGER_LEVELS, VILLAGER_DEFAULT } from '../entity/villager.js';
import * as DE from '../entity/docEdit.js';
import { sampleDocPose, sampleTrackCurve, boneTrack, findAnimation, EFFECT_CHANNELS } from '../entity/docAnim.js';
import * as AT from '../entity/animTimeline.js';
import { buildEntityMesh } from '../entity/modelMesh.js';
import { exportBBModelText } from '../model/exportPack.js';
import { buildEntityMcsePack } from '../entity/exportMcse.js';
import { normalizeModel, outlinerGroups } from '../model/doc.js';

const CH_NAMES = { rotation: '旋转', position: '位移', scale: '缩放', sound: '声音', particle: '粒子', timeline: '指令' };
const CH_NEUTRAL = { rotation: [0, 0, 0], position: [0, 0, 0], scale: [1, 1, 1] };
const LOOP_NAMES = { loop: '循环', once: '一次', hold: '保持末帧', hold_on_last_frame: '末帧停顿' };
const INTERP_NAMES = { linear: '线性', catmullrom: 'Catmull-Rom', bezier: '贝塞尔', step: '阶梯' };
const FX_CH_NAMES = { sound: '声音', particle: '粒子', timeline: '指令' };
const ANIM_MOLANG_FIELDS = [
  ['anim_time_update', 'anim_time_update'], ['blend_weight', 'blend_weight'],
  ['start_delay', 'start_delay'], ['loop_delay', 'loop_delay'],
];
const fxDefaults = (ch) => ({ effect: '', locator: '', script: '', file: '', bind_to_actor: true });
const r3 = (v) => Math.round(v * 1000) / 1000;
const bytesToB64 = (bytes) => {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
};
const b64ToBytes = (b64) => {
  const bin = atob(b64); const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
};
function downloadBlob(name, blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name; a.style.display = 'none';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/* 骨架树：组=骨骼、字符串=立方体；HTML5 拖放改父子（拖到组上成为子节点；拖到根条回根） */
function BoneTree({ doc, selNode, onSelect, onDrop, onPatch, depth = 0, list }) {
  const rows = [];
  const items = list || doc.outliner || [];
  for (const item of items) {
    if (typeof item === 'string') {
      const c = (doc.elements || []).find((e) => e.uuid === item);
      if (!c) continue;
      rows.push(
        <div key={c.uuid} className={`etl-node etl-cube ${selNode === c.uuid ? 'on' : ''}`} style={{ paddingLeft: 4 + depth * 11 }}
          draggable onClick={(e) => { e.stopPropagation(); onSelect(c.uuid); }}
          onDragStart={(e) => { e.stopPropagation(); e.dataTransfer.setData('text/plain', c.uuid); e.dataTransfer.effectAllowed = 'move'; }}
        >
          <GripVertical size={10} className="etl-grip" />
          <Square size={10} className="etl-ico" />
          <span className="etl-nname">{c.name}</span>
          <button type="button" className={`etl-mini ${c.visibility === false ? 'off' : ''}`} title="可见性"
            onClick={(e) => { e.stopPropagation(); onPatch(c.uuid, { visibility: c.visibility === false }); }}>{c.visibility === false ? <EyeOff size={10} /> : <Eye size={10} />}</button>
        </div>,
      );
    } else if (item && Array.isArray(item.children)) {
      rows.push(
        <div key={item.uuid} className={`etl-node etl-group ${selNode === item.uuid ? 'on' : ''}`} style={{ paddingLeft: 4 + depth * 11 }}
          draggable onClick={(e) => { e.stopPropagation(); onSelect(item.uuid); }}
          onDragStart={(e) => { e.stopPropagation(); e.dataTransfer.setData('text/plain', item.uuid); e.dataTransfer.effectAllowed = 'move'; }}
          onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; }}
          onDrop={(e) => { e.preventDefault(); e.stopPropagation(); onDrop(e.dataTransfer.getData('text/plain'), item.uuid); }}
        >
          <GripVertical size={10} className="etl-grip" />
          <Bone size={10} className="etl-ico" />
          <span className="etl-nname">{item.name}</span>
          {item.locked ? <Lock size={10} className="etl-lock" /> : null}
          <button type="button" className={`etl-mini ${item.visibility === false ? 'off' : ''}`} title="可见性"
            onClick={(e) => { e.stopPropagation(); onPatch(item.uuid, { visibility: item.visibility === false }); }}>{item.visibility === false ? <EyeOff size={10} /> : <Eye size={10} />}</button>
        </div>,
      );
      rows.push(<BoneTree key={`${item.uuid}-children`} doc={doc} selNode={selNode} onSelect={onSelect} onDrop={onDrop} onPatch={onPatch} depth={depth + 1} list={item.children} />);
    }
  }
  return rows;
}

const fmt = (n, d = 0) => Number(n).toFixed(d);
const CLIP_NAMES = { idle: '待机', walk: '行走', run: '奔跑', wave: '挥手', shoot: '射击', ignite: '点燃', look: '张望', horse_walk: '马行走' };
const STATE_NAMES = { idle: '待机', walk: '行走', run: '奔跑', attack: '攻击', fuse: '引信', dead: '消失' };
const ARMOR_NAMES = { leather: '皮革', chainmail: '锁链', copper: '铜', diamond: '钻石', gold: '金', iron: '铁', netherite: '下界合金', turtle_scute: '海龟壳' };
const HORSE_ARMOR_NAMES = { leather: '皮革', copper: '铜', diamond: '钻石', gold: '金', iron: '铁', netherite: '下界合金' };
const TRIM_NAMES = { bolt: '闪电', coast: '海岸', dune: '沙丘', eye: '眼眸', flow: '流纹', host: '宿主', raiser: '攀升', rib: '肋骨', sentry: '哨兵', shaper: '塑形', silence: '寂静', snout: '鼻吻', spire: '尖塔', tide: '潮汐', vex: '恼鬼', ward: '守卫', wayfinder: '寻路', wild: '荒野' };

/* 深链：?mob=skeleton&clip=wave&ai=1&yaw=3.4 —— 截图与分享视角用 */
function fromQuery() {
  const q = new URLSearchParams(location.search);
  const mob = ENTITY_MOBS.some((m) => m.id === q.get('mob')) ? q.get('mob') : 'zombie';
  const clip = CLIPS[q.get('clip')] ? q.get('clip') : 'idle';
  const dy = (q.get('dye') || '').replace(/^#/, '');
  const gear = {
    mat: ARMOR_MATS.includes(q.get('armor')) ? q.get('armor') : '',
    trim: TRIM_HEX[q.get('trim')] ? q.get('trim') : '',
    pattern: TRIM_PATTERNS.includes(q.get('pattern')) ? q.get('pattern') : '',
    dye: /^[0-9a-f]{6}$/i.test(dy) ? `#${dy}` : '#a06540',
  };
  const vtype = VILLAGER_TYPES.some((v) => v.id === q.get('vtype')) ? q.get('vtype') : VILLAGER_DEFAULT.type;
  const vprof = VILLAGER_PROFESSIONS.some((v) => v.id === q.get('vprof')) ? q.get('vprof') : VILLAGER_DEFAULT.profession;
  const vlevel = VILLAGER_LEVELS.some((v) => v.n === +q.get('vlevel')) ? +q.get('vlevel') : VILLAGER_DEFAULT.level;
  const vbaby = q.get('baby') === '1';
  const backItem = BACK_ITEMS.some((b) => b.id === q.get('back')) ? q.get('back') : '';
  const cape = CAPE_STYLES.some((c) => c.id === q.get('cape')) ? q.get('cape') : 'migrator';
  const horseArmor = q.get('horsearmor') === 'none' ? '' : (HORSE_ARMOR_MATS.includes(q.get('horsearmor')) ? q.get('horsearmor') : 'leather');
  const horseDye = /^#[0-9a-f]{6}$/i.test(q.get('horsedye') || '') ? q.get('horsedye') : '#a06540';
  return { mob, clip, ai: q.get('ai') === '1', yaw: q.get('yaw') != null ? +q.get('yaw') : undefined, pitch: q.get('pitch') != null ? +q.get('pitch') : undefined, gear,
    back: { item: backItem, cape, open: q.get('backopen') === '1' }, horseArmor, horseDye,
    villager: { type: vtype, profession: vprof, level: vlevel, baby: vbaby } };
}

export default function Entity({ node, ctx }) {
  const canvasRef = useRef(null);
  const viewRef = useRef(null);
  const init = React.useRef(fromQuery());
  const [mob, setMob] = useState(init.current.mob);
  const [clip, setClip] = useState(init.current.clip);
  const [ai, setAi] = useState(init.current.ai);
  const [time, setTime] = useState(0);
  const [villager, setVillager] = useState(init.current.villager);
  const [stats, setStats] = useState(null);
  const [status, setStatus] = useState('准备中…');
  const [gear, setGear] = useState(init.current.gear);
  const [back, setBack] = useState(init.current.back);
  const [horseArmor, setHorseArmor] = useState(init.current.horseArmor);
  const [horseDye, setHorseDye] = useState(init.current.horseDye);

  /* ── B3：骨骼 / 动画编辑状态（doc 本体在 EntityView 里，React 用 docTick 驱动快照）── */
  const [editOn, setEditOn] = useState(false);
  const [playing, setPlaying] = useState(true);
  const [docTick, setDocTick] = useState(0);
  const [selNode, setSelNode] = useState(null);
  const [selKf, setSelKf] = useState(null);
  const [selKfs, setSelKfs] = useState([]);
  const [showFx, setShowFx] = useState(false);
  const [showCurve, setShowCurve] = useState(false);
  const [curveCh, setCurveCh] = useState('rotation');
  const [showCtrl, setShowCtrl] = useState(false);
  const [selCtrl, setSelCtrl] = useState(null);
  const [selCtrlState, setSelCtrlState] = useState(null);
  const [kbClip, setKbClip] = useState(null);
  const [marquee, setMarquee] = useState(null);
  const [hist, setHist] = useState({ undo: 0, redo: 0 });
  const [editMsg, setEditMsg] = useState('');
  const [nameDraft, setNameDraft] = useState('');
  const docRef = useRef(null);
  const selRef = useRef(null); selRef.current = selNode;
  const selKfRef = useRef(null); selKfRef.current = selKf;
  const selKfsRef = useRef([]); selKfsRef.current = selKfs;
  const kbClipRef = useRef(null); kbClipRef.current = kbClip;
  const editOnRef = useRef(false); editOnRef.current = editOn;
  const clipRef = useRef(clip); clipRef.current = clip;
  const playingRef = useRef(true); playingRef.current = playing;
  const undoRef = useRef([]);
  const redoRef = useRef([]);
  const apiRef = useRef({});
  const doc = docRef.current;

  const syncHist = () => setHist({ undo: undoRef.current.length, redo: redoRef.current.length });

  /* B9：多选关键帧集合与单帧焦点保持一致（selKf 仍保留给既有单帧编辑条 / 测试） */
  const clearKfSel = () => { setSelKf(null); setSelKfs([]); };
  const applyKfSel = (list) => {
    const clean = Array.isArray(list) ? list : [];
    setSelKfs(clean);
    setSelKf(clean.length ? { channel: clean[0].channel, time: clean[0].time, bone: clean[0].bone } : null);
  };

  const commitDoc = (next, { push = true } = {}) => {
    const prev = docRef.current;
    if (!next || next === prev) return;
    const view = viewRef.current;
    if (push && prev) {
      undoRef.current.push(prev);
      if (undoRef.current.length > 80) undoRef.current.shift();
      redoRef.current = [];
      syncHist();
    }
    docRef.current = next;
    view?.setDoc(next);
    setDocTick((t) => t + 1);
  };

  const undo = () => {
    if (!undoRef.current.length) return;
    const prev = undoRef.current.pop();
    if (docRef.current) redoRef.current.push(docRef.current);
    docRef.current = prev;
    viewRef.current?.setDoc(prev);
    syncHist(); clearKfSel(); setDocTick((t) => t + 1);
    setEditMsg('已撤销');
  };
  const redo = () => {
    if (!redoRef.current.length) return;
    const next = redoRef.current.pop();
    if (docRef.current) undoRef.current.push(docRef.current);
    docRef.current = next;
    viewRef.current?.setDoc(next);
    syncHist(); clearKfSel(); setDocTick((t) => t + 1);
    setEditMsg('已重做');
  };

  const syncViewDoc = () => {
    const v = viewRef.current;
    if (!v) return;
    docRef.current = v.doc;
    undoRef.current = []; redoRef.current = [];
    syncHist();
    clearKfSel();
    setDocTick((t) => t + 1);
  };

  const setPlay = (on) => {
    setPlaying(!!on);
    viewRef.current?.setPlaying(!!on);
  };

  const toggleEdit = () => {
    const next = !editOn;
    setEditOn(next);
    if (next && ai) { setAi(false); viewRef.current?.setAi(false); }
    viewRef.current?.setEditMode(next, next ? selRef.current : null);
    if (!next) clearKfSel();
  };

  useEffect(() => {
    const cv = canvasRef.current;
    if (!cv) return undefined;
    let v;
    try {
      v = new EntityView(cv, { mob, clip, ai, yaw: init.current.yaw, pitch: init.current.pitch });
      viewRef.current = v;
      setStatus('');
      v.setVillager(init.current.villager);
      if (init.current.gear.mat) v.setGear(init.current.gear);
      if (init.current.back.item) v.setBack(init.current.back);
      if (init.current.horseArmor) v.setHorseArmor(init.current.horseArmor, init.current.horseDye);
      docRef.current = v.doc;
      setDocTick((t) => t + 1);
      /* 调试钩子：断言与截图脚本只读这里 */
      window.__entity = () => ({ ...v.stats(), view: v });
      window.__entityEdit = new Proxy({}, { get: (_, k) => (...a) => apiRef.current[k]?.(...a) });
      window.__entitySet = (o = {}) => {
        if (o.mob) { setMob(o.mob); v.setMob(o.mob); }
        if (o.clip) { setClip(o.clip); v.setClip(o.clip); }
        if (o.time != null) { setTime(o.time); v.setTime(o.time); }
        if (o.ai != null) { setAi(o.ai); v.setAi(o.ai); }
        if (o.gear) { setGear((g) => ({ ...g, ...o.gear })); v.setGear(o.gear); }
        if (o.back) { setBack((b) => ({ ...b, ...o.back })); v.setBack(o.back); }
        if (o.horseArmor != null) { setHorseArmor(o.horseArmor); v.setHorseArmor(o.horseArmor, horseDye); }
        if (o.horseDye) { setHorseDye(o.horseDye); v.setHorseArmor(horseArmor, o.horseDye); }
        if (o.villager) { setVillager((x) => ({ ...x, ...o.villager })); v.setVillager(o.villager); }
      };
    } catch (e) {
      setStatus('WebGL2 不可用：' + e.message);
    }
    const timer = setInterval(() => {
      const s = viewRef.current?.stats();
      if (s) { setStats(s); setTime(s.time); setClip((c) => (c === s.clip ? c : s.clip)); }
    }, 180);
    return () => {
      clearInterval(timer);
      viewRef.current?.dispose();
      viewRef.current = null;
      delete window.__entity;
      delete window.__entitySet;
      delete window.__entityEdit;
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  /* 选中节点同步到 EntityView（停止/恢复相机左键 + pivot 高亮） */
  useEffect(() => {
    viewRef.current?.setEditMode(editOn, selNode);
    setNameDraft('');
  }, [editOn, selNode]);

  const chooseMob = (id) => {
    setMob(id);
    const v = viewRef.current;
    v?.setMob(id);
    /* 新骨架的动画表和旧 clip 不一定重合（例如马的 idle/horse_walk）→ 回落到可用片段 */
    const avail = v?.doc?.animations?.map((a) => a.name) || [];
    let nextClip = clip;
    if (avail.length && !avail.includes(nextClip)) nextClip = avail.includes('idle') ? 'idle' : avail[0];
    if (nextClip !== clip) { setClip(nextClip); v?.setClip(nextClip); }
    v?.setEditMode(editOn, null);
    if (!AI_MOBS.has(id)) { setAi(false); v?.setAi(false); }
    if (id === 'horse') v?.setHorseArmor(horseArmor, horseDye);
    setSelNode(null); clearKfSel();
    setTime(0);
    syncViewDoc();
  };
  const chooseClip = (name) => {
    setClip(name);
    viewRef.current?.setClip(name);
    clearKfSel();
    setTime(0);
    viewRef.current?.setTime(0);
  };
  const scrub = (t) => {
    setTime(t);
    viewRef.current?.setTime(t);
  };
  const toggleAi = () => {
    if (!AI_MOBS.has(mob)) return;
    const next = !ai;
    setAi(next);
    viewRef.current?.setAi(next);
  };

  const applyVillager = (patch) => {
    const next = { ...villager, ...patch };
    const babyChanged = patch.baby !== undefined && !!patch.baby !== !!villager.baby;
    setVillager(next);
    viewRef.current?.setVillager(next);
    if (babyChanged) { setSelNode(null); setSelKf(null); syncViewDoc(); }
  };

  const applyGear = (patch) => {
    const next = { ...gear, ...patch };
    setGear(next);
    viewRef.current?.setGear(next);
  };
  const applyBack = (patch) => {
    const next = { ...back, ...patch };
    setBack(next);
    viewRef.current?.setBack(next);
  };
  const applyHorseArmor = (mat, dye = horseDye) => {
    setHorseArmor(mat);
    viewRef.current?.setHorseArmor(mat, dye);
  };

  /* ── B3 编辑动作 ── */
  const dnow = docRef.current;
  const selInfo = dnow && selNode ? DE.getNodeInfo(dnow, selNode) : null;
  const groupSel = selInfo?.kind === 'group' ? DE.findGroup(dnow, selNode) : null;
  const cubeSel = selInfo?.kind === 'cube' ? (dnow.elements || []).find((e) => e.uuid === selNode) : null;
  const activeGroup = groupSel || (selInfo?.kind === 'cube' && selInfo.parentGroup ? DE.findGroup(dnow, selInfo.parentGroup) : null);
  const activeBone = activeGroup?.name || null;
  const animNow = dnow ? (findAnimation(dnow, clip) || dnow.animations?.[0] || null) : null;
  const animNameShown = animNow?.name || clip;
  const controllers = dnow?.animation_controllers || [];
  const activeCtrl = controllers.find((c) => c.uuid === selCtrl) || controllers[0] || null;
  const activeState = activeCtrl?.states?.find((s) => s.uuid === selCtrlState) || activeCtrl?.states?.[0] || null;

  const handleSelect = (uuid) => { setSelNode(uuid); clearKfSel(); };
  const handleDrop = (src, target) => {
    if (!src) return;
    const d = docRef.current;
    const next = DE.reparentNode(d, src, target);
    if (next !== d) { commitDoc(next); setEditMsg('已改父子关系'); }
  };
  const handlePatchNode = (uuid, patch) => {
    const d = docRef.current;
    const isGroup = outlinerGroups(d).some((g) => g.uuid === uuid);
    commitDoc(isGroup ? DE.patchBone(d, uuid, patch) : DE.patchEntityCube(d, uuid, patch));
  };
  const doAddBone = (parentUuid = null) => {
    const r = DE.addBone(docRef.current, { name: 'bone', parentUuid });
    commitDoc(r.doc);
    setSelNode(r.uuid); clearKfSel();
    setEditMsg(`新增骨骼 ${r.name}`);
  };
  const doAddCube = () => {
    if (!activeGroup) return;
    const r = DE.addCubeToGroup(docRef.current, activeGroup.uuid);
    if (r.uuid) { commitDoc(r.doc); setSelNode(r.uuid); clearKfSel(); setEditMsg(`新增立方体 ${r.name}`); }
  };
  const doDeleteSel = () => {
    if (!selNode) return;
    const next = DE.removeNode(docRef.current, selNode);
    if (next !== docRef.current) { commitDoc(next); setSelNode(null); clearKfSel(); setEditMsg('已删除节点'); }
  };
  const patchSelected = (patch) => {
    if (!selInfo) return;
    const d = docRef.current;
    commitDoc(selInfo.kind === 'group' ? DE.patchBone(d, selNode, patch) : DE.patchEntityCube(d, selNode, patch));
  };
  const renameSelected = (name) => {
    const nm = String(name || '').trim();
    if (!nm || !selInfo) return;
    const d = docRef.current;
    if (selInfo.kind === 'group') {
      if (nm === groupSel?.name) return;
      commitDoc(DE.renameBone(d, selNode, nm));
      setEditMsg(`骨骼改名 ${nm}（动画键同步）`);
    } else {
      commitDoc(DE.patchEntityCube(d, selNode, { name: nm }));
    }
  };
  const addKey = (ch, forcedBone = null) => {
    const d = docRef.current;
    if (!d || !animNow) return;
    const isFx = EFFECT_CHANNELS.includes(ch);
    const bone = isFx ? 'effects' : (forcedBone || activeBone);
    if (!bone) return;
    const v = viewRef.current;
    const rawT = v?.state.time ?? time;
    const snap = animNow.snapping || 24;
    let t = Math.round(rawT * snap) / snap;
    t = Math.max(0, Math.min(animNow.length, Math.round(t * 10000) / 10000));
    let next;
    if (isFx) {
      next = DE.setEffectKeyframe(d, animNow.uuid, ch, t, fxDefaults(ch), 'linear');
    } else {
      const sampled = sampleDocPose(d, animNow.uuid, t, { channels: [ch] });
      const val = sampled?.[activeBone]?.[ch] || CH_NEUTRAL[ch];
      next = DE.setKeyframe(d, animNow.uuid, activeBone, ch, t, val, 'linear');
    }
    commitDoc(next);
    applyKfSel([{ bone, channel: ch, time: t }]);
    setPlay(false);
    scrub(t);
    setEditMsg(`${CH_NAMES[ch]}关键帧 @ ${fmt(t, 2)}s`);
  };
  const selectKeyframe = (ch, k, bone = null, e = null) => {
    const b = bone || (EFFECT_CHANNELS.includes(ch) ? 'effects' : activeBone);
    const additive = !!(e && (e.ctrlKey || e.metaKey || e.shiftKey));
    const cur = selKfsRef.current || [];
    const same = (s) => s.channel === ch && s.bone === b && Math.abs(s.time - k.time) < 1e-4;
    const exists = cur.some(same);
    if (additive) {
      const next = exists ? cur.filter((s) => !same(s)) : [...cur, { bone: b, channel: ch, time: k.time }];
      applyKfSel(next);
    } else {
      applyKfSel([{ bone: b, channel: ch, time: k.time }]);
      setPlay(false);
      scrub(k.time);
    }
    if (!EFFECT_CHANNELS.includes(ch)) setCurveCh(ch);
  };
  const selBoneFor = () => selKf?.bone || (selKf && EFFECT_CHANNELS.includes(selKf.channel) ? 'effects' : activeBone);
  const patchSelKeyframe = (patch) => {
    const d = docRef.current;
    if (!d || !animNow || !selKf) return;
    const bone = selBoneFor();
    if (!bone) return;
    commitDoc(DE.patchKeyframe(d, animNow.uuid, bone, selKf.channel, selKf.time, patch));
  };
  const deleteSelKeyframe = () => {
    const d = docRef.current;
    if (!d || !animNow) return;
    const list = (selKfsRef.current && selKfsRef.current.length) ? selKfsRef.current : (selKf ? [{ ...selKf, bone: selBoneFor() }] : []);
    if (!list.length) return;
    const next = AT.deleteKeyframes(d, animNow.uuid, list, activeBone);
    if (next === d) return;
    commitDoc(next);
    clearKfSel(); setEditMsg(`已删除 ${list.length} 个关键帧`);
  };
  const copySelKeys = () => {
    const d = docRef.current;
    if (!d || !animNow || !selKfsRef.current.length) return null;
    const payload = AT.copyKeyframes(d, animNow.uuid, selKfsRef.current, activeBone);
    if (payload) {
      kbClipRef.current = payload; setKbClip(payload);
      setEditMsg(`已复制 ${payload.items.length} 个关键帧`);
    }
    return payload;
  };
  const pasteKeys = () => {
    const d = docRef.current;
    if (!d || !animNow || !kbClipRef.current) return;
    const rawT = viewRef.current?.state.time ?? time;
    const snap = animNow.snapping || 24;
    const at = Math.max(0, Math.round(rawT * snap) / snap);
    const r = AT.pasteKeyframes(d, animNow.uuid, kbClipRef.current, at, activeBone);
    if (!r.pasted.length) return;
    commitDoc(r.doc);
    applyKfSel(r.pasted);
    setPlay(false);
    setEditMsg(`粘贴 ${r.pasted.length} 个关键帧 @ ${fmt(at, 2)}s`);
  };
  const batchInterp = (interpolation) => {
    const d = docRef.current;
    if (!d || !animNow || !interpolation || !selKfsRef.current.length) return;
    const next = AT.setInterpolationMany(d, animNow.uuid, selKfsRef.current, interpolation, activeBone);
    if (next !== d) { commitDoc(next); setEditMsg(`批量插值 → ${INTERP_NAMES[interpolation] || interpolation}`); }
  };
  const patchAnimNow = (patch) => {
    const d = docRef.current;
    if (!d || !animNow) return;
    commitDoc(DE.patchAnimation(d, animNow.uuid, patch));
  };
  const addNewAnimation = () => {
    const r = DE.addAnimation(docRef.current, { name: 'anim', length: 1.2, loop: 'loop' });
    commitDoc(r.doc);
    setClip(r.name); viewRef.current?.setClip(r.name); setTime(0); viewRef.current?.setTime(0);
    clearKfSel();
    setEditMsg(`新增动画 ${r.name}`);
  };
  function setSelectedKfNull() { clearKfSel(); }

  const startPivotDrag = (e) => {
    if (e.button !== 0 || !groupSel) return;
    e.preventDefault(); e.stopPropagation();
    const v = viewRef.current;
    if (!v) return;
    const uuid = groupSel.uuid;
    const base = docRef.current;
    let working = base;
    let origin = groupSel.origin.slice();
    let last = { x: e.clientX, y: e.clientY };
    let moved = false;
    const move = (ev) => {
      const d = v.screenDeltaToModel(ev.clientX - last.x, ev.clientY - last.y);
      last = { x: ev.clientX, y: ev.clientY };
      if (Math.hypot(d[0], d[1], d[2]) < 1e-9) return;
      moved = true;
      origin = [r3(origin[0] + d[0]), r3(origin[1] + d[1]), r3(origin[2] + d[2])];
      working = DE.patchBone(working, uuid, { origin });
      commitDoc(working, { push: false });
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      if (moved) {
        undoRef.current.push(base);
        if (undoRef.current.length > 80) undoRef.current.shift();
        redoRef.current = [];
        syncHist();
        setEditMsg(`移动枢轴 → ${origin.join(', ')}`);
      }
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const textureUrl = () => viewRef.current?._mobTexture(mob) || ENTITY_TEXTURES[mob] || '/skins/character.png';
  const docWithTexture = async () => {
    const d = docRef.current;
    try {
      const res = await fetch(textureUrl());
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const blob = await res.blob();
      const dataUrl = await new Promise((resolve, reject) => {
        const fr = new FileReader();
        fr.onload = () => resolve(fr.result);
        fr.onerror = () => reject(fr.error);
        fr.readAsDataURL(blob);
      });
      return normalizeModel({ ...d, textures: d.textures.map((t, i) => (i === 0 ? { ...t, source: dataUrl, name: `${mob}.png` } : t)) });
    } catch {
      return normalizeModel(d);
    }
  };
  const exportBb = async () => {
    const d2 = await docWithTexture();
    const text = exportBBModelText(d2);
    downloadBlob(`${d2.name}.bbmodel`, new Blob([text], { type: 'application/json' }));
    setEditMsg('已导出 .bbmodel（贴图 base64 内嵌）');
    return text;
  };
  const exportMcse = async () => {
    const d2 = await docWithTexture();
    const pack = buildEntityMcsePack(d2, { name: d2.name });
    downloadBlob(`${pack.name}_mcse.zip`, new Blob([pack.zip], { type: 'application/zip' }));
    setEditMsg(`已导出 MCSE：${pack.files.length} 文件${pack.warnings.length ? ` · ${pack.warnings.length} 告警` : ''}`);
    return { files: pack.files, warnings: pack.warnings, patchLines: pack.patchLines, name: pack.name, namespace: pack.namespace, className: pack.className, b64: bytesToB64(pack.zip) };
  };

  const doAddCtrl = () => {
    if (!docRef.current) return;
    const r = DE.addAnimationController(docRef.current, { name: 'controller' });
    commitDoc(r.doc);
    const c = r.doc.animation_controllers.find((x) => x.uuid === r.uuid);
    setSelCtrl(r.uuid); setSelCtrlState(c?.states?.[0]?.uuid || null);
    setShowCtrl(true); setEditMsg(`新增控制器 ${r.name}`);
  };
  const doRemoveCtrl = () => {
    if (!docRef.current || !activeCtrl) return;
    const next = DE.removeAnimationController(docRef.current, activeCtrl.uuid);
    if (next === docRef.current) return;
    commitDoc(next); setSelCtrl(null); setSelCtrlState(null); setEditMsg('已删除控制器');
  };
  const doPatchCtrl = (patch) => {
    if (!docRef.current || !activeCtrl) return;
    const next = DE.patchAnimationController(docRef.current, activeCtrl.uuid, patch);
    if (next !== docRef.current) commitDoc(next);
  };
  const doAddCtrlState = () => {
    if (!docRef.current || !activeCtrl) return;
    const r = DE.addControllerState(docRef.current, activeCtrl.uuid, { name: 'state' });
    if (!r.uuid) return;
    commitDoc(r.doc); setSelCtrlState(r.uuid); setEditMsg(`新增状态 ${r.name}`);
  };
  const doRemoveCtrlState = () => {
    if (!docRef.current || !activeCtrl || !activeState || activeCtrl.states.length <= 1) return;
    const next = DE.removeControllerState(docRef.current, activeCtrl.uuid, activeState.uuid);
    if (next === docRef.current) return;
    commitDoc(next); setSelCtrlState(null); setEditMsg('已删除状态');
  };
  const doPatchCtrlState = (patch) => {
    if (!docRef.current || !activeCtrl || !activeState) return;
    const next = DE.patchControllerState(docRef.current, activeCtrl.uuid, activeState.uuid, patch);
    if (next !== docRef.current) commitDoc(next);
  };
  const applyCtrlStateJson = (text) => {
    if (!activeCtrl || !activeState) return;
    try {
      const obj = JSON.parse(text);
      if (!obj || typeof obj !== 'object' || Array.isArray(obj)) { setEditMsg('状态 JSON 必须是对象'); return; }
      doPatchCtrlState(obj);
      setEditMsg('已应用状态 JSON（字段透传，不求值 Molang）');
    } catch (e) {
      setEditMsg(`状态 JSON 解析失败：${e.message}`);
    }
  };

  /* 调试钩子：实现放在 ref 里，供 window.__entityEdit Proxy 调用 */
  apiRef.current = {
    doc: () => docRef.current,
    state: () => ({
      editOn: editOnRef.current, selNode: selRef.current, selKf: selKfRef.current, selKfs: selKfsRef.current, clip: clipRef.current,
      time: viewRef.current?.state.time ?? 0, playing: playingRef.current, undo: undoRef.current.length, redo: redoRef.current.length,
      mob: viewRef.current?.state.mob, faces: viewRef.current?.faces,
      showFx, showCurve, showCtrl, kbClip: kbClipRef.current?.items?.length || 0,
      controllers: (docRef.current?.animation_controllers || []).length, activeCtrl: activeCtrl?.uuid || null, activeCtrlState: activeState?.uuid || null,
    }),
    toggleEdit, setEdit: (on) => { if (!!on !== editOnRef.current) toggleEdit(); },
    select: handleSelect, drop: handleDrop, patchNode: handlePatchNode,
    addBone: doAddBone, addCube: doAddCube, remove: (uuid) => { const next = DE.removeNode(docRef.current, uuid); if (next !== docRef.current) { commitDoc(next); if (selRef.current === uuid) setSelNode(null); } },
    patchBone: (uuid, patch) => commitDoc(DE.patchBone(docRef.current, uuid, patch)),
    patchCube: (uuid, patch) => commitDoc(DE.patchEntityCube(docRef.current, uuid, patch)),
    reparent: (a, b) => commitDoc(DE.reparentNode(docRef.current, a, b)),
    rename: (uuid, name) => { const d = docRef.current; const isG = outlinerGroups(d).some((g) => g.uuid === uuid); commitDoc(isG ? DE.renameBone(d, uuid, name) : DE.patchEntityCube(d, uuid, { name })); },
    undo, redo, setClip: chooseClip, setTime: (t) => { setPlay(false); scrub(t); }, setPlaying: setPlay,
    addKey, selectKeyframe, patchKeyframe: patchSelKeyframe, removeKeyframe: deleteSelKeyframe,
    copyKeys: copySelKeys, pasteKeys, deleteKeys: deleteSelKeyframe, batchInterp, selectKeys: applyKfSel,
    addEffectKey: (ch) => addKey(ch), setShowFx, setShowCurve, setShowCtrl,
    addCtrl: doAddCtrl, removeCtrl: doRemoveCtrl, patchCtrl: doPatchCtrl,
    addCtrlState: doAddCtrlState, removeCtrlState: doRemoveCtrlState, patchCtrlState: doPatchCtrlState,
    patchAnimation: patchAnimNow, addAnimation: addNewAnimation,
    setKf: (bone, ch, t, val, interp = 'linear') => { const d = docRef.current; if (!animNow) return; commitDoc(DE.setKeyframe(d, animNow.uuid, bone, ch, t, val, interp)); },
    sample: (t) => sampleDocPose(docRef.current, animNow?.uuid, t),
    mesh: () => buildEntityMesh(docRef.current, sampleDocPose(docRef.current, animNow?.uuid, viewRef.current?.state.time || 0)).length,
    projectPivot: (uuid) => { const g = DE.findGroup(docRef.current, uuid); return g && viewRef.current ? viewRef.current.projectModelPoint(g.origin) : null; },
    exportBb, exportMcse, docWithTexture,
    selGroup: () => { const d = docRef.current; const info = selRef.current ? DE.getNodeInfo(d, selRef.current) : null; return info?.kind === 'group' ? DE.findGroup(d, selRef.current) : null; },
  };

  const canArmor = ARMOR_MOBS.has(mob);
  const canBack = isPlayer(mob);
  const canHorseArmor = mob === 'horse';
  const armorLabel = canHorseArmor ? (horseArmor ? ` · ${HORSE_ARMOR_NAMES[horseArmor] || horseArmor}马铠` : '') : gear.mat ? ` · ${ARMOR_NAMES[gear.mat] || gear.mat}${gear.trim ? `/${TRIM_NAMES[gear.pattern] || gear.pattern}/${gear.trim}` : ''}` : '';

  const clipKeys = Object.keys(CLIPS).filter((k) => (mob === 'horse' ? k === 'idle' || k === 'horse_walk' : k !== 'horse_walk'));
  const clipChoices = editOn && dnow?.animations?.length ? dnow.animations.map((a) => a.name) : clipKeys;
  const angles = Object.entries(stats?.angles || {});
  const warn = stats && stats.texOk === false ? '贴图缺失 · 回退角色皮肤' : '';
  const tracks = animNow ? [
    ...(activeBone ? ['rotation', 'position', 'scale'].map((ch) => ({ ch, list: boneTrack(animNow, activeBone, ch), bone: activeBone, fx: false })) : []),
    ...(showFx ? EFFECT_CHANNELS.map((ch) => ({ ch, list: boneTrack(animNow, 'effects', ch), bone: 'effects', fx: true })) : []),
  ] : [];
  const selBone = selKf?.bone || (selKf && EFFECT_CHANNELS.includes(selKf.channel) ? 'effects' : activeBone);
  const selKfObj = selKf && animNow && selBone
    ? boneTrack(animNow, selBone, selKf.channel).find((k) => Math.abs(k.time - selKf.time) < 1e-4) : null;
  const isFxSel = !!(selKfObj && EFFECT_CHANNELS.includes(selKfObj.channel));
  const fxPoint = selKfObj?.data_points?.[0] || {};
  const multiSel = selKfs.length > 1;
  const kfVal = selKfObj?.data_points?.[0]
    ? [selKfObj.data_points[0].x || 0, selKfObj.data_points[0].y || 0, selKfObj.data_points[0].z || 0]
    : (CH_NEUTRAL[selKf?.channel || 'rotation'] || [0, 0, 0]);

  /* B9 曲线视图：对选中骨骼的当前变换通道按时间采样三轴曲线 */
  const curveLen = Math.max(0.01, animNow?.length || 1);
  const curveKfs = animNow && activeBone ? boneTrack(animNow, activeBone, curveCh) : [];
  const CURVE_N = 64, CURVE_W = 1000, CURVE_H = 120, CURVE_PX = 10, CURVE_PY = 10;
  const curveVals = [];
  if (showCurve && animNow && activeBone) {
    for (let i = 0; i <= CURVE_N; i++) curveVals.push(sampleTrackCurve(curveKfs, curveCh, (curveLen * i) / CURVE_N));
  }
  let curveMin = Infinity, curveMax = -Infinity;
  for (const v of curveVals) for (const n of v) { if (n < curveMin) curveMin = n; if (n > curveMax) curveMax = n; }
  if (!Number.isFinite(curveMin) || !Number.isFinite(curveMax)) { curveMin = -1; curveMax = 1; }
  if (curveMax - curveMin < 1e-4) { curveMin -= 1; curveMax += 1; }
  const curvePad = (curveMax - curveMin) * 0.1;
  curveMin -= curvePad; curveMax += curvePad;
  const curveX = (t) => CURVE_PX + (Math.max(0, Math.min(curveLen, t)) / curveLen) * (CURVE_W - CURVE_PX * 2);
  const curveY = (val) => CURVE_H - CURVE_PY - ((val - curveMin) / (curveMax - curveMin)) * (CURVE_H - CURVE_PY * 2);
  const curvePaths = [0, 1, 2].map((axis) => curveVals.map((v, i) => `${i ? 'L' : 'M'}${curveX((curveLen * i) / CURVE_N).toFixed(1)},${curveY(v[axis]).toFixed(1)}`).join(' '));
  const curveDots = showCurve && animNow && activeBone ? curveKfs.map((k) => {
    const p = k.data_points?.[0] || {};
    return { k, vals: [Number(p.x) || 0, Number(p.y) || 0, Number(p.z) || 0] };
  }) : [];

  /* B9 时间线框选：在轨道空白处拖框选择关键帧，单击仍拨时间 */
  const startMarquee = (e) => {
    if (e.button !== 0 || !animNow) return;
    const tgt = e.target;
    if (tgt.closest('.etl-kf') || tgt.closest('button') || tgt.closest('select') || tgt.closest('input')) return;
    const bodyEl = e.currentTarget;
    const rectBody = bodyEl.getBoundingClientRect();
    const lane = tgt.closest('.etl-lane');
    const sx = e.clientX - rectBody.left, sy = e.clientY - rectBody.top;
    const start = { sx, sy, moved: false };
    const move = (ev) => {
      const x = ev.clientX - rectBody.left, y = ev.clientY - rectBody.top;
      const dx = x - start.sx, dy = y - start.sy;
      if (!start.moved && Math.hypot(dx, dy) > 4) start.moved = true;
      if (start.moved) setMarquee({ x: Math.min(start.sx, x), y: Math.min(start.sy, y), w: Math.abs(dx), h: Math.abs(dy) });
    };
    const up = (ev) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      setMarquee(null);
      const x = ev.clientX - rectBody.left, y = ev.clientY - rectBody.top;
      if (start.moved) {
        const r = {
          left: rectBody.left + Math.min(start.sx, x), right: rectBody.left + Math.max(start.sx, x),
          top: rectBody.top + Math.min(start.sy, y), bottom: rectBody.top + Math.max(start.sy, y),
        };
        const picked = [];
        const seen = new Set();
        document.querySelectorAll('.entity-tl .etl-kf').forEach((el) => {
          const b = el.getBoundingClientRect();
          const cx = b.left + b.width / 2, cy = b.top + b.height / 2;
          if (cx >= r.left && cx <= r.right && cy >= r.top && cy <= r.bottom) {
            const bone = el.dataset.bone, channel = el.dataset.ch, t = Number(el.dataset.time);
            const key = `${bone}|${channel}|${t}`;
            if (!seen.has(key)) { seen.add(key); picked.push({ bone, channel, time: t }); }
          }
        });
        const add = ev.ctrlKey || ev.metaKey || ev.shiftKey;
        const merged = add ? [...(selKfsRef.current || [])] : [];
        for (const p of picked) {
          if (!merged.some((s) => s.bone === p.bone && s.channel === p.channel && Math.abs(s.time - p.time) < 1e-4)) merged.push(p);
        }
        applyKfSel(merged);
        setPlay(false);
        setEditMsg(`框选 ${picked.length} 个关键帧`);
        return;
      }
      if (lane) {
        const lr = lane.getBoundingClientRect();
        const t = Math.max(0, Math.min(animNow.length, ((ev.clientX - lr.left) / lr.width) * animNow.length));
        setPlay(false); scrub(Math.round(t * 100) / 100);
      }
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    e.preventDefault();
  };

  const piv = editOn && groupSel && viewRef.current ? viewRef.current.projectModelPoint(groupSel.origin) : null;
  const numRow = (label, vals, onChange, opts = {}) => (
    <div className="etl-xyzrow">
      <span className="etl-lbl">{label}</span>
      <div className="etl-xyz">
        {[0, 1, 2].map((i) => (
          <NumberField key={i} value={vals?.[i] ?? 0} step={opts.step ?? 0.5} digits={opts.digits ?? 2}
            onChange={(v) => { const n = (vals || [0, 0, 0]).slice(); n[i] = r3(v); onChange(n); }} />
        ))}
      </div>
    </div>
  );
  const flagBox = (key, label, checked) => (
    <label className="etl-flag"><input type="checkbox" checked={!!checked} onChange={(e) => patchSelected({ [key]: e.target.checked })} />{label}</label>
  );

  return (
    <div className="entity-panel">
      <AreaHeader
        node={node}
        ctx={ctx}
        right={
          <>
            <span className="mono" style={{ color: 'var(--tx-3)' }}>
              {stats ? `${stats.faces} 面${stats.armorFaces ? `（含盔甲 ${stats.armorFaces}）` : ''}${stats.horseArmorFaces ? `（含马铠 ${stats.horseArmorFaces}）` : ''}${stats.backFaces ? `（含背部 ${stats.backFaces}）` : ''} · ${fmt(stats.length, 2)}s` : status}
            </span>
            {warn ? <span className="entity-warn">{warn}</span> : null}
          </>
        }
      >
        <span className="ttl">实体</span>
        <span className="divider" />
        <select className="sel" value={mob} onChange={(e) => chooseMob(e.target.value)} title="实体模型">
          {ENTITY_MOBS.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
        </select>
        <select className="sel" value={clip} onChange={(e) => chooseClip(e.target.value)} title="动画片段">
          {(clipChoices.includes(clip) ? clipChoices : [clip, ...clipChoices]).map((k) => <option key={k} value={k}>{CLIP_NAMES[k] || k}</option>)}
        </select>
        <button type="button" className={`ch-chip ${ai ? 'on' : ''}`} onClick={toggleAi} disabled={!AI_MOBS.has(mob)} title={AI_MOBS.has(mob) ? 'AI 演示：行为机推片段' : '该实体没有行为机'}>
          <RotateCw size={12} strokeWidth={1.8} /> AI
        </button>
        <button type="button" className={`ch-chip ${editOn ? 'on' : ''}`} onClick={toggleEdit} title="骨骼 / 关键帧编辑（ModelDoc）">
          <Bone size={12} strokeWidth={1.8} /> 编辑
        </button>
      </AreaHeader>

      <div className="area-body">
        <div className="entity-stage">
          <canvas ref={canvasRef} onContextMenu={(e) => e.preventDefault()} />
          <div className="entity-ovl">
            <span className="mono">{ENTITY_MOBS.find((m) => m.id === mob)?.name} · {CLIP_NAMES[clip] || clip}</span>
            <span className="mono dim">{ai ? `AI · ${STATE_NAMES[stats?.aiState] || stats?.aiState || '演示'}${stats?.aiDist != null ? ` · ${fmt(stats.aiDist, 1)} 格` : ''}` : '手动'}{armorLabel}{canBack && back.item ? ` · ${back.item === 'cape' ? '披风' : '鞘翅'}` : ''}</span>
          </div>
          {editOn && piv && piv.visible ? (
            <div className="entity-pivot" style={{ left: piv.x, top: piv.y }} title="拖动移动骨骼枢轴（相机平面）" onPointerDown={startPivotDrag}><i /></div>
          ) : null}
          {editOn && dnow ? (
            <div className="entity-tl">
              <div className="etl-hd">
                <button type="button" className="etl-btn" title={playing ? '暂停' : '播放'} onClick={() => setPlay(!playing)}>
                  {playing ? <Pause size={12} /> : <Play size={12} />}
                </button>
                <select className="sel etl-sel" value={animNameShown} title="动画" onChange={(e) => chooseClip(e.target.value)}>
                  {dnow.animations.map((a) => <option key={a.uuid} value={a.name}>{a.name}</option>)}
                </select>
                <select className="sel etl-sel etl-loop" value={animNow?.loop || 'loop'} title="循环模式" onChange={(e) => patchAnimNow({ loop: e.target.value })} disabled={!animNow}>
                  {Object.keys(LOOP_NAMES).map((k) => <option key={k} value={k}>{LOOP_NAMES[k]}</option>)}
                </select>
                <span className="etl-lbl">时长</span>
                <NumberField value={animNow?.length || 1} min={0.05} max={30} step={0.05} digits={2} onChange={(v) => patchAnimNow({ length: v })} />
                <span className="mono etl-time">{fmt(time, 2)}s</span>
                <button type="button" className={`etl-btn etl-tgl etl-fxbtn ${showFx ? 'on' : ''}`} title="显示声音/粒子/指令特效关键帧轨道" onClick={() => setShowFx((v) => !v)}>特效</button>
                <button type="button" className={`etl-btn etl-tgl etl-curvebtn ${showCurve ? 'on' : ''}`} title="显示三轴曲线视图" onClick={() => setShowCurve((v) => !v)}><Activity size={11} />曲线</button>
                <button type="button" className={`etl-btn etl-tgl etl-ctrlbtn ${showCtrl ? 'on' : ''}`} title="动画控制器与 Molang 字段透传" onClick={() => setShowCtrl((v) => !v)}><SlidersHorizontal size={11} />控制器</button>
                <button type="button" className="etl-btn etl-copy" title="复制选中关键帧" disabled={!selKfs.length} onClick={copySelKeys}><Copy size={11} /></button>
                <button type="button" className="etl-btn etl-paste" title="在当前时间粘贴关键帧" disabled={!kbClip} onClick={pasteKeys}><ClipboardPaste size={11} /></button>
                <button type="button" className="etl-btn" title="新建动画" onClick={addNewAnimation}><Plus size={12} /></button>
              </div>
              <div className="etl-body" onPointerDown={startMarquee}>
                {marquee ? <div className="etl-marquee" style={{ left: marquee.x, top: marquee.y, width: marquee.w, height: marquee.h }} /> : null}
                {tracks.length ? tracks.map(({ ch, list, bone, fx }) => (
                  <div className="etl-ch" key={`${bone}-${ch}`}>
                    <span className={`etl-ch-name ${fx ? 'etl-fxname' : ''}`}>{CH_NAMES[ch]}</span>
                    <div className={`etl-lane ${fx ? 'etl-lane-fx' : ''}`} data-ch={ch} data-bone={bone} data-fx={fx ? '1' : '0'} title="点击空白处拨时间 · 拖动框选关键帧">
                      {list.map((k) => (
                        <button type="button" key={`${bone}-${ch}-${k.time}`}
                          data-bone={bone} data-ch={ch} data-time={k.time}
                          className={`etl-kf ${AT.isKeyframeSelected(selKfs, bone, ch, k.time) ? 'on' : ''}`}
                          style={{ left: `${Math.min(100, Math.max(0, (k.time / (animNow.length || 1)) * 100))}%` }}
                          title={fx
                            ? `${fmt(k.time, 2)}s · ${FX_CH_NAMES[ch]}${k.data_points?.[0]?.effect ? ` · ${k.data_points[0].effect}` : ''}`
                            : `${fmt(k.time, 2)}s · ${INTERP_NAMES[k.interpolation] || k.interpolation}`}
                          onClick={(e) => { e.stopPropagation(); selectKeyframe(ch, k, bone, e); }}
                        />
                      ))}
                    </div>
                    <button type="button" className="etl-add" data-add-ch={ch} data-add-bone={bone} title={`在 ${fmt(time, 2)}s 添加${CH_NAMES[ch]}关键帧`} disabled={!bone} onClick={() => addKey(ch, bone)}><Plus size={11} /></button>
                  </div>
                )) : <div className="etl-empty">在右栏「骨架编辑」选中骨骼后可编辑关键帧（拖入关键帧点；或点顶栏「特效」直接编辑声音/粒子/指令）</div>}
              </div>
              {showCurve ? (
                <div className="etl-curveview">
                  <div className="etl-curve-head">
                    <span className="etl-lbl">曲线</span>
                    <select className="sel etl-curvech" value={curveCh} onChange={(e) => setCurveCh(e.target.value)} title="曲线通道">
                      {['rotation', 'position', 'scale'].map((ch) => <option key={ch} value={ch}>{CH_NAMES[ch]}</option>)}
                    </select>
                    <span className="etl-curve-legend mono"><i className="cx">X</i><i className="cy">Y</i><i className="cz">Z</i>{activeBone ? ` · ${activeBone}` : ''}</span>
                  </div>
                  {activeBone && animNow ? (
                    <svg className="etl-curve-svg" viewBox={`0 0 ${CURVE_W} ${CURVE_H}`} preserveAspectRatio="none">
                      {[0.25, 0.5, 0.75].map((p) => <line key={p} className="etl-curve-grid" x1={CURVE_PX} x2={CURVE_W - CURVE_PX} y1={CURVE_H * p} y2={CURVE_H * p} />)}
                      {[0, 0.25, 0.5, 0.75, 1].map((p) => <line key={p} className="etl-curve-grid" x1={curveX(curveLen * p)} x2={curveX(curveLen * p)} y1={CURVE_PY} y2={CURVE_H - CURVE_PY} />)}
                      {curvePaths.map((d, axis) => <path key={axis} className={`etl-curve-path etl-curve-${['x', 'y', 'z'][axis]}`} d={d} />)}
                      <line className="etl-curve-playhead" x1={curveX(time)} x2={curveX(time)} y1={CURVE_PY} y2={CURVE_H - CURVE_PY} />
                      {curveDots.map(({ k, vals }) => (
                        <g key={k.uuid} className="etl-curve-dot" data-time={k.time} onClick={(e) => { e.stopPropagation(); selectKeyframe(curveCh, k, activeBone); }}>
                          <rect className="etl-curve-hit" x={curveX(k.time) - 6} y={CURVE_PY} width={12} height={CURVE_H - CURVE_PY * 2} fill="transparent" pointerEvents="all" />
                          {[0, 1, 2].map((axis) => {
                            const cx = curveX(k.time), cy = curveY(vals[axis]);
                            return <line key={axis} className={`etl-curve-mark etl-curve-${['x', 'y', 'z'][axis]}`} x1={cx - 3} x2={cx + 3} y1={cy} y2={cy} />;
                          })}
                        </g>
                      ))}
                    </svg>
                  ) : <div className="etl-empty">选中骨骼后显示三轴曲线</div>}
                </div>
              ) : null}
              {showCtrl && animNow ? (
                <div className="etl-ctrlpanel">
                  <div className="etl-animfields">
                    {ANIM_MOLANG_FIELDS.map(([key]) => (
                      <label className="etl-fld etl-animfieldrow" key={key}>
                        <span className="etl-lbl">{key}</span>
                        <input className={`etl-inp etl-animfield etl-animfield-${key}`} key={`${animNow.uuid}-${key}-${animNow[key] || ''}`}
                          defaultValue={animNow[key] || ''} placeholder="Molang 原样透传" spellCheck={false}
                          onBlur={(e) => { if ((animNow[key] || '') !== e.target.value) patchAnimNow({ [key]: e.target.value }); }}
                          onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
                      </label>
                    ))}
                  </div>
                  <div className="etl-ctrl-row">
                    <span className="etl-lbl">控制器</span>
                    <select className="sel etl-ctrl-select" value={activeCtrl?.uuid || ''} onChange={(e) => { setSelCtrl(e.target.value); setSelCtrlState(null); }}>
                      {!controllers.length ? <option value="">（无）</option> : null}
                      {controllers.map((c) => <option key={c.uuid} value={c.uuid}>{c.name}</option>)}
                    </select>
                    <button type="button" className="etl-btn etl-tgl etl-ctrl-add" title="新增动画控制器" onClick={doAddCtrl}><Plus size={10} />控制器</button>
                    <button type="button" className="etl-btn etl-tgl etl-ctrl-del" title="删除当前控制器" disabled={!activeCtrl} onClick={doRemoveCtrl}><Trash2 size={10} /></button>
                  </div>
                  {activeCtrl ? (
                    <>
                      <div className="etl-ctrl-row">
                        <span className="etl-lbl">名称</span>
                        <input className="etl-inp etl-ctrl-name" key={`${activeCtrl.uuid}-${activeCtrl.name}`} defaultValue={activeCtrl.name} spellCheck={false}
                          onBlur={(e) => { const v = e.target.value.trim(); if (v && v !== activeCtrl.name) doPatchCtrl({ name: v }); }}
                          onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
                        <span className="etl-lbl">初始</span>
                        <select className="sel etl-ctrl-init" value={activeCtrl.initial_state || activeCtrl.states[0]?.uuid || ''} onChange={(e) => doPatchCtrl({ initial_state: e.target.value })}>
                          {activeCtrl.states.map((s) => <option key={s.uuid} value={s.uuid}>{s.name}</option>)}
                        </select>
                        <button type="button" className="etl-btn etl-tgl etl-ctrl-addstate" title="新增状态" onClick={doAddCtrlState}><Plus size={10} />状态</button>
                        <button type="button" className="etl-btn etl-tgl etl-ctrl-delstate" title="删除当前状态" disabled={activeCtrl.states.length <= 1} onClick={doRemoveCtrlState}><Trash2 size={10} /></button>
                      </div>
                      {activeState ? (
                        <>
                          <div className="etl-ctrl-row">
                            <span className="etl-lbl">状态</span>
                            <select className="sel etl-ctrl-state" value={activeState.uuid} onChange={(e) => setSelCtrlState(e.target.value)}>
                              {activeCtrl.states.map((s) => <option key={s.uuid} value={s.uuid}>{s.name}</option>)}
                            </select>
                            <input className="etl-inp etl-ctrl-sname" key={`${activeState.uuid}-${activeState.name}`} defaultValue={activeState.name} spellCheck={false}
                              onBlur={(e) => { const v = e.target.value.trim(); if (v && v !== activeState.name) doPatchCtrlState({ name: v }); }}
                              onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
                            <span className="etl-lbl">blend</span>
                            <NumberField value={activeState.blend_transition || 0} min={0} step={0.05} digits={2} onChange={(v) => doPatchCtrlState({ blend_transition: v })} />
                            <label className="etl-flag" title="blend_via_shortest_path"><input type="checkbox" className="etl-ctrl-shortest" checked={!!activeState.blend_via_shortest_path} onChange={(e) => doPatchCtrlState({ blend_via_shortest_path: e.target.checked })} />最短路径</label>
                          </div>
                          <div className="etl-ctrl-row etl-ctrl-scripts">
                            <span className="etl-lbl">on_entry</span>
                            <input className="etl-inp etl-ctrl-entry" key={`${activeState.uuid}-entry-${activeState.on_entry}`} defaultValue={activeState.on_entry || ''} spellCheck={false}
                              onBlur={(e) => { if ((activeState.on_entry || '') !== e.target.value) doPatchCtrlState({ on_entry: e.target.value }); }}
                              onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
                            <span className="etl-lbl">on_exit</span>
                            <input className="etl-inp etl-ctrl-exit" key={`${activeState.uuid}-exit-${activeState.on_exit}`} defaultValue={activeState.on_exit || ''} spellCheck={false}
                              onBlur={(e) => { if ((activeState.on_exit || '') !== e.target.value) doPatchCtrlState({ on_exit: e.target.value }); }}
                              onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
                          </div>
                          <div className="etl-ctrl-row etl-ctrl-jsonrow">
                            <span className="etl-lbl">状态 JSON</span>
                            <textarea className="etl-inp etl-ctrl-statejson" key={JSON.stringify(activeState)}
                              defaultValue={JSON.stringify({
                                animations: activeState.animations, transitions: activeState.transitions,
                                sounds: activeState.sounds, particles: activeState.particles,
                                blend_transition_curve: activeState.blend_transition_curve,
                              }, null, 2)} spellCheck={false} rows={3} />
                            <button type="button" className="etl-btn etl-tgl etl-ctrl-applyjson" title="按 JSON 透传状态字段（不解释 Molang）"
                              onClick={(e) => { const ta = e.currentTarget.parentElement.querySelector('.etl-ctrl-statejson'); if (ta) applyCtrlStateJson(ta.value); }}>应用</button>
                          </div>
                        </>
                      ) : <div className="etl-empty">控制器没有状态，点「+ 状态」创建</div>}
                    </>
                  ) : <div className="etl-empty">尚无动画控制器；点「+ 控制器」创建，条件与脚本字段原样透传、不求值 Molang</div>}
                </div>
              ) : null}
              {multiSel ? (
                <div className="etl-kfedit etl-multiedit">
                  <span className="etl-kflbl">已选 {selKfs.length} 个关键帧</span>
                  <select className="sel etl-sel etl-multi-interp" value="" title="批量修改插值" onChange={(e) => { if (e.target.value) batchInterp(e.target.value); }}>
                    <option value="">批量插值…</option>
                    {Object.keys(INTERP_NAMES).map((k) => <option key={k} value={k}>{INTERP_NAMES[k]}</option>)}
                  </select>
                  <button type="button" className="etl-del" title="删除选中关键帧" onClick={deleteSelKeyframe}><Trash2 size={11} /></button>
                </div>
              ) : selKfObj ? (
                isFxSel ? (
                  <div className="etl-kfedit etl-fxedit">
                    <span className="etl-kflbl">{FX_CH_NAMES[selKf.channel]}</span>
                    {selKf.channel !== 'timeline' ? (
                      <input className="etl-inp etl-fx-effect" key={`fx-effect-${fxPoint.effect || ''}`} defaultValue={fxPoint.effect || ''} placeholder={selKf.channel === 'sound' ? '声音事件 id' : '粒子 id'} spellCheck={false}
                        onBlur={(e) => { if ((fxPoint.effect || '') !== e.target.value) patchSelKeyframe({ effect: e.target.value }); }}
                        onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
                    ) : null}
                    {selKf.channel !== 'timeline' ? (
                      <input className="etl-inp etl-fx-locator" key={`fx-loc-${fxPoint.locator || ''}`} defaultValue={fxPoint.locator || ''} placeholder="定位器" spellCheck={false}
                        onBlur={(e) => { if ((fxPoint.locator || '') !== e.target.value) patchSelKeyframe({ locator: e.target.value }); }}
                        onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
                    ) : null}
                    <input className="etl-inp etl-fx-script" key={`fx-script-${fxPoint.script || ''}`} defaultValue={fxPoint.script || ''} placeholder={selKf.channel === 'timeline' ? '指令 / Molang 透传' : 'pre-effect Molang'} spellCheck={false}
                      onBlur={(e) => { if ((fxPoint.script || '') !== e.target.value) patchSelKeyframe({ script: e.target.value }); }}
                      onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
                    {selKf.channel === 'particle' ? (
                      <label className="etl-flag" title="bind_to_actor"><input type="checkbox" className="etl-fx-bind" checked={fxPoint.bind_to_actor !== false} onChange={(e) => patchSelKeyframe({ bind_to_actor: e.target.checked })} />绑定</label>
                    ) : null}
                    <button type="button" className="etl-del" title="删除关键帧" onClick={deleteSelKeyframe}><Trash2 size={11} /></button>
                  </div>
                ) : (
                  <div className="etl-kfedit">
                    <select className="sel etl-sel" value={selKfObj.interpolation} title="插值" onChange={(e) => patchSelKeyframe({ interpolation: e.target.value })}>
                      {Object.keys(INTERP_NAMES).map((k) => <option key={k} value={k}>{INTERP_NAMES[k]}</option>)}
                    </select>
                    <span className="etl-kflbl">X</span>
                    <NumberField value={kfVal[0]} digits={2} step={selKf.channel === 'rotation' ? 0.5 : 0.05} onChange={(v) => patchSelKeyframe({ value: [v, kfVal[1], kfVal[2]] })} />
                    <span className="etl-kflbl">Y</span>
                    <NumberField value={kfVal[1]} digits={2} step={selKf.channel === 'rotation' ? 0.5 : 0.05} onChange={(v) => patchSelKeyframe({ value: [kfVal[0], v, kfVal[2]] })} />
                    <span className="etl-kflbl">Z</span>
                    <NumberField value={kfVal[2]} digits={2} step={selKf.channel === 'rotation' ? 0.5 : 0.05} onChange={(v) => patchSelKeyframe({ value: [kfVal[0], kfVal[1], v] })} />
                    <button type="button" className="etl-del" title="删除关键帧" onClick={deleteSelKeyframe}><Trash2 size={11} /></button>
                  </div>
                )
              ) : <div className="etl-foot">点 ◆ 选中关键帧 · Shift/Ctrl 点选多个或拖框多选 · 点 + 加帧 · 顶栏可开关特效/曲线/控制器</div>}
            </div>
          ) : null}
          {status ? <div className="entity-empty">{status}</div> : null}
        </div>
        <aside className="entity-rail">
          {editOn && dnow ? (
            <section className="entity-sec entity-editsec">
              <h4><Bone size={12} /> 骨架编辑 <span className="etl-hdstat mono">{dnow.outliner.length} 骨 · {dnow.elements.length} 盒</span></h4>
              <div className="etl-toolbar">
                <button type="button" className="etl-btn" title="撤销" disabled={!hist.undo} onClick={undo}><Undo2 size={11} /></button>
                <button type="button" className="etl-btn" title="重做" disabled={!hist.redo} onClick={redo}><Redo2 size={11} /></button>
                <button type="button" className="btn etl-act" title="新增根骨骼" onClick={() => doAddBone(null)}><Plus size={10} />骨骼</button>
                <button type="button" className="btn etl-act" title="在选中骨骼下加子骨骼" disabled={selInfo?.kind !== 'group'} onClick={() => doAddBone(selNode)}><Plus size={10} />子骨</button>
                <button type="button" className="btn etl-act" title="在选中骨骼下加立方体" disabled={!activeGroup} onClick={doAddCube}><Plus size={10} />方块</button>
                <button type="button" className="btn etl-act etl-danger" title="删除选中节点" disabled={!selNode} onClick={doDeleteSel}><Trash2 size={10} /></button>
              </div>
              <div className="etl-root" title="把节点拖到这里移出父骨骼（回到根）"
                onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; }}
                onDrop={(e) => { e.preventDefault(); handleDrop(e.dataTransfer.getData('text/plain'), null); }}
              >根 <span className="mono">拖节点改父子 · 拖到这里回根</span></div>
              <div className="etl-tree">
                <BoneTree doc={dnow} selNode={selNode} onSelect={handleSelect} onDrop={handleDrop} onPatch={handlePatchNode} />
              </div>
              {selInfo ? (
                <div className="etl-props">
                  <label className="etl-fld">
                    <span className="etl-lbl">名字</span>
                    <input key={`${selNode}-name`} className="etl-inp" defaultValue={selInfo.kind === 'group' ? groupSel?.name : cubeSel?.name} spellCheck={false}
                      onBlur={(e) => renameSelected(e.target.value)}
                      onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
                  </label>
                  {selInfo.kind === 'group' ? (
                    <>
                      {numRow('枢轴', groupSel?.origin || [0, 0, 0], (v) => patchSelected({ origin: v }), { step: 0.5, digits: 2 })}
                      {numRow('旋转', groupSel?.rotation || [0, 0, 0], (v) => patchSelected({ rotation: v }), { step: 0.5, digits: 1 })}
                      <div className="etl-flags">
                        {flagBox('visibility', '可见', groupSel?.visibility !== false)}
                        {flagBox('export', '导出', groupSel?.export !== false)}
                        {flagBox('locked', '锁定', groupSel?.locked)}
                      </div>
                    </>
                  ) : (
                    <>
                      {numRow('起点', cubeSel?.from || [0, 0, 0], (v) => patchSelected({ from: v }), { step: 0.25, digits: 2 })}
                      {numRow('终点', cubeSel?.to || [1, 1, 1], (v) => patchSelected({ to: v }), { step: 0.25, digits: 2 })}
                      {numRow('枢轴', cubeSel?.origin || [0, 0, 0], (v) => patchSelected({ origin: v }), { step: 0.25, digits: 2 })}
                      {numRow('旋转', cubeSel?.rotation || [0, 0, 0], (v) => patchSelected({ rotation: v }), { step: 0.5, digits: 1 })}
                      <div className="etl-flags">
                        {flagBox('visibility', '可见', cubeSel?.visibility !== false)}
                        {flagBox('export', '导出', cubeSel?.export !== false)}
                        {flagBox('locked', '锁定', cubeSel?.locked)}
                        {flagBox('mirror_uv', '镜像 UV', cubeSel?.mirror_uv)}
                      </div>
                    </>
                  )}
                </div>
              ) : <div className="entity-hint">点选骨骼或立方体；拖动行可改父子，拖到组上成为子节点。</div>}
              <div className="etl-actions">
                <button type="button" className="btn etl-act" title="导出 .bbmodel 工程存档（贴图内嵌 base64）" onClick={() => { exportBb().catch(() => setEditMsg('导出 .bbmodel 失败')); }}><Download size={10} />.bbmodel</button>
                <button type="button" className="btn etl-act" title="MCSE：Java 实体模型类 + 动画 JSON 表 + 贴图 + resource-copy 行" onClick={() => { exportMcse().catch(() => setEditMsg('导出 MCSE 失败')); }}><Download size={10} />MCSE</button>
              </div>
              <div className="entity-hint">{editMsg || '金色枢轴点可拖动（相机平面）；右键拖动旋转视角，滚轮缩放。'}</div>
            </section>
          ) : null}
          <section className="entity-sec">
            <h4><PersonStanding size={12} /> 模型</h4>
            {ENTITY_MOBS.map((m) => (
              <button key={m.id} type="button" className={`entity-row ${mob === m.id ? 'on' : ''}`} onClick={() => chooseMob(m.id)}>
                <span>{m.name}</span>
                <span className="mono">{m.id}</span>
              </button>
            ))}
          </section>
          <section className="entity-sec">
            <h4><Play size={12} /> 片段</h4>
            {clipKeys.map((k) => (
              <button key={k} type="button" className={`entity-row ${clip === k ? 'on' : ''}`} onClick={() => chooseClip(k)}>
                <span>{CLIP_NAMES[k] || k}</span>
                <span className="mono">{fmt(CLIPS[k].length, 2)}s</span>
              </button>
            ))}
          </section>
          <section className="entity-sec">
            <h4><Pause size={12} /> 时间</h4>
            <div className="entity-scrub">
              <input type="range" min={0} max={stats?.length || 1} step={0.01} value={Math.min(time, stats?.length || 1)} onChange={(e) => scrub(+e.target.value)} />
              <span className="mono">{fmt(time, 2)}s</span>
            </div>
            <div className="entity-hint">拖动视口旋转 · 滚轮缩放 · 松手后继续播放</div>
          </section>
          <section className="entity-sec">
            <h4><ImageIcon size={12} /> 贴图</h4>
            <div className="entity-bone">
              <span>{mob === 'villager' && villager.baby ? 'villager_baby.png' : ENTITY_TEXTURES[mob]?.split('/').pop()}</span>
              <span className="mono">{stats?.texOk === false ? '回退' : `${stats?.texW || 64}×${stats?.texH || 64} · NEAREST`}</span>
            </div>
            <div className="entity-hint">public/entity/&lt;kind&gt;.png · 箱式 UV</div>
          </section>
          {canBack ? (
            <section className="entity-sec entity-gear">
              <h4><Layers size={12} /> 装备 · 背部</h4>
              <label className="entity-field">
                <span>背饰</span>
                <select className="sel" value={back.item} onChange={(e) => applyBack({ item: e.target.value })} title="独立装备层：PlayerCapeModel / ElytraModel">
                  <option value="">无</option>
                  {BACK_ITEMS.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                </select>
              </label>
              {back.item === 'cape' ? (
                <label className="entity-field">
                  <span>样式</span>
                  <select className="sel" value={back.cape} onChange={(e) => applyBack({ cape: e.target.value })} title="官方披风纹理">
                    {CAPE_STYLES.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                </label>
              ) : null}
              {back.item === 'elytra' ? (
                <label className="entity-field">
                  <span>姿态</span>
                  <select className="sel" value={back.open ? 'glide' : 'rest'} onChange={(e) => applyBack({ open: e.target.value === 'glide' })} title="ElytraAnimationState：静止 15°/15°，滑翔 20°/90°">
                    <option value="rest">静止</option>
                    <option value="glide">滑翔展开</option>
                  </select>
                </label>
              ) : null}
              <div className="entity-hint">body 子节点 · 不改玩家皮肤 / 专用 UV · 披风 10×16×1，鞘翅 2×(10×20×2 +1 texel)</div>
            </section>
          ) : null}
          {canHorseArmor ? (
            <section className="entity-sec entity-gear">
              <h4><Layers size={12} /> 装备 · 马铠</h4>
              <label className="entity-field">
                <span>材质</span>
                <select className="sel" value={horseArmor} onChange={(e) => applyHorseArmor(e.target.value)} title="26.4 equipment/horse_body：皮革底 + 缝线 overlay">
                  <option value="">无</option>
                  {HORSE_ARMOR_MATS.map((m) => <option key={m} value={m}>{HORSE_ARMOR_NAMES[m] || m}</option>)}
                </select>
              </label>
              {horseArmor === 'leather' ? (
                <label className="entity-field">
                  <span>染皮</span>
                  <span className="entity-dye">
                    <input type="color" value={horseDye} onChange={(e) => { setHorseDye(e.target.value); applyHorseArmor('leather', e.target.value); }} title="皮革马铠染色" />
                    <span className="mono">{horseDye.toUpperCase()}</span>
                  </span>
                </label>
              ) : null}
              <div className="entity-hint">HorseModel + CubeDeformation 0.1 · 皮革染色底 + leather_overlay 缝线 · 与本体共面用 polygon offset</div>
            </section>
          ) : null}
          {canArmor ? (
            <section className="entity-sec entity-gear">
              <h4><Palette size={12} /> 装备 · 盔甲</h4>
              <label className="entity-field">
                <span>材质</span>
                <select className="sel" value={gear.mat} onChange={(e) => applyGear({ mat: e.target.value, trim: '', pattern: '' })} title="盔甲材质">
                  <option value="">无</option>
                  {ARMOR_MATS.map((m) => <option key={m} value={m}>{ARMOR_NAMES[m] || m}</option>)}
                </select>
              </label>
              <label className="entity-field">
                <span><Shapes size={10} /> 纹饰</span>
                <select className="sel" value={gear.trim} disabled={!gear.mat} onChange={(e) => applyGear({ trim: e.target.value })} title="纹饰材质">
                  <option value="">无</option>
                  {Object.keys(TRIM_HEX).map((m) => <option key={m} value={m}>{m}</option>)}
                </select>
              </label>
              <label className="entity-field">
                <span><Layers size={10} /> 图案</span>
                <select className="sel" value={gear.pattern} disabled={!gear.mat || !gear.trim} onChange={(e) => applyGear({ pattern: e.target.value })} title="盔甲纹饰图案">
                  <option value="">无</option>
                  {TRIM_PATTERNS.map((p) => <option key={p} value={p}>{TRIM_NAMES[p] || p}</option>)}
                </select>
              </label>
              {gear.mat === 'leather' ? (
                <label className="entity-field">
                  <span>染皮</span>
                  <span className="entity-dye">
                    <input type="color" value={gear.dye} onChange={(e) => applyGear({ dye: e.target.value })} title="皮革染色" />
                    <span className="mono">{gear.dye.toUpperCase()}</span>
                  </span>
                </label>
              ) : null}
              <div className="entity-hint">装备本体 → 皮革缝线 → 纹饰蒙版，三层共面外扩 0.2 texel</div>
            </section>
          ) : null}
          {mob === 'villager' ? (
            <section className="entity-sec">
              <h4><PersonStanding size={12} /> 村民变体</h4>
              <label className="entity-field">
                <span>幼年</span>
                <input type="checkbox" checked={!!villager.baby} onChange={(e) => applyVillager({ baby: e.target.checked })} title="BabyVillagerModel：只保留 base + baby/type 两层" />
              </label>
              <label className="entity-field">
                <span>群系</span>
                <select className="sel" value={villager.type} onChange={(e) => applyVillager({ type: e.target.value })} title="村民群系类型">
                  {VILLAGER_TYPES.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
                </select>
              </label>
              <label className="entity-field">
                <span>职业</span>
                <select className="sel" value={villager.profession} disabled={!!villager.baby} onChange={(e) => applyVillager({ profession: e.target.value })} title="村民职业（幼年不画职业层）">
                  {VILLAGER_PROFESSIONS.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
                </select>
              </label>
              <label className="entity-field">
                <span>等级</span>
                <select className="sel" value={villager.level} disabled={!!villager.baby || villager.profession === 'none' || villager.profession === 'nitwit'} onChange={(e) => applyVillager({ level: +e.target.value })} title="职业等级徽章（幼年不画等级层）">
                  {VILLAGER_LEVELS.map((v) => <option key={v.id} value={v.n}>{v.n} · {v.name}</option>)}
                </select>
              </label>
              <div className="entity-hint">成年：base → type → profession → level；幼年：base + baby/type，职业/等级层按原版跳过</div>
            </section>
          ) : null}
          <section className="entity-sec">
            <h4><Bone size={12} /> 骨骼</h4>
            {angles.length ? angles.map(([part, a]) => (
              <div className="entity-bone" key={part}>
                <span>{part}</span>
                <span className="mono">{fmt(a[0] || 0, 1)}° / {fmt(a[1] || 0, 1)}° / {fmt(a[2] || 0, 1)}°</span>
              </div>
            )) : <div className="entity-hint">等待帧…</div>}
          </section>
        </aside>
      </div>
    </div>
  );
}
