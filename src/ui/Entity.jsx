/* 实体工作区：真骨架 + boxUV 贴图 + 片段/AI 驱动
 *
 * 远端 EntityStudio 是绑死 #cv 的单页脚本，这里抽成 EntityView 类后挂到 React 区域。
 * 纹理：public/entity/<kind>.png 不在仓库时回退 public/skins/character.png；
 * 骨架、UV、片段和 AI 仍是真数据，先把第六工作区跑通。
 */
import React, { useEffect, useRef, useState } from 'react';
import { AreaHeader } from './AreaTree.jsx';
import { IconButton } from './widgets.jsx';
import { Bone, Image as ImageIcon, PersonStanding, Play, Pause, RotateCw, Palette, Shapes, Layers } from './icons.jsx';
import { EntityView, ENTITY_MOBS, ENTITY_TEXTURES, ARMOR_MATS, ARMOR_MOBS, HORSE_ARMOR_MATS, AI_MOBS } from '../entity/EntityView.js';
import { BACK_ITEMS, CAPE_STYLES, isPlayer } from '../entity/back.js';
import { CLIPS } from '../entity/clips.js';
import { TRIM_HEX, TRIM_PATTERNS } from '../shared/trim.js';
import { VILLAGER_TYPES, VILLAGER_PROFESSIONS, VILLAGER_LEVELS, VILLAGER_DEFAULT } from '../entity/villager.js';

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
      /* 调试钩子：断言与截图脚本只读这里 */
      window.__entity = () => ({ ...v.stats(), view: v });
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
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const chooseMob = (id) => {
    setMob(id);
    if (id !== 'horse' && clip === 'horse_walk') { setClip('idle'); viewRef.current?.setClip('idle'); }
    viewRef.current?.setMob(id);
    if (!AI_MOBS.has(id)) { setAi(false); viewRef.current?.setAi(false); }
    if (id === 'horse') viewRef.current?.setHorseArmor(horseArmor, horseDye);
    setTime(0);
  };
  const chooseClip = (name) => {
    setClip(name);
    viewRef.current?.setClip(name);
    setTime(0);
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
    setVillager(next);
    viewRef.current?.setVillager(next);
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
  const canArmor = ARMOR_MOBS.has(mob);
  const canBack = isPlayer(mob);
  const canHorseArmor = mob === 'horse';
  const armorLabel = canHorseArmor ? (horseArmor ? ` · ${HORSE_ARMOR_NAMES[horseArmor] || horseArmor}马铠` : '') : gear.mat ? ` · ${ARMOR_NAMES[gear.mat] || gear.mat}${gear.trim ? `/${TRIM_NAMES[gear.pattern] || gear.pattern}/${gear.trim}` : ''}` : '';

  const clipKeys = Object.keys(CLIPS).filter((k) => (mob === 'horse' ? k === 'idle' || k === 'horse_walk' : k !== 'horse_walk'));
  const angles = Object.entries(stats?.angles || {});
  const warn = stats && stats.texOk === false ? '贴图缺失 · 回退角色皮肤' : '';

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
          {clipKeys.map((k) => <option key={k} value={k}>{CLIP_NAMES[k] || k}</option>)}
        </select>
        <button type="button" className={`ch-chip ${ai ? 'on' : ''}`} onClick={toggleAi} disabled={!AI_MOBS.has(mob)} title={AI_MOBS.has(mob) ? 'AI 演示：行为机推片段' : '该实体没有行为机'}>
          <RotateCw size={12} strokeWidth={1.8} /> AI
        </button>
      </AreaHeader>

      <div className="area-body">
        <div className="entity-stage">
          <canvas ref={canvasRef} />
          <div className="entity-ovl">
            <span className="mono">{ENTITY_MOBS.find((m) => m.id === mob)?.name} · {CLIP_NAMES[clip] || clip}</span>
            <span className="mono dim">{ai ? `AI · ${STATE_NAMES[stats?.aiState] || stats?.aiState || '演示'}${stats?.aiDist != null ? ` · ${fmt(stats.aiDist, 1)} 格` : ''}` : '手动'}{armorLabel}{canBack && back.item ? ` · ${back.item === 'cape' ? '披风' : '鞘翅'}` : ''}</span>
          </div>
          {status ? <div className="entity-empty">{status}</div> : null}
        </div>
        <aside className="entity-rail">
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
