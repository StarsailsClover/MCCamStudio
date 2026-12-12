/* 物品栏界面：把 HUDStudio 的 176×166 玩家背包屏接到玩法物品栏上。
 *
 * 背景与空槽图标都来自 `loadHudAssets`（public/hud/assets.json，烘自 client.jar），
 * 槽位坐标来自 `inventoryLayout`（原版 InventoryMenu 的常量）。这一层只负责：
 *   - 把 Inventory 的 36 格映射到 main / hotbar 槽位
 *   - 鼠标左键拿/放整组、右键拿一半/放一个、Shift 点击在快捷栏与主栏之间快移
 *   - 手里那组物品跟着光标画
 * 合成/盔甲/副手槽先留空（那三块要合成表、装备属性、副手逻辑，属于后续里程碑）。
 */
//    GitHub@StarsailsClover
import { useEffect, useRef, useState } from 'react';
import { loadHudAssets, H2_ASSETS } from '../hud/assets.js';
import { drawInventory } from '../hud/draw.js';
import { inventoryLayout } from '../hud/layout.js';
import { itemIcon, loadItemManifest } from './icons.js';
import { skinDoll } from './skinDoll.js';
import { slotMove } from './slotops.js';

const GUI_W = 320;
const GUI_H = 240;

function slotIndexOf(id) {
  if (!id) return -1;
  if (id.startsWith('hotbar.')) return Number(id.split('.')[1]);
  if (id.startsWith('main.')) {
    const [, r, c] = id.split('.');
    return 9 + Number(r) * 9 + Number(c);
  }
  return -1;
}

function labelOf(man, id) {
  return man?.items?.[id]?.label || id || '';
}

