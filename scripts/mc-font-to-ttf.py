# /* //    GitHub@StarsailsClover */
# 26.4 位图字体 → TTF：ascii / accented / nonlatin_european 三个 provider 合并。
# 关键：字符按「格位」取图；字宽按墨迹最右列 +1（空格 4），和原版 getGlyphWidth 一致，
# 否则等宽 8 会让字距明显偏大。
import json, sys
from PIL import Image
from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen

SRC = sys.argv[1] if len(sys.argv) > 1 else 'out/font'
OUT = sys.argv[2] if len(sys.argv) > 2 else 'public/font/mc-ascii.ttf'
S = 16
provs = json.load(open(f'{SRC}/default.json'))['providers']
figs, order, flat_all, meta = [], [], [], {}

for pid, p in enumerate(provs):
    name = p['file'].split('/')[-1]
    img = Image.open(f'{SRC}/{name}').convert('RGBA')
    rows = p['chars']
    cols = len(rows[0])
    cw, chh = img.width // cols, img.height // len(rows)
    ascent = p.get('ascent', 7)
    for i, c in enumerate(ch for r in rows for ch in r):
        if c in ('\x00', ' ') or c in meta: continue
        gi = f'u{ord(c):04X}'
        meta[gi] = (img, (i % cols) * cw, (i // cols) * chh, cw, chh, ascent)

def ink_width(gi):
    img, x0, y0, cw, ch, _ = meta[gi]
    w = 0
    for x in range(cw):
        for y in range(ch):
            if img.getpixel((x0 + x, y0 + y))[3] > 0:
                w = x + 1
                break
    return w or 1

def glyph(gi):
    pen = TTGlyphPen(None)
    img, x0, y0, cw, ch, ascent = meta[gi]
    for y in range(ch):
        x = 0
        while x < cw:
            if img.getpixel((x0 + x, y0 + y))[3] > 0:
                s = x
                while x < cw and img.getpixel((x0 + x, y0 + y))[3] > 0:
                    x += 1
                top = (ascent - y) * S
                bot = top - S
                pen.moveTo((s * S, top)); pen.lineTo((s * S, bot))
                pen.lineTo((x * S, bot)); pen.lineTo((x * S, top)); pen.closePath()
            else:
                x += 1
    return pen.glyph()

UPM = 16 * S           # 16 行高：最高 ascent 10 + 下沉 6
asc, desc = 10 * S, 6 * S
fb = FontBuilder(UPM, isTTF=True)
names = ['.notdef', 'space'] + list(meta)
fb.setupGlyphOrder(names)
cmap = {int(g[1:], 16): g for g in meta}
cmap[0x20] = 'space'
fb.setupCharacterMap(cmap)
pen = TTGlyphPen(None)
glyphs = {'.notdef': pen.glyph(), 'space': pen.glyph()}
metrics = {'.notdef': (4 * S, 0), 'space': (4 * S, 0)}
for g in meta:
    glyphs[g] = glyph(g)
    metrics[g] = ((ink_width(g) + 1) * S, 0)
fb.setupGlyf(glyphs)
fb.setupHorizontalMetrics(metrics)
fb.setupHorizontalHeader(ascent=asc, descent=-desc)
fb.setupNameTable({'familyName': 'Minecraft 26.4 Bitmap', 'styleName': 'Regular'})
fb.setupOS2(sTypoAscender=asc, sTypoDescender=-desc, usWinAscent=asc, usWinDescent=desc)
fb.setupPost()
fb.save(OUT)
print('glyphs', len(meta), 'upm', UPM, '->', OUT)
