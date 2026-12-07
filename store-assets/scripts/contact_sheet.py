"""One image of every store asset, a row per set: store-assets/contact-sheet.png

    python3 store-assets/scripts/contact_sheet.py
"""
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ASSETS = Path(__file__).resolve().parents[1]
FONTS = ASSETS.parent / 'assets' / 'fonts'
ROWS = [
    ('App Store · iPhone 6.1"/6.3"', 'apple/iphone-6.3'),
    ('App Store · iPhone 6.9"', 'apple/iphone-6.9'),
    ('App Store · iPad 13"', 'apple/ipad-13'),
    ('Google Play · phone', 'google-play/phone'),
    ('Google Play · 7" tablet', 'google-play/tablet-7'),
    ('Google Play · 10" tablet', 'google-play/tablet-10'),
]
ROW_H, GAP, LABEL_H, PAD = 560, 24, 64, 48

label = ImageFont.truetype(str(FONTS / 'Archivo-Bold.ttf'), 30)
small = ImageFont.truetype(str(FONTS / 'Archivo-Regular.ttf'), 20)


def thumb(path, height):
    im = Image.open(path).convert('RGB')
    return im.resize((round(im.width * height / im.height), height), Image.LANCZOS)


rows = []
for title, folder in ROWS:
    files = sorted((ASSETS / folder).glob('*.png'))
    if not files:
        continue
    first = Image.open(files[0])
    rows.append((f'{title}  ·  {first.width}x{first.height}  ·  {len(files)} images', [thumb(f, ROW_H) for f in files]))
extras = [thumb(ASSETS / 'google-play/feature-graphic.png', 360), thumb(ASSETS / 'google-play/app-icon-512.png', 360)]
creative = [thumb(ASSETS / f'apple/creative-assets/{n}.png', 420) for n in ('header', 'search-results', 'universal')]
rows.append(('App Store · creative assets: header 3840x1646, search results 3840x2560, universal 5244x2950', creative))

width = max(sum(t.width for t in ts) + GAP * (len(ts) - 1) for _, ts in rows) + 2 * PAD
height = PAD + len(rows) * (LABEL_H + ROW_H + GAP * 2) + LABEL_H + 360 + PAD
sheet = Image.new('RGB', (width, height), (244, 246, 249))
draw = ImageDraw.Draw(sheet)
y = PAD
for title, ts in rows:
    draw.text((PAD, y), title, font=label, fill=(16, 24, 40))
    y += LABEL_H
    x = PAD
    for t in ts:
        sheet.paste(t, (x, y))
        x += t.width + GAP
    y += ROW_H + GAP * 2
draw.text((PAD, y), 'Google Play · feature graphic 1024x500  ·  app icon 512x512', font=label, fill=(16, 24, 40))
y += LABEL_H
x = PAD
for t in extras:
    sheet.paste(t, (x, y))
    x += t.width + GAP
draw.text((width - PAD, height - PAD + 10), 'Fleetbase Navigator v3 store assets', font=small, fill=(100, 116, 139), anchor='rs')
sheet.save(ASSETS / 'contact-sheet.png', optimize=True)
print(ASSETS / 'contact-sheet.png', sheet.size)