export default function InventoryScreen({ inv, skinPixels, version, onChange, onClose }) {
  const canvasRef = useRef(null);
  const cursor = useRef(null);            /* 手里那组：{ id, count } */
  const hoverRef = useRef(null);
  const mouseRef = useRef({ x: 0, y: 0 });
  const [assets, setAssets] = useState(null);
  const [icons, setIcons] = useState(new Map());
  const [manifest, setManifest] = useState(null);
  const [ready, setReady] = useState(false);
  const dollRef = useRef(null);

  /* 资产：HUDStudio 的背包底图 + 空槽图标 */
  useEffect(() => {
    let alive = true;
    Promise.all([loadHudAssets(), loadItemManifest()])
      .then(async ([a, man]) => {
        await a.preload(H2_ASSETS);
        if (!alive) return;
        setAssets(a);
        setManifest(man);
      })
      .catch((e) => console.warn('inventory assets', e.message));
    return () => { alive = false; };
  }, []);

  /* 图标：把这一屏用到的 id 都取成 16×16 canvas（icons.js 内部有缓存） */
  useEffect(() => {
    if (!inv) return;
    const ids = new Set();
    for (const s of inv.slots) if (s?.id) ids.add(s.id);
    if (cursor.current?.id) ids.add(cursor.current.id);
    let alive = true;
    Promise.all([...ids].map(async (id) => [id, await itemIcon(id, 16)]))
      .then((pairs) => {
        if (!alive) return;
        setIcons((prev) => {
          const next = new Map(prev);
          for (const [id, cv] of pairs) if (cv) next.set(id, cv);
          return next;
        });
        setReady(true);
      });
    return () => { alive = false; };
  }, [inv, version]);

  const draw = () => {
    const cv = canvasRef.current;
    if (!cv || !assets) return;
    const scale = Math.max(2, Math.min(4, Math.floor(window.innerHeight / 320)));
    if (cv.width !== GUI_W * scale || cv.height !== GUI_H * scale) {
      cv.width = GUI_W * scale;
      cv.height = GUI_H * scale;
    }
    const ctx = cv.getContext('2d');
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, cv.width, cv.height);
    ctx.scale(scale, scale);

    const items = {};
    for (let i = 0; i < 9; i++) items['hotbar.' + i] = icons.get(inv.slots[i]?.id) || null;
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 9; c++) {
        const s = inv.slots[9 + r * 9 + c];
        items[`main.${r}.${c}`] = icons.get(s?.id) || null;
      }
    }
    const L = drawInventory(ctx, {
      assets, guiWidth: GUI_W, guiHeight: GUI_H, items,
      playerPreview: dollRef.current,
      labels: { title: 'Crafting' },
    });

    /* 光标本体：16×16，跟着鼠标走（GUI 坐标） */
    if (cursor.current?.id) {
      const img = icons.get(cursor.current.id);
      if (img) {
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(img, Math.round(mouseRef.current.x - 8), Math.round(mouseRef.current.y - 8), 16, 16);
      }
    } else {
      const h = hoverRef.current;
      if (h && h.item && manifest) {
        const text = labelOf(manifest, h.item.id);
        ctx.font = '8px "MC Bitmap", "MC Unifont", monospace';
        ctx.textBaseline = 'top';
        const w = ctx.measureText(text).width + 8;
        const x = Math.min(GUI_W - w, mouseRef.current.x + 10);
        const y = Math.min(GUI_H - 16, mouseRef.current.y + 10);
        ctx.fillStyle = 'rgba(16,0,16,0.94)';
        ctx.fillRect(x, y, w, 14);
        ctx.strokeStyle = 'rgba(80,0,255,0.65)';
        ctx.strokeRect(x + 0.5, y + 0.5, w - 1, 13);
        ctx.fillStyle = '#fff';
        ctx.fillText(text, x + 4, y + 3);
      }
    }
    return L;
  };

  useEffect(() => {
    dollRef.current = skinPixels ? skinDoll(skinPixels) : null;
    draw();
    /* eslint-disable-next-line */
  }, [ready, version, icons, assets, manifest, skinPixels]);

  /* 关闭时把手里的东西塞回背包，别凭空消失 */
  const close = () => {
    if (cursor.current) {
      inv.add(cursor.current.id, cursor.current.count);
      cursor.current = null;
    }
    onChange?.();
    onClose?.();
  };

  const toGui = (e) => {
    const cv = canvasRef.current;
    const r = cv.getBoundingClientRect();
    return {
      x: ((e.clientX - r.left) / r.width) * GUI_W,
      y: ((e.clientY - r.top) / r.height) * GUI_H,
    };
  };

  const onSlotClick = (index, e) => {
    if (index < 0) return;
    cursor.current = slotMove(inv, index, cursor.current, { right: e.button === 2, shift: e.shiftKey });
    onChange?.();
  };

  const onMouseDown = (e) => {
    e.preventDefault();
    const p = toGui(e);
    mouseRef.current = p;
    const L = inventoryLayout(GUI_W, GUI_H);
    const hit = L.all.find((s) => p.x >= s.x && p.x < s.x + s.w && p.y >= s.y && p.y < s.y + s.h);
    onSlotClick(hit ? slotIndexOf(hit.id) : -1, e);
    draw();
  };

  const onMouseMove = (e) => {
    const p = toGui(e);
    mouseRef.current = p;
    const L = inventoryLayout(GUI_W, GUI_H);
    const hit = L.all.find((s) => p.x >= s.x && p.x < s.x + s.w && p.y >= s.y && p.y < s.y + s.h);
    const idx = hit ? slotIndexOf(hit.id) : -1;
    const item = idx >= 0 ? inv.slots[idx] : null;
    const prev = hoverRef.current;
    const change = prev?.item !== item || prev?.hit !== hit?.id;
    hoverRef.current = { item, hit: hit?.id };
    if (change || cursor.current) draw();
  };

  return (
    <div className="inv-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}>
      <div className="inv-frame">
        <canvas
          ref={canvasRef}
          className="inv-canvas"
          onMouseDown={onMouseDown}
          onMouseMove={onMouseMove}
          onContextMenu={(e) => e.preventDefault()}
        />
        <div className="inv-tip">E / Esc 关闭 · 左键拿放 · 右键拿一半/放一个 · Shift+左键快移</div>
      </div>
    </div>
  );
}
