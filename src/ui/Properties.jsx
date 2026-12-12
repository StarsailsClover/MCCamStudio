/* 属性编辑器：左侧竖排图标页签 + 可折叠面板（Blender 的属性列）
 * 每个页签都连着真实状态，不是摆设
 */
import React, { useEffect, useRef, useState } from 'react';
import { AreaHeader } from './AreaTree.jsx';
import { Panel, NumberField, Slider, Toggle, Popover, MenuItem, IconButton } from './widgets.jsx';
import { Aperture, FileVideo, Layers, Sun, Box, Camera, Download, Upload, RefreshCw, Info, Cpu, Film, Lock, Play, ChevronRight, Bone, Eye } from './icons.jsx';
import { ACTION_OPTIONS, actionDuration } from '../lib/preview.js';
import { EDIT_BONES, EDIT_AXES, BEND_BONES, FACE_CHANNELS } from '../lib/editor.js';
import { channelAt } from '../state/anim.js';
import { channelsOf } from '../lib/curve.js';
import Curve from './Curve.jsx';
import { shotSeconds } from '../state/shot.js';

const TABS = [
  { k: 'render', label: '渲染', icon: Aperture },
  { k: 'output', label: '输出', icon: FileVideo },
  { k: 'scene', label: '场景', icon: Layers },
  { k: 'world', label: '世界', icon: Sun },
  { k: 'object', label: '物体', icon: Box },
  { k: 'camera', label: '相机', icon: Camera },
];

export default function Properties({ node, ctx }) {
  const { ui, patchUi, engine } = ctx;
  const fileRef = useRef(null);
  const tab = ui.propsTab;
  const T = TABS.find((t) => t.k === tab) || TABS[0];

  return (
    <>
      <AreaHeader node={node} ctx={ctx}>
        <span className="ttl">属性</span>
        <span className="divider" />
        <span style={{ color: 'var(--tx-3)', fontSize: 11 }}>{T.label}</span>
      </AreaHeader>
      <div className="area-body">
        <div className="props">
          <div className="tabs">
            {TABS.map((t) => (
              <button
                key={t.k}
                className={`tab ${tab === t.k ? 'on' : ''}`}
                title={t.label}
                onClick={() => patchUi({ propsTab: t.k })}
              >
                <t.icon size={15} strokeWidth={1.7} />
              </button>
            ))}
          </div>
          <div className="body">
            <div className="crumb">
              <T.icon size={12} />
              <span>场景</span>
              <span style={{ color: 'var(--tx-3)' }}>/</span>
              <b>{T.label}</b>
            </div>

            {tab === 'render' ? <RenderTab ctx={ctx} /> : null}
            {tab === 'output' ? <OutputTab ctx={ctx} /> : null}
            {tab === 'scene' ? <SceneTab ctx={ctx} /> : null}
            {tab === 'world' ? <WorldTab ctx={ctx} /> : null}
            {tab === 'object' ? <ObjectTab ctx={ctx} fileRef={fileRef} /> : null}
            {tab === 'camera' ? <CameraTab ctx={ctx} /> : null}
          </div>
        </div>
      </div>
    </>
  );
}

