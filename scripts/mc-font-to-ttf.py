# /* //    GitHub@StarsailsClover */
# 从 26.4 的位图字体 ascii.png + default.json 生成 TTF。
# 做法：每个不透明像素按行合并成矩形，矩形即轮廓；UPM 放大 16 倍，保持像素边界锐利。
import json, sys
from PIL import Image
from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen

SRC = sys.argv[1] if len(sys.argv) > 1 else 'out/font'
OUT = sys.argv[2] if len(sys.argv) > 2 else 'public/font/mc-ascii.ttf'
S = 16                      # 每个字体单位 = 16 个像素单位（UPM 128）
img = Image.open(f'{SRC}/ascii.png').convert('RGBA')
prov = [p for p in json.load(open(f'{SRC}/default.json'))['providers'] if p['file'].endswith('ascii.png')][0]
rows = prov['chars']
ascent = prov.get('ascent', 7)          # 基线在格子里第 7 行
cell = img.height // 16                 # 8
upm = cell * S

flat = [c for r in rows for c in r]

def glyph_for(idx):
    pen = TTGlyphPen(None)
    ch = flat[idx] if idx < len(flat) else ' '
    if ch not in (' ', '\x00'):
        col = (idx % 16) * cell
        row = (idx // 16) * cell
        for y in range(cell):
            x = 0
            while x < cell:
                if img.getpixel((col + x, row + y))[3] > 0:
                    x0 = x
                    while x < cell and img.getpixel((col + x, row + y))[3] > 0:
                        x += 1
                    y0 = (ascent - y) * S
                    y1 = y0 - S
                    pen.moveTo((x0 * S, y0)); pen.lineTo((x0 * S, y1))
                    pen.lineTo((x * S, y1)); pen.lineTo((x * S, y0)); pen.closePath()
                else:
                    x += 1
    return pen.glyph()

chars = []
seen = set()
for i, ch in enumerate(flat):
    if ch in ('\x00', ' ') or ch in seen: continue
    seen.add(ch); chars.append((ch, i))

fb = FontBuilder(upm, isTTF=True)
fb.setupGlyphOrder(['.notdef'] + [f'u{ord(c):04X}' for c, _ in chars])
fb.setupCharacterMap({ord(c): f'u{ord(c):04X}' for c, _ in chars})
glyphs = {'.notdef': glyph_for(0)}
for c, i in chars:
    glyphs[f'u{ord(c):04X}'] = glyph_for(i)
fb.setupGlyf(glyphs)
metrics = {'.notdef': (cell * S, 0)}
for c, _ in chars:
    metrics[f'u{ord(c):04X}'] = (cell * S, 0)      # 等宽
fb.setupHorizontalMetrics(metrics)
fb.setupHorizontalHeader(ascent=ascent * S, descent=-(cell - ascent) * S)
fb.setupNameTable({'familyName': 'Minecraft 26.4 ASCII', 'styleName': 'Regular'})
fb.setupOS2(sTypoAscender=ascent * S, sTypoDescender=-(cell - ascent) * S, usWinAscent=cell * S, usWinDescent=0)
fb.setupPost()
fb.save(OUT)
print('glyphs', len(chars), 'upm', upm, '->', OUT)
