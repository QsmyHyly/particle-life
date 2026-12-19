#!/usr/bin/env python3
"""生成 192x192 的应用图标：深色底 + 20 颗彩色粒子盘旋。"""
import colorsys, math, pathlib
from PIL import Image, ImageDraw

S = 192
img = Image.new('RGB', (S, S), '#0d1117')
d = ImageDraw.Draw(img)
cx = cy = S / 2

# 淡一点的中心光斑
glow = Image.new('RGB', (S, S), '#0d1117')
gd = ImageDraw.Draw(glow)
for r in range(86, 0, -2):
    t = r / 86
    col = tuple(int(v) for v in (18 + 14 * (1 - t), 24 + 20 * (1 - t), 38 + 34 * (1 - t)))
    gd.ellipse((cx - r, cy - r, cx + r, cy + r), fill=col)
img = glow
d = ImageDraw.Draw(img)

for i in range(20):
    ang = i * 2.399963 + 0.4          # 黄金角螺旋
    rad = 12 + i * 3.3
    x = cx + math.cos(ang) * rad
    y = cy + math.sin(ang) * rad * 0.92
    r, g, b = colorsys.hls_to_rgb((210 + i * 18) % 360 / 360, 0.62, 0.68)
    rr = 7.5 - i * 0.22
    d.ellipse((x - rr, y - rr, x + rr, y + rr), fill=(int(r * 255), int(g * 255), int(b * 255)))

out = pathlib.Path(__file__).resolve().parent.parent / 'android/res/mipmap-xxxhdpi/ic_launcher.png'
out.parent.mkdir(parents=True, exist_ok=True)
img.save(out)
print('icon:', out, img.size)
