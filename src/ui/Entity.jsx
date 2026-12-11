/* 实体工作区：真骨架 + boxUV 贴图 + 片段/AI 驱动
 *
 * 远端 EntityStudio 是绑死 #cv 的单页脚本，这里抽成 EntityView 类后挂到 React 区域。
 * 纹理：public/entity/<kind>.png 不在仓库时回退 public/skins/character.png；
 * 骨架、UV、片段和 AI 仍是真数据，先把第六工作区跑通。
 */
import React, { useEffect, useRef, useState } from 'react';
import { AreaHeader } from './AreaTree.jsx';
import { IconButton } from './widgets.jsx';
import { Bone, Image as ImageIcon, PersonStanding, Play, Pause, RotateCw } from './icons.jsx';
import { EntityView, ENTITY_MOBS, ENTITY_TEXTURES } from '../entity/EntityView.js';
import { CLIPS } from '../entity/clips.js';

const fmt = (n, d = 0) => Number(n).toFixed(d);
const CLIP_NAMES = { idle: '待机', walk: '行走', run: '奔跑', wave: '挥手', shoot: '射击', ignite: '点燃', look: '张望' };
const STATE_NAMES = { idle: '待机', walk: '行走', run: '奔跑', attack: '攻击', fuse: '引信', dead: '消失' };

/* 深链：?mob=skeleton&clip=wave&ai=1&yaw=3.4 —— 截图与分享视角用 */
function fromQuery() {
  const q = new URLSearchParams(location.search);
  const mob = ENTITY_MOBS.some((m) => m.id === q.get('mob')) ? q.get('mob') : 'zombie';
  const clip = CLIPS[q.get('clip')] ? q.get('clip') : 'idle';
  return { mob, clip, ai: q.get('ai') === '1', yaw: q.get('yaw') != null ? +q.get('yaw') : undefined, pitch: q.get('pitch') != null ? +q.get('pitch') : undefined };
}

export default function Entity({ node, ctx }) {
  const canvasRef = useRef(null);
  const viewRef = useRef(null);
  const init = React.useRef(fromQuery());
  const [mob, setMob] = useState(init.current.mob);
  const [clip, setClip] = useState(init.current.clip);
  const [ai, setAi] = useState(init.current.ai);
  const [time, setTime] = useState(0);
  const [stats, setStats] = useState(null);
  const [status, setStatus] = useState('准备中…');

  useEffect(() => {
    const cv = canvasRef.current;
    if (!cv) return undefined;
    let v;
    try {
      v = new EntityView(cv, { mob, clip, ai, yaw: init.current.yaw, pitch: init.current.pitch });
      viewRef.current = v;
      setStatus('');
      /* 调试钩子：断言与截图脚本只读这里 */
      window.__entity = () => ({ ...v.stats(), view: v });
      window.__entitySet = (o = {}) => {
        if (o.mob) { setMob(o.mob); v.setMob(o.mob); }
        if (o.clip) { setClip(o.clip); v.setClip(o.clip); }
        if (o.time != null) { setTime(o.time); v.setTime(o.time); }
        if (o.ai != null) { setAi(o.ai); v.setAi(o.ai); }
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
    viewRef.current?.setMob(id);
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
    const next = !ai;
    setAi(next);
    viewRef.current?.setAi(next);
  };

  const angles = Object.entries(stats?.angles || {});
  const warn = stats && stats.texOk === false ? '贴图缺失 · 用角色皮肤' : '';

  return (
    <div className="entity-panel">
      <AreaHeader
        node={node}
        ctx={ctx}
        right={
          <>
            <span className="mono" style={{ color: 'var(--tx-3)' }}>
              {stats ? `${stats.faces} 面 · ${fmt(stats.length, 2)}s` : status}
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
          {Object.keys(CLIPS).map((k) => <option key={k} value={k}>{CLIP_NAMES[k] || k}</option>)}
        </select>
        <button type="button" className={`ch-chip ${ai ? 'on' : ''}`} onClick={toggleAi} title="AI 演示：行为机推片段">
          <RotateCw size={12} strokeWidth={1.8} /> AI
        </button>
      </AreaHeader>

      <div className="area-body">
        <div className="entity-stage">
          <canvas ref={canvasRef} />
          <div className="entity-ovl">
            <span className="mono">{ENTITY_MOBS.find((m) => m.id === mob)?.name} · {CLIP_NAMES[clip] || clip}</span>
            <span className="mono dim">{ai ? `AI · ${STATE_NAMES[stats?.aiState] || stats?.aiState || '演示'}${stats?.aiDist != null ? ` · ${fmt(stats.aiDist, 1)} 格` : ''}` : '手动'}</span>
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
            {Object.keys(CLIPS).map((k) => (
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
              <span>{ENTITY_TEXTURES[mob]?.split('/').pop()}</span>
              <span className="mono">{stats?.texOk === false ? '回退' : '64×64 · NEAREST'}</span>
            </div>
            <div className="entity-hint">public/entity/&lt;kind&gt;.png · 箱式 UV</div>
          </section>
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
