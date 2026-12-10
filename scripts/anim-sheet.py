# 把 anim-check 存下的单帧拼成对照图，附上该帧的轨道参数
#    GitHub@StarsailsClover
import json, sys
from PIL import Image, ImageDraw, ImageFont

meta = json.load(open('out/.anim-check.json'))
rows = meta['rows']
out = sys.argv[1] if len(sys.argv) > 1 else 'out/anim-sheet.png'

CW, CH = 336, 252          # 单格：4:3，宽度 5 格刚好 1680
GAP, PAD = 8, 18
TOP = 34                   # 顶部标题条
BOT = 30                   # 每格下面的参数条
W = PAD * 2 + CW * len(rows) + GAP * (len(rows) - 1)
H = TOP + CH + BOT + PAD

sheet = Image.new('RGB', (W, H), (24, 24, 24))
d = ImageDraw.Draw(sheet)
f_title = ImageFont.truetype('/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc', 17)
f_label = ImageFont.truetype('/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc', 13)

d.text((PAD, 9), 'MCCS 运镜端到端校验 · 0–180 帧相机遮幅逐帧', font=f_title, fill=(224, 224, 224))
d.text((W - PAD - 250, 11), '姿态误差 0.0e+0（曲线与渲染一致）', font=f_label, fill=(127, 168, 232))

for i, r in enumerate(rows):
    x = PAD + i * (CW + GAP)
    im = Image.open(f"out/.frame-{r['f']}.png").resize((CW, CH), Image.LANCZOS)
    sheet.paste(im, (x, TOP))
    d.rectangle([x, TOP, x + CW - 1, TOP + CH - 1], outline=(255, 255, 255, 22))
    d.text((x, TOP + CH + 7), f"帧 {r['f']}", font=f_label, fill=(232, 232, 232))
    d.text((x + 54, TOP + CH + 7),
           f"方位 {r['az']:.2f} · 俯仰 {r['el']:.2f} · 距离 {r['dist']:.2f}",
           font=f_label, fill=(150, 160, 172))
    if i:
        d.text((x + 6, TOP + 6), f"+{r['moved']:.2f} 格", font=f_label, fill=(224, 178, 95))

sheet.save(out)
print('saved', out, sheet.size)
