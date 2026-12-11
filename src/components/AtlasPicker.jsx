import { useEffect, useRef, useState } from 'react';

/* TNPmeme 的 64×64 皮肤图集选择器。
 *
 * 这不是另画一张脸：画布直接铺角色的原始 64×64 皮肤，蓝框选整条眼带，
 * 红框选一只虹膜。拖动框出来的坐标原样传给 faceRig，3D 眼层和面板预览
 * 都从同一张皮肤、同一组选区取像素。 */
const S = 8; // 每一皮肤像素 8 屏幕像素（64 → 512）

export default function AtlasPicker({ base, eyeRect, irisRect, active, onChange }) {
  const ref = useRef(null);
  const [drag, setDrag] = useState(null);

  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    const ctx = cv.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = '#f7f7f5';
    ctx.fillRect(0, 0, 512, 512);

    if (base) {
      const c = document.createElement('canvas');
      c.width = 64; c.height = 64;
      c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(base), 64, 64), 0, 0);
      ctx.drawImage(c, 0, 0, 512, 512);
    }
    ctx.strokeStyle = 'rgba(0,0,0,.06)';
    for (let i = 0; i <= 64; i += 8) {
      ctx.beginPath(); ctx.moveTo(i * S, 0); ctx.lineTo(i * S, 512); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, i * S); ctx.lineTo(512, i * S); ctx.stroke();
    }
    const box = (r, color, fill) => {
      if (!r) return;
      ctx.fillStyle = fill;
      ctx.fillRect(r.x * S, r.y * S, r.w * S, r.h * S);
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.strokeRect(r.x * S + 0.5, r.y * S + 0.5, r.w * S - 1, r.h * S - 1);
    };
    box(eyeRect, '#2f6fd0', 'rgba(47,111,208,.10)');
    box(irisRect, '#e63946', 'rgba(230,57,70,.16)');
    box(drag, active === 'iris' ? '#e63946' : '#2f6fd0', 'rgba(0,0,0,.06)');
  }, [base, eyeRect, irisRect, drag, active]);

  const toPix = (ev) => {
    const r = ref.current.getBoundingClientRect();
    const x = ((ev.clientX - r.left) / r.width) * 64;
    const y = ((ev.clientY - r.top) / r.height) * 64;
    return [Math.max(0, Math.min(63.99, x)), Math.max(0, Math.min(63.99, y))];
  };

  const down = (ev) => {
    ref.current.setPointerCapture(ev.pointerId);
    const [x, y] = toPix(ev);
    setDrag({ x: Math.floor(x), y: Math.floor(y), w: 1, h: 1, x0: Math.floor(x), y0: Math.floor(y) });
  };
  const move = (ev) => {
    if (!drag) return;
    const [x, y] = toPix(ev);
    const x0 = Math.min(drag.x0, Math.floor(x)), y0 = Math.min(drag.y0, Math.floor(y));
    const x1 = Math.max(drag.x0, Math.floor(x)), y1 = Math.max(drag.y0, Math.floor(y));
    setDrag({ x: x0, y: y0, w: Math.max(1, x1 - x0 + 1), h: Math.max(1, y1 - y0 + 1), x0: drag.x0, y0: drag.y0 });
  };
  const up = () => {
    if (drag) {
      const { x0, y0, ...r } = drag;
      onChange(active, r);
    }
    setDrag(null);
  };

  return (
    <canvas
      ref={ref}
      width={512}
      height={512}
      className="atlas-picker"
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
    />
  );
}
