/* 后端注册与能力探测：WebGPU 优先，WebGL2 兜底
 * 两个后端实现同一套接口，scene.js 只认接口
 */
//    GitHub@StarsailsClover
import { Gl2Backend } from './gl2.js';
import { WebGpuBackend } from './webgpu.js';

const ORDER = ['webgpu', 'webgl2'];

export function wantedBackend() {
  const q = new URLSearchParams(location.search).get('gpu');
  const saved = q || localStorage.getItem('mccam.backend') || 'auto';
  return ['auto', 'webgpu', 'webgl2'].includes(saved) ? saved : 'auto';
}

export function rememberBackend(name) {
  localStorage.setItem('mccam.backend', name);
  const u = new URL(location.href);
  if (name === 'auto') u.searchParams.delete('gpu'); else u.searchParams.set('gpu', name);
  location.href = u.toString();
}

/* 创建后端：一张 canvas 只能绑定一种上下文，WebGPU 初始化失败就没法在同一张图上退 WebGL2，
 * 所以失败时把错误抛给调用方，由它换一张新 canvas 重试（App 里靠 key 重挂） */
export async function createBackend(canvas, prefer = 'auto') {
  const list = prefer === 'auto' ? ORDER : [prefer, ...ORDER.filter((n) => n !== prefer)];
  const tried = [];
  for (const name of list) {
    try {
      if (name === 'webgpu') {
        if (!navigator.gpu) throw new Error('navigator.gpu 不存在（浏览器未启用 WebGPU）');
        const b = new WebGpuBackend(canvas);
        await b.init();
        tried.push({ name, ok: true });
        return { backend: b, tried };
      }
      const b = new Gl2Backend(canvas);
      tried.push({ name, ok: true });
      return { backend: b, tried };
    } catch (e) {
      tried.push({ name, ok: false, error: e.message });
      console.warn(`[backend] ${name} 不可用：`, e.message);
      if (list.length === 1 || name === list[list.length - 1]) throw new Error(e.message + '（已无后备后端）');
      throw Object.assign(new Error(e.message), { poisoned: true, tried });
    }
  }
  throw new Error('没有可用渲染后端：' + tried.map((t) => `${t.name} ${t.ok ? 'ok' : t.error}`).join(' / '));
}

/* 只探测不创建：给面板显示「这台机器有什么」 */
export async function probe() {
  const out = { webgpu: { available: false }, webgl2: { available: false } };
  if (navigator.gpu) {
    try {
      const a = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
      if (a) {
        out.webgpu = {
          available: true,
          renderer: [a.info?.vendor, a.info?.architecture, a.info?.device].filter(Boolean).join(' · ') || 'adapter',
          features: [...a.features].length,
          maxBuffer: a.limits.maxBufferSize,
          maxTexture: a.limits.maxTextureDimension2D,
        };
      } else out.webgpu = { available: false, error: '无 adapter（可能被系统/驱动禁用）' };
    } catch (e) { out.webgpu = { available: false, error: e.message }; }
  } else out.webgpu = { available: false, error: 'navigator.gpu 不存在' };

  const c = document.createElement('canvas');
  const gl = c.getContext('webgl2');
  if (gl) {
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    out.webgl2 = {
      available: true,
      renderer: dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER),
      maxTexture: gl.getParameter(gl.MAX_TEXTURE_SIZE),
      maxSamples: gl.getParameter(gl.MAX_SAMPLES),
      extensions: (gl.getSupportedExtensions() || []).length,
    };
    gl.getExtension('WEBGL_lose_context')?.loseContext();
  } else out.webgl2 = { available: false, error: 'WebGL2 不可用' };
  return out;
}