function RenderTab({ ctx }) {
  const { engine, ui, patchUi } = ctx;
  const be = engine.backendInfo;
  const cv = engine.canvasRef.current;
  const vp = { w: cv?.width || '—', h: cv?.height || '—' };
  return (
    <>
      <Panel title="渲染引擎" icon={Cpu}>
        <div className="row">
          <label>引擎</label>
          <select className="sel" value={engine.prefer} onChange={(e) => engine.setPrefer(e.target.value)}>
            <option value="auto">自动（WebGPU 优先）</option>
            <option value="webgpu">WebGPU</option>
            <option value="webgl2">WebGL2</option>
          </select>
        </div>
        <div className="kv">
          <span>后端</span><b>{be?.label || '—'}</b>
          <span>渲染器</span><b className="ell" title={be?.renderer || ''}>{be?.renderer || '—'}</b>
          <span>实时</span><b>{engine.fps ? engine.fps.toFixed(0) + ' fps' : '—'}</b>
          <span>视口</span><b>{vp.w} × {vp.h}</b>
          <span>导出</span><b>1280 × 960</b>
        </div>
        <div className="row tight">
          <button className="btn wide" onClick={() => engine.load()} disabled={engine.busy}>
            <RefreshCw size={12} /> 重建场景
          </button>
        </div>
        {engine.busy && engine.progress > 0 ? (
          <div className="progress"><i style={{ width: `${engine.progress * 100}%` }} /></div>
        ) : null}
        <div className="hint">{engine.status}</div>
      </Panel>

      <Panel title="色彩管理" icon={Film} defaultOpen={false}>
        <div className="row"><label>视图变换</label><span className="mono">Standard</span></div>
        <div className="row"><label>曝光</label><span className="mono">0.00</span></div>
        <div className="row"><label>伽马</label><span className="mono">1.00</span></div>
        <div className="hint">天空与雾由场景着色器直接输出，不做后期。</div>
      </Panel>

      <Panel title="性能" icon={Info} defaultOpen={false}>
        <div className="kv">
          <span>区块</span><b>{engine.stats?.chunks ?? '—'}</b>
          <span>三角形面</span><b>{engine.stats?.quads?.toLocaleString() ?? '—'}</b>
          <span>载入</span><b>{engine.stats ? engine.stats.loadMs.toFixed(0) + ' ms' : '—'}</b>
          <span>网格化</span><b>{engine.stats ? engine.stats.meshMs.toFixed(0) + ' ms' : '—'}</b>
          <span>显存</span><b>{engine.stats ? engine.stats.mb.toFixed(1) + ' MB' : '—'}</b>
        </div>
      </Panel>
    </>
  );
}

function OutputTab({ ctx }) {
  const { engine, shot, setShot, exporting, progress, exportMp4 } = ctx;
  const secs = shotSeconds(shot);
  return (
    <>
      <Panel title="输出" icon={FileVideo}>
        <div className="row">
          <label>格式</label>
          <select className="sel" value="mp4" disabled>
            <option value="mp4">MP4 · H.264</option>
          </select>
        </div>
        <div className="row">
          <label>帧率</label>
          <span className="mono fill" style={{ textAlign: 'right' }}>30 fps</span>
        </div>
        <div className="row">
          <label>帧范围</label>
          <NumberField value={shot.range[0]} onChange={(v) => setShot({ ...shot, range: [Math.round(v), shot.range[1]] })} min={0} max={shot.range[1] - 1} digits={0} step={1} />
          <NumberField value={shot.range[1]} onChange={(v) => setShot({ ...shot, range: [shot.range[0], Math.round(v)] })} min={shot.range[0] + 1} max={3600} digits={0} step={1} />
        </div>
        <div className="row"><label>时长</label><span className="mono fill" style={{ textAlign: 'right' }}>{secs.toFixed(2)} s · {shot.range[1] - shot.range[0]} 帧</span></div>
        <div className="row"><label>码率</label><span className="mono fill" style={{ textAlign: 'right' }}>9 Mb/s</span></div>
      </Panel>

      <Panel title="导出" icon={Download}>
        <button className="btn wide on" onClick={exportMp4} disabled={exporting || !engine.stats}>
          <Download size={12} /> {exporting ? `编码中 ${(progress * 100).toFixed(0)}%` : '渲染动画'}
        </button>
        {exporting ? <div className="progress"><i style={{ width: `${progress * 100}%` }} /></div> : null}
        <div className="hint">页面内用 WebCodecs 编 H.264，再经 mp4-muxer 封装——不经过服务器，也不需要 ffmpeg。</div>
        {ctx.lastExport ? (
          <div className="kv">
            <span>上次</span><b>{ctx.lastExport.size} · {ctx.lastExport.sec}s</b>
          </div>
        ) : null}
      </Panel>
    </>
  );
}

