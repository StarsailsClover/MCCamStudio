# 成片抽帧和静帧比对：缩到同尺寸算 RMSE，顺手拼一张对照图
#   传入 JSON：[{"f":0,"v":"out/.vid-0.png","still":"out/.still-0.png"}, ...]
#    GitHub@StarsailsClover
import json, math, sys
from PIL import Image, ImageDraw, ImageFont

items = json.loads(sys.argv[1])
font = ImageFont.truetype('/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc', 13)
CW, CH = 320, 240
GAP, PAD, TOP, BOT = 8, 16, 30, 24

out = []
for it in items:
    a = Image.open(it['still']).convert('RGB')
    b = Image.open(it['v']).convert('RGB').resize(a.size, Image.LANCZOS)
    pa, pb = a.load(), b.load()
    w, h = a.size
    s = n = 0
    for y in range(0, h, 3):
        for x in range(0, w, 3):
            ra, ga, ba = pa[x, y]
            rb, gb, bb = pb[x, y]
            s += (ra - rb) ** 2 + (ga - gb) ** 2 + (ba - bb) ** 2
            n += 3
    out.append({**it, 'rmse': math.sqrt(s / n), 'still_img': a.resize((CW, CH), Image.LANCZOS),
                'vid_img': b.resize((CW, CH), Image.LANCZOS)})

W = PAD * 2 + CW * len(out) + GAP * (len(out) - 1)
H = TOP + (CH + BOT) * 2 + PAD
sheet = Image.new('RGB', (W, H), (24, 24, 24))
d = ImageDraw.Draw(sheet)
d.text((PAD, 8), '成片抽帧（上）与时间轴静帧（下）逐帧比对', font=font, fill=(224, 224, 224))
for i, it in enumerate(out):
    x = PAD + i * (CW + GAP)
    sheet.paste(it['vid_img'], (x, TOP))
    d.text((x, TOP + CH + 4), f"视频第 {it['f']} 帧", font=font, fill=(150, 160, 172))
    y2 = TOP + CH + BOT
    sheet.paste(it['still_img'], (x, y2))
    d.text((x, y2 + CH + 4), f"时间轴第 {it['f']} 帧 · RMSE {it['rmse']:.1f}", font=font, fill=(224, 178, 95))
sheet.save('out/export-sheet.png')
print('RMSE ' + '  '.join(f"{it['f']}:{it['rmse']:.1f}" for it in out) + '  -> out/export-sheet.png')
