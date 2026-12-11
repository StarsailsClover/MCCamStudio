# /* //    GitHub@StarsailsClover */
# GNU Unifont(.hex) → TTF，只收 CJK / 假名 / 谚文 / 全角这些位图字体没覆盖的段。
# 16×16 像素一格，矩形轮廓直接写 glyf，保持像素边。
import gzip, sys
from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.ttLib.woff2 import compress as woff2_compress

SRC = sys.argv[1] if len(sys.argv) > 1 else 'out/font/unifont.hex.gz'
OUT = sys.argv[2] if len(sys.argv) > 2 else 'public/font/mc-unifont.ttf'
S = 16
RANGES = [
    (0x2E80, 0x2FFF), (0x3000, 0x30FF), (0x3100, 0x33FF),
    (0x3400, 0x4DBF), (0x4E00, 0x9FFF), (0xA000, 0xA4CF),
    (0xAC00, 0xD7AF), (0xF900, 0xFAFF), (0xFE30, 0xFE4F), (0xFF00, 0xFFEF),
]
def wanted(cp):
    return any(a <= cp <= b for a, b in RANGES)

glyphs, widths = {}, {}
with gzip.open(SRC, 'rt', encoding='ascii', errors='ignore') as f:
    for line in f:
        line = line.strip()
        if not line or ':' not in line: continue
        cp_s, hexs = line.split(':', 1)
        try: cp = int(cp_s, 16)
        except ValueError: continue
        if not wanted(cp): continue
        wide = len(hexs) >= 64
        cw = 16 if wide else 8
        rows = 16
        pen = TTGlyphPen(None)
        for y in range(rows):
            row = hexs[y * (4 if wide else 2):(y + 1) * (4 if wide else 2)]
            bits = bin(int(row, 16))[2:].zfill(cw) if row else '0' * cw
            x = 0
            while x < cw:
                if bits[x] == '1':
                    s = x
                    while x < cw and bits[x] == '1': x += 1
                    top = (14 - y) * S
                    bot = top - S
                    pen.moveTo((s * S, top)); pen.lineTo((s * S, bot))
                    pen.lineTo((x * S, bot)); pen.lineTo((x * S, top)); pen.closePath()
                else:
                    x += 1
        name = f'u{cp:04X}'
        glyphs[name] = pen.glyph()
        widths[name] = (cw + (0 if wide else 0)) * S
        widths[name] = max(cw, 1) * S

if not glyphs:
    sys.exit('没有匹配的码位')

asc, desc = 14 * S, 2 * S
UPM = 16 * S
fb = FontBuilder(UPM, isTTF=True)
names = ['.notdef'] + list(glyphs)
fb.setupGlyphOrder(names)
fb.setupCharacterMap({int(n[1:], 16): n for n in glyphs})
pen = TTGlyphPen(None)
allg = {'.notdef': pen.glyph(), **glyphs}
mets = {'.notdef': (16 * S, 0)}
for n in glyphs: mets[n] = (widths[n], 0)
fb.setupGlyf(allg)
fb.setupHorizontalMetrics(mets)
fb.setupHorizontalHeader(ascent=asc, descent=-desc)
fb.setupNameTable({'familyName': 'Minecraft 26.4 Unifont', 'styleName': 'Regular'})
fb.setupOS2(sTypoAscender=asc, sTypoDescender=-desc, usWinAscent=UPM, usWinDescent=desc)
fb.setupPost()
fb.save(OUT)
print('glyphs', len(glyphs), '->', OUT)
try:
    woff2_compress(OUT, OUT.replace('.ttf', '.woff2'))
    print('woff2 ok')
except Exception as e:
    print('woff2 skip', e)