function SceneTab({ ctx }) {
  const { shot, setShot, ui, patchUi } = ctx;
  return (
    <>
      <Panel title="场景" icon={Layers}>
        <div className="row"><label>名称</label><span className="mono fill" style={{ textAlign: 'right' }}>MCCS 场景</span></div>
        <div className="row">
          <label>帧范围</label>
          <NumberField value={shot.range[0]} onChange={(v) => setShot({ ...shot, range: [Math.round(v), shot.range[1]] })} digits={0} step={1} min={0} max={shot.range[1] - 1} />
          <NumberField value={shot.range[1]} onChange={(v) => setShot({ ...shot, range: [shot.range[0], Math.round(v)] })} digits={0} step={1} min={shot.range[0] + 1} max={3600} />
        </div>
        <Toggle value={ui.loop} onChange={(v) => patchUi({ loop: v })} label="循环播放" />
        <Toggle value={ui.autoKey} onChange={(v) => patchUi({ autoKey: v })} label="自动关键帧" />
      </Panel>
      <Panel title="关键帧" icon={Lock} defaultOpen={false}>
        <div className="hint">在视口里环绕 / 平移后按 I 打关键帧，或用时间线头上的 <b>◆</b> 按钮。</div>
      </Panel>
    </>
  );
}

function WorldTab({ ctx }) {
  const { engine } = ctx;
  const scene = engine.sceneRef.current;
  return (
    <>
      <Panel title="世界" icon={Sun}>
        <div className="row">
          <label>载入半径</label>
          <div className="fill"><Slider value={engine.radius} min={2} max={6} step={1} onChange={engine.setRadius} /></div>
          <span className="mono" style={{ width: 16, textAlign: 'right' }}>{engine.radius}</span>
        </div>
        <button className="btn wide" onClick={() => engine.load()} disabled={engine.busy}>
          <RefreshCw size={12} /> 载入 / 重载世界
        </button>
        {engine.busy && engine.progress > 0 ? <div className="progress"><i style={{ width: `${engine.progress * 100}%` }} /></div> : null}
      </Panel>
      <Panel title="雾" icon={Sun}>
        <div className="row">
          <label>近</label>
          <NumberField value={scene?.fog?.[0] ?? 18} onChange={(v) => { if (scene) scene.fog = [v, scene.fog[1]]; }} digits={0} step={1} min={0} max={400} />
          <label style={{ minWidth: 0 }}>远</label>
          <NumberField value={scene?.fog?.[1] ?? 52} onChange={(v) => { if (scene) scene.fog = [scene.fog[0], v]; }} digits={0} step={1} min={1} max={600} />
        </div>
        <div className="hint">雾跟着载入半径走，世界的切面才不会露出来。</div>
      </Panel>
    </>
  );
}

/* 骨骼轨道：Blender 的折叠树 + 数字字段，而不是浏览器原生 details/range。
 * 每个轴一行 20px 高；拖动数字就能改选中帧，和属性列其他控件同一手感。 */
function BoneTree({ anim, onSet, onEnd }) {
  return (
    <details className="anim-bones">
      <summary className="anim-bone-hd">
        <ChevronRight className="tw" size={11} strokeWidth={2} />
        <Bone size={12} strokeWidth={1.7} />
        <span>骨骼</span>
        <span className="meta">{EDIT_BONES.length} 组</span>
      </summary>
      <div className="anim-bone-body">
        {EDIT_BONES.map((b) => {
          const axes = [...EDIT_AXES, ...(BEND_BONES.includes(b) ? ['bend'] : [])];
          return (
            <details className="bone-group" key={b}>
              <summary>
                <ChevronRight className="tw" size={10} strokeWidth={2} />
                <span className="bone-name">{b}</span>
                <span className="meta">{axes.length} 通道</span>
              </summary>
              <div className="bone-axes">
                {axes.map((ax) => {
                  const lim = ax === 'bend' ? 2.0 : 2.8;
                  return (
                    <div className="row" key={ax}>
                      <label>{ax}</label>
                      <NumberField
                        value={animBoneSafe(anim, b, ax)}
                        onChange={(v) => onSet(b, ax, v)}
                        onEnd={onEnd}
                        min={-lim} max={lim} step={0.01} digits={2}
                        unit={ax === 'bend' ? '×' : 'rad'}
                      />
                    </div>
                  );
                })}
              </div>
            </details>
          );
        })}
      </div>
    </details>
  );
}

