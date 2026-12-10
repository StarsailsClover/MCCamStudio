# 用「同帧两次渲染、只改 yaw」的差分掩膜测角色质心，检查运镜有没有把人甩出中心
#    GitHub@StarsailsClover
import json, sys
from PIL import Image, ImageChops

frames = json.loads(sys.argv[1])
worst = 0
for f in frames:
    a = Image.open(f'out/.frame-{f}.png').convert('RGB')
    b = Image.open(f'out/.cen-{f}.png').convert('RGB')
    d = ImageChops.difference(a, b).convert('L')
    w, h = d.size
    px = d.load()
    xs = []
    for y in range(0, h, 2):
        for x in range(0, w, 2):
            if px[x, y] > 26:
                xs.append(x)
    if not xs:
        print(f'帧{f:>3}  差分为空（角色可能不在画面里）')
        worst = 999
        continue
    c = sum(xs) / len(xs)
    dev = c - w / 2
    worst = max(worst, abs(dev))
    print(f'帧{f:>3}  角色横向 {min(xs)}–{max(xs)}  质心 {c:.1f}  偏离中心 {dev:+.1f}px')
print(f'最大偏离 {worst:.1f}px' + ('  ✗ 超过 8px' if worst > 8 else '  ✓'))
sys.exit(1 if worst > 8 else 0)
