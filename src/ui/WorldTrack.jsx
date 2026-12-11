/* 世界工作区 · 动作轨道
 *
 * 视频追踪生成的是 { keys:[{t, pose, face}], duration } 的关键帧轨道；这里直接
 * 复用外壳的 Curve（同一条曲线、同一套手柄和拖动语义），只是把播放头换成舞台
 * 时钟，把通道表放到左侧。世界页不再为了看曲线跳回 world.html。
 */
//    GitHub@StarsailsClover
import React, { useEffect, useMemo, useState } from 'react';
import Curve from './Curve.jsx';
import { channelsOf, keyValue } from '../lib/curve.js';
import { evaluateTrack } from '../lib/timeline.js';
import { Activity, Pause, Play, Spline, X } from './icons.jsx';

function setChannel(key, bone, axis, v) {
  if (bone === 'face') {
    key.face = key.face || {};
    if (axis === 'gazeX' || axis === 'gazeY') {
      key.face.gaze = key.face.gaze || { x: 0, y: 0 };
      key.face.gaze[axis === 'gazeX' ? 'x' : 'y'] = v;
    } else key.face[axis] = v;
    return;
  }
  key.pose = key.pose || {};
  key.pose[bone] = key.pose[bone] || {};
  if (Math.abs(v) < 1e-7) delete key.pose[bone][axis];
  else key.pose[bone][axis] = v;
  if (!Object.keys(key.pose[bone]).length) delete key.pose[bone];
}

const clone = (v) => JSON.parse(JSON.stringify(v));

export default function WorldTrack({ track, time = 0, playing = true, onToggle, onSeek, onChange, onClose }) {
  const channels = useMemo(() => channelsOf(track), [track]);
  const [chId, setChId] = useState('');
  const [sel, setSel] = useState(-1);
  const [multi, setMulti] = useState([]);
  const active = channels.find((c) => c.id === chId) || channels[0] || null;

  useEffect(() => {
    if (!channels.length) setChId('');
    else if (!channels.some((c) => c.id === chId)) setChId(channels[0].id);
  }, [channels, chId]);

  const duration = Math.max(track.duration || 1, 1e-6);
  const at = Math.max(0, Math.min(duration, Number(time) || 0));
  const update = (fn) => {
    const next = clone(track);
    fn(next);
    onChange?.(next);
  };
  const pick = (i, add) => {
    setSel(i);
    setMulti((prev) => (add ? [...new Set([...prev, i])] : [i]));
  };
  const pickMany = (ids, add) => {
    setMulti((prev) => (add ? [...new Set([...prev, ...ids])] : ids));
    setSel(ids.length ? ids[ids.length - 1] : -1);
  };
  const value = (bone, axis, i, v) => {
    update((next) => { if (next.keys[i]) setChannel(next.keys[i], bone, axis, v); });
  };
  const valueMany = (bone, axis, ids, dv) => {
    update((next) => {
      for (const i of ids) {
        if (!next.keys[i]) continue;
        setChannel(next.keys[i], bone, axis, keyValue(next, i, bone, axis) + dv);
      }
    });
  };
  const tangent = (bone, axis, i, v, side) => {
    update((next) => {
      const k = next.keys[i];
      if (!k) return;
      const box = side === 'in' ? 'tanIn' : 'tanOut';
      k[box] = k[box] || {};
      k[box][bone] = k[box][bone] || {};
      k[box][bone][axis] = v;
    });
  };
  const insert = (bone, axis, t, v) => {
    update((next) => {
      if (next.keys.some((k) => Math.abs(k.t - t) < 1e-4)) return;
      const ev = evaluateTrack(next, t);
      const key = { t: +t.toFixed(4), pose: clone(ev.pose || {}), face: clone(ev.face || {}) };
      setChannel(key, bone, axis, v);
      next.keys.push(key);
      next.keys.sort((a, b) => a.t - b.t);
    });
  };
  const remove = (ids) => {
    const drop = new Set(ids);
    if (track.keys.length - drop.size < 2) return;
    update((next) => { next.keys = next.keys.filter((_, i) => !drop.has(i)); });
    setSel(-1);
    setMulti([]);
  };
  const channelCount = (c) => track.keys.reduce((n, k, i) => n + (Math.abs(keyValue(track, i, c.bone, c.axis)) > 1e-6 ? 1 : 0), 0);

  return (
    <section className="wt" aria-label="动作轨道">
      <header className="wt-hd">
        <span className="wt-title"><Activity size={12} strokeWidth={1.8} /> 动作轨道</span>
        <span className="wt-name">{track.name || '未命名动作'}</span>
        <span className="mono wt-meta">{track.keys.length} 帧 · {duration.toFixed(2)}s · {track.loop === false ? '单次' : '循环'}</span>
        <span className="grow" />
        <button className={`wt-icon ${playing ? 'on' : ''}`} type="button" title={playing ? '暂停（Space）' : '播放（Space）'} onClick={onToggle}>
          {playing ? <Pause size={12} /> : <Play size={12} />}
        </button>
        <span className="mono wt-clock">{at.toFixed(2)} / {duration.toFixed(2)}s</span>
        <button className="wt-icon" type="button" title="关闭动作轨道" onClick={onClose}><X size={12} /></button>
      </header>

      <div className="wt-body">
        <aside className="wt-side">
          <div className="wt-side-hd"><Spline size={10} /> 通道<span>{channels.length}</span></div>
          <div className="wt-channels">
            {channels.length ? channels.map((c) => (
              <button
                key={c.id}
                type="button"
                className={`wt-ch ${active?.id === c.id ? 'on' : ''}`}
                title={c.id}
                onClick={() => { setChId(c.id); setSel(-1); setMulti([]); }}
              >
                <span>{c.label}</span>
                <b>{channelCount(c)}</b>
              </button>
            )) : <div className="wt-empty">这条轨道没有动过的通道</div>}
          </div>
        </aside>

        <div className="wt-main">
          <div className="wt-curve">
            <Curve
              track={track}
              ch={active}
              sel={sel}
              multi={multi}
              playhead={at}
              height={116}
              onValue={value}
              onValueMany={valueMany}
              onTangent={tangent}
              onPick={pick}
              onPickMany={pickMany}
              onInsert={insert}
              onDelete={remove}
            />
          </div>
          <div className="wt-scrub">
            <input
              type="range"
              min={0}
              max={duration}
              step={0.01}
              value={at}
              onChange={(e) => onSeek?.(Number(e.target.value))}
              aria-label="动作播放头"
            />
            <span className="mono">{((at / duration) * 100).toFixed(0)}%</span>
          </div>
        </div>
      </div>
    </section>
  );
}