/* 面部通道：和骨骼同一套折叠树与数字字段。八个通道都是连续量，
 * 拖数字比拖滑杆更接近「调表情」而不是「拉一个量」。 */
/* 多选时的整组数值偏移：字段拖多少就实时加到每一帧上，
 * 一次拖动由 NumberField.onEnd 断组，撤销一步回整组。 */
function MultiAdjust({ anim, ctx }) {
  const [bias, setBias] = useState(0);
  const applied = useRef(0);
  const chs = anim.track ? channelsOf(anim.track) : [];
  const ch = chs.find((c) => anim.ch && c.bone === anim.ch.bone && c.axis === anim.ch.axis) || chs[0];
  const on = (anim.multi?.length || 0) > 1 && ch;
  useEffect(() => { setBias(0); applied.current = 0; }, [ch?.id]);
  if (!on) return null;
  return (
    <div className="row tight multi-adjust" title="把 Δ 加到选中的每一帧上（不是只改主帧）">
      <label>整组 {anim.multi.length}</label>
      <span className="mono" style={{ color: 'var(--tx-3)', flex: '1 1 auto', overflow: 'hidden', textOverflow: 'ellipsis' }}>{ch.label}</span>
      <NumberField
        value={bias}
        onChange={(v) => {
          const dv = v - applied.current;
          applied.current = v;
          setBias(v);
          if (Math.abs(dv) > 1e-9) ctx.animNudgeValues?.(ch.bone, ch.axis, anim.multi, dv);
        }}
        onEnd={() => { setBias(0); applied.current = 0; }}
        digits={2}
        step={0.02}
        unit="Δ"
        style={{ width: 66 }}
      />
    </div>
  );
}

function FaceTree({ anim, onSet, onEnd }) {
  return (
    <details className="anim-bones anim-face">
      <summary className="anim-bone-hd">
        <ChevronRight className="tw" size={11} strokeWidth={2} />
        <Eye size={12} strokeWidth={1.7} />
        <span>面部</span>
        <span className="meta">{FACE_CHANNELS.length} 通道</span>
      </summary>
      <div className="anim-bone-body">
        {FACE_CHANNELS.map((f) => (
          <div className="row" key={f.id}>
            <label>{f.name}</label>
            <NumberField
              value={channelAt(anim, anim.sel || 0, 'face', f.id)}
              onChange={(v) => onSet(f.id, v)}
              min={f.min} max={f.max} step={f.step} digits={2}
            />
          </div>
        ))}
      </div>
    </details>
  );
}

/* 只在有轨道时挂载；这里再兜一层，避免动画帧切换的瞬间读到空轨道 */
const animBoneSafe = (anim, b, ax) => {
  const k = anim?.track?.keys?.[anim.sel];
  return (k?.pose?.[b]?.[ax]) || 0;
};

