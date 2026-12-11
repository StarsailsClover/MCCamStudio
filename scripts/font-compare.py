# /* //    GitHub@StarsailsClover */
# 原版位图度量 vs TTF：同一句话、同一像素高度，直接并排看字距
import json
from PIL import Image, ImageDraw, ImageFont
prov = [p for p in json.load(open('out/font/default.json'))['providers'] if p['file'].endswith('ascii.png')][0]
img = Image.open('out/font/ascii.png').convert('RGBA')
rows = prov['chars']; flat = [c for r in rows for c in r]
cw, ch = 8, 8

def cell(c):
    i = flat.index(c); return (i % 16) * cw, (i // 16) * ch

def ink(c):
    x0, y0 = cell(c); w = 0
    for x in range(cw):
        for y in range(ch):
            if img.getpixel((x0 + x, y0 + y))[3] > 0: w = x + 1; break
    return w or 1

K = 6
def bitmap_width(text):
    return sum(4 * K if c == ' ' else (ink(c) + 1) * K for c in text)

def draw_bitmap(im, text, x, baseline):
    pen = x
    for c in text:
        if c == ' ':
            pen += 4 * K; continue
        x0, y0 = cell(c)
        g = img.crop((x0, y0, x0 + cw, y0 + ch)).resize((cw * K, ch * K), Image.NEAREST)
        im.paste(g, (int(pen), int(baseline - 7 * K)), g)
        pen += (ink(c) + 1) * K

text = 'MCCamStudio 26.4  Item Studio'
im = Image.new('RGB', (820, 260), (20, 22, 26))
draw_bitmap(im, text, 20, 70)
d = ImageDraw.Draw(im)
f = ImageFont.truetype('public/font/mc-ascii.ttf', 96)
d.text((20, 120), text, font=f, fill=(235, 235, 235))
d.text((20, 20), 'BITMAP (vanilla metrics)', font=ImageFont.load_default(), fill=(230, 180, 110))
d.text((20, 110), 'TTF (ink+1 advance)', font=ImageFont.load_default(), fill=(130, 210, 150))
# 中文/重音覆盖抽样
f2 = ImageFont.truetype('public/font/mc-ascii.ttf', 40)
d.text((20, 226), 'ÀÉÎÕÜ  ΑΒΓ ΔΕΖ  Привет  øñç', font=f2, fill=(190, 200, 225))
im.save('out/font-compare.png')

# 宽度数字：同样 48px 高度下两条路各自的总宽
tf = ImageFont.truetype('public/font/mc-ascii.ttf', 48)
tb = tf.getbbox(text)
print('bitmap width @48px:', round(bitmap_width(text) * 48 / (8 * K), 1))
print('ttf width @48px:', tb[2] - tb[0])