function ObjectTab({ ctx, fileRef }) {
  const { engine, ui, patchUi, shot, setShot, frame, setKeyAt, anim, animCopy, animKey, animDrop, animSetBone } = ctx;
  const [blend, setBlend] = useState(0.35);
  /* 要接上去的动作：不能复用「动作预览」下拉 —— 换它会把现有轨道丢掉 */
  const [seg, setSeg] = useState('talk');
  const [trim, setTrim] = useState('full');
  return (
    <>
      <Panel title="角色" icon={Box}>
        <div className="row">
          <label>皮肤</label>
          <input
            className="sel"
            style={{ padding: '0 6px' }}
            value={engine.player}
            onChange={(e) => engine.setPlayer(e.target.value)}
            placeholder="character / Steve / 网络名"
          />
        </div>
        <div className="row tight">
          <button className="btn wide" onClick={engine.applySkin}><RefreshCw size={12} /> 取皮肤</button>
          <button className="btn" onClick={() => fileRef.current?.click()}><Upload size={12} /> PNG</button>
          <input ref={fileRef} type="file" accept="image/png" hidden onChange={(e) => engine.uploadSkin(e.target.files?.[0])} />
        </div>
        <div className="hint">皮肤按 64×64 解码；本地自带 character / Steve / debug 三张。</div>
      </Panel>
      <Panel title="动作预览" icon={Play}>
        <div className="row">
          <label>动作</label>
          <select
            className="sel fill"
            data-act="action"
            value={ui.animAction}
            onChange={(e) => ctx.animPick(e.target.value, blend)}
            title="内置动作直接在外壳里播；换动作时按下面的过渡秒数交叉淡化"
          >
            {ACTION_OPTIONS.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
        </div>
        <div className="row tight">
          <button className="btn wide" onClick={animCopy} disabled={ui.animAction === 'idle'} title="把当前内置动作复制成可编辑轨道">复制为可编辑</button>
          <button className="btn" onClick={animKey} disabled={!anim.track} title="在当前帧插一帧（已有帧就跳过去）">打关键帧</button>
          <button className="btn" onClick={animDrop} disabled={!anim.track} title="丢掉轨道，回到纯内置动作">删轨道</button>
        </div>
        <div className="row tight">
          <label>接</label>
          <select className="sel fill" data-act="segment" value={seg} onChange={(e) => setSeg(e.target.value)} title="要接到轨道末尾的动作（不影响当前预览）">
            {ACTION_OPTIONS.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
        </div>
        <div className="row tight">
          <label>取段</label>
          <select className="sel fill" data-act="trim" value={trim} onChange={(e) => setTrim(e.target.value)} title="只取这段动作的一截再接上去">
            <option value="full">整段</option>
            <option value="first">前半段</option>
            <option value="second">后半段</option>
          </select>
        </div>
        <div className="row tight">
          <label>过渡</label>
          <NumberField value={blend} onChange={setBlend} digits={2} step={0.05} min={0} max={2} unit="s" style={{ width: 74 }} />
          <button
            className="btn fill"
            onClick={() => ctx.animAppend(seg, blend, trim)}
            disabled={seg === 'idle'}
            title="把选中的动作接在轨道末尾；接缝是可编辑的一段过渡"
          >拼到末尾</button>
        </div>
        <div className="row tight">
          <button className="btn fill" onClick={() => ctx.animCopyKeys?.()} disabled={!anim.track}
            title="复制选中的帧（多选就是整组），相对时间保留">复制帧</button>
          <button className="btn fill" onClick={() => ctx.animPasteKeys?.()} disabled={!anim.track}
            title="粘到播放头；落在已有帧上会整帧覆盖">粘贴帧</button>
        </div>
        <div className="hint">
          {anim.track
            ? `${anim.track.keys.length} 帧 · 正在编辑第 ${anim.sel + 1} 帧（${anim.track.keys[anim.sel]?.t.toFixed(2)}s）`
            : ui.animAction === 'idle'
              ? '不编排：只有待机呼吸'
              : `按帧求值 · ${actionDuration(ui.animAction).toFixed(2)}s 一循环`}
        </div>
        {anim.track && (
          <Curve
            track={anim.track}
            sel={anim.sel}
            multi={anim.multi || [anim.sel]}
            ch={anim.ch}
            onCh={ctx.animPickChannel}
            onPick={ctx.animPickKey}
            onPickMany={(ids, additive) => ctx.animPickKeys(ids, additive)}
            onValueMany={(b, ax, ids, dv, gid, lo, hi) => ctx.animSetValueMany(b, ax, ids, dv, gid, lo, hi)}
            onValue={(b, ax, i, v, gid) => ctx.animSetValue(b, ax, i, v, gid)}
            onTangent={(b, ax, i, v, side, gid) => ctx.animSetTangent(b, ax, i, v, side, gid)}
            onInsert={ctx.animInsertKey}
            onDelete={ctx.animDeleteKey}
            /* 曲线的每步撤销按「按下次数」的 gid 分组，不用 endGesture 断组 */
          />
        )}
        {anim.track && <MultiAdjust anim={anim} ctx={ctx} />}
        {anim.track && <BoneTree anim={anim} onSet={animSetBone} onEnd={ctx.animEndGesture} />}
        {anim.track && <FaceTree anim={anim} onSet={ctx.animSetFace} onEnd={ctx.animEndGesture} />}
      </Panel>
      <Panel title="头部动作" icon={Box}>
        <div className="row">
          <label>幅度</label>
          <div className="fill"><Slider value={engine.head} min={0} max={0.3} step={0.005} onChange={engine.setHead} /></div>
          <span className="mono" style={{ width: 30, textAlign: 'right' }}>{(engine.head * 100).toFixed(0)}%</span>
        </div>
        <div className="hint">正弦呼吸式的点头 + 转头，导出时同步。</div>
      </Panel>
      <Panel title="变换" icon={Box}>
        <div className="row"><label>位置</label></div>
        <div className="row tight">
          <NumberField value={engine.pose.pos[0]} onChange={(v) => engine.setCharPos([v, engine.pose.pos[1], engine.pose.pos[2]])} digits={2} step={0.1} />
          <NumberField value={engine.pose.pos[1]} onChange={(v) => engine.setCharPos([engine.pose.pos[0], v, engine.pose.pos[2]])} digits={2} step={0.1} />
          <NumberField value={engine.pose.pos[2]} onChange={(v) => engine.setCharPos([engine.pose.pos[0], engine.pose.pos[1], v])} digits={2} step={0.1} />
        </div>
        <div className="row">
          <label>朝向</label>
          <NumberField value={ctx.live.yaw} onChange={(v) => setKeyAt('yaw', v)} digits={2} step={0.01} unit="rad" />
        </div>
        <div className="hint">G 移动 · R 旋转 · Alt+G 回到出生点</div>
      </Panel>
    </>
  );
}

function CameraTab({ ctx }) {
  const { ui, patchUi, live, engine } = ctx;
  return (
    <>
      <Panel title="相机" icon={Camera}>
        <div className="row"><label>类型</label><span className="mono fill" style={{ textAlign: 'right' }}>透视</span></div>
        <div className="row">
          <label>焦距</label>
          <NumberField value={ui.lens} onChange={(v) => patchUi({ lens: v })} min={12} max={120} digits={0} step={0.5} unit="mm" />
        </div>
        <div className="row"><label>视场角</label><span className="mono fill" style={{ textAlign: 'right' }}>{(2 * Math.atan(18 / ui.lens) * 180 / Math.PI).toFixed(1)}°</span></div>
        <div className="row"><label>裁剪</label><span className="mono fill" style={{ textAlign: 'right' }}>0.08 – 600 m</span></div>
      </Panel>
      <Panel title="视图" icon={Camera}>
        <div className="row"><label>方位</label><NumberField value={live.az} onChange={(v) => ctx.setKeyAt('az', v)} digits={2} step={0.01} /></div>
        <div className="row"><label>俯仰</label><NumberField value={live.el} onChange={(v) => ctx.setKeyAt('el', v)} digits={2} step={0.005} /></div>
        <div className="row"><label>距离</label><NumberField value={live.dist} onChange={(v) => ctx.setKeyAt('dist', v)} digits={1} step={0.05} /></div>
        <div className="row tight">
          <button className="btn wide" onClick={() => ctx.runOp('view.cam')}><Camera size={12} /> 相机视图</button>
          <button className="btn" onClick={() => ctx.runOp('view.frame')}>复位</button>
        </div>
      </Panel>
      <Panel title="构图辅助" icon={Camera} defaultOpen={false}>
        <Toggle value={ui.overlay.third} onChange={(v) => patchUi({ overlay: { ...ui.overlay, third: v } })} label="三分线" />
        <Toggle value={ui.overlay.safe} onChange={(v) => patchUi({ overlay: { ...ui.overlay, safe: v } })} label="安全框" />
        <Toggle value={ui.overlay.center} onChange={(v) => patchUi({ overlay: { ...ui.overlay, center: v } })} label="中心点" />
      </Panel>
    </>
  );
}
