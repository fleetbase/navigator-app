"""Frames Navigator's device screenshots into the captioned store screenshots, and draws Google
Play's feature graphic and 512 icon.

    python3 store-assets/scripts/compose.py

Sources (store-assets/source/<platform>/<screen>.webp) are the real app screenshots from showcase's
Maestro pipeline, as published on fleetbase.io (public/images/screenshots/navigator-app/{ios,android}):
iOS from the iPhone 16 Pro Max Simulator (1320 x 2868), Android from the Pixel 7 Pro Emulator
(1440 x 3120), dark appearance. Each is shown whole, at its own aspect, inside a device body whose
screen corners and camera match that device, so nothing in the capture is cropped or stretched.

Every output is RGB with no alpha (the icon is RGBA, fully opaque, as Play asks for a 32-bit PNG).
Brand: Fleetbase primary blue (src/v3/theme/palette.ts), Archivo (assets/fonts) for text.
"""
import math
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = Path(__file__).resolve().parents[2]
ASSETS = ROOT / 'store-assets'
SOURCE = ASSETS / 'source'
FONTS = ROOT / 'assets' / 'fonts'

BLUE_TOP = (46, 99, 217)  # #2E63D9, the light scheme's primary
BLUE_BOTTOM = (16, 42, 112)
EYEBROW = (183, 205, 255)

# A driver's day, in order. Captions stay under 40 characters.
SCREENS = [
    ('1-today', '01-today', 'Your next waypoint, mapped'),
    ('2-route', '02-route', "Today's route, in order"),
    ('3-order', '03-order', 'Every order, step by step'),
    ('4-proof', '04-proof-of-delivery', 'Proof of delivery on the spot'),
    ('5-offer', '05-job-offer', 'Accept or decline new jobs'),
    ('6-chat', '06-chat', 'Chat with dispatch'),
    ('7-inspection', '07-inspection', 'Pre-trip vehicle inspections'),
]

# The devices the captures came from. Fractions are of the capture's width.
DEVICES = {
    # iPhone 16 Pro Max: 62 pt display corners on a 440 pt screen; Dynamic Island 126 x 37 pt,
    # 11 pt from the top (drawn a touch larger so it covers the one baked into the Home capture).
    'ios': dict(corner=62 / 440, bezel=0.036, rim=(122, 128, 138), body=(14, 16, 20),
                island=(450 / 1320, 42 / 1320, 870 / 1320, 168 / 1320)),
    # Pixel 7 Pro: rounded display corners and a centred punch-hole camera in the status bar.
    'android': dict(corner=0.085, bezel=0.03, rim=(70, 76, 86), body=(12, 13, 16),
                    hole=(0.5, 76 / 1440, 46 / 1440)),
}

# Output sets: folder, canvas size, source platform.
SETS = [
    # App Store Connect's iPhone slot for 6.1" and 6.3" displays (the one it asks for): 1206 x 2622
    # or 1179 x 2556. The 6.9" set is kept for the larger slot.
    ('apple/iphone-6.3', (1206, 2622), 'ios'),
    ('apple/iphone-6.9', (1320, 2868), 'ios'),
    ('google-play/phone', (1080, 1920), 'android'),
]


def font(weight, size):
    return ImageFont.truetype(str(FONTS / f'Archivo-{weight}.ttf'), size)


def background(size):
    w, h = size
    col = Image.new('RGB', (1, h))
    for y in range(h):
        t = y / max(1, h - 1)
        col.putpixel((0, y), tuple(round(a + (b - a) * t) for a, b in zip(BLUE_TOP, BLUE_BOTTOM)))
    bg = col.resize((w, h))
    glow = Image.new('L', size, 0)
    ImageDraw.Draw(glow).ellipse((-w * 0.25, h * 0.3, w * 1.25, h * 1.1), fill=60)
    glow = glow.filter(ImageFilter.GaussianBlur(w * 0.14))
    return Image.composite(Image.new('RGB', size, (80, 135, 250)), bg, glow)


def rounded_mask(size, radius, ss=4):
    w, h = size
    m = Image.new('L', (w * ss, h * ss), 0)
    ImageDraw.Draw(m).rounded_rectangle((0, 0, w * ss - 1, h * ss - 1), round(radius * ss), fill=255)
    return m.resize(size, Image.LANCZOS)


def device(capture, platform, screen_w):
    """The whole capture, scaled to screen_w, in the device's body (RGBA, transparent outside)."""
    d = DEVICES[platform]
    ss = 2  # draw at twice the size, then scale down for clean edges
    sw = round(screen_w * ss)
    sh = round(sw * capture.height / capture.width)
    bezel = round(sw * d['bezel'])
    rim = max(2, round(sw * 0.006))
    r = sw * d['corner']
    w, h = sw + 2 * bezel, sh + 2 * bezel
    out = Image.new('RGBA', (w, h), (0, 0, 0, 0))
    out.paste(Image.new('RGB', (w, h), d['rim']), (0, 0), rounded_mask((w, h), r + bezel, 2))
    out.paste(Image.new('RGB', (w - 2 * rim, h - 2 * rim), d['body']), (rim, rim),
              rounded_mask((w - 2 * rim, h - 2 * rim), r + bezel - rim, 2))
    screen = capture.convert('RGB').resize((sw, sh), Image.LANCZOS)
    draw = ImageDraw.Draw(screen)
    if 'island' in d:
        x0, y0, x1, y1 = (v * sw for v in d['island'])
        draw.rounded_rectangle((x0, y0, x1, y1), (y1 - y0) / 2, fill=(0, 0, 0))
    if 'hole' in d:
        cx, cy, rad = d['hole'][0] * sw, d['hole'][1] * sw, d['hole'][2] * sw / 2
        draw.ellipse((cx - rad, cy - rad, cx + rad, cy + rad), fill=(0, 0, 0))
    out.paste(screen, (bezel, bezel), rounded_mask((sw, sh), r, 2))
    return out.resize((round(w / ss), round(h / ss)), Image.LANCZOS)


def wrap(draw, text, fnt, max_w):
    """One line if it fits; otherwise the two-line split whose longer line is shortest."""
    if draw.textlength(text, font=fnt) <= max_w:
        return [text]
    words = text.split()
    splits = [(' '.join(words[:i]), ' '.join(words[i:])) for i in range(1, len(words))]
    return list(min(splits, key=lambda ab: max(draw.textlength(ab[0], font=fnt), draw.textlength(ab[1], font=fnt))))


def clean_android_status(capture):
    """The emulator's Wi-Fi icon shows "!" (no internet): a notch out of the wedge's right side and
    the mark beside it. Google Play asks for full Wi-Fi, signal and battery icons in the status bar,
    so the icon is made whole again: its right half (notch and mark) is replaced with clean
    background from just left of the icon, then drawn as the mirror of its untouched left half."""
    im = capture.convert('RGB')
    if im.size != (1440, 3120):
        return im
    x0, y0, x1, y1 = 1225, 35, 1300, 105  # the Wi-Fi icon and its mark, clear of the battery at 1315
    region = im.crop((x0, y0, x1, y1)).convert('L')
    bg = region.getpixel((2, 2))
    lit = [(x, y) for y in range(region.height) for x in range(region.width - 25) if region.getpixel((x, y)) > 200]
    if not lit:
        return im
    bottom = max(y for _, y in lit)
    xs = [x for x, y in lit if y >= bottom - 1]
    apex = round(sum(xs) / len(xs))
    # Alpha of the icon's left half, against its own background.
    def alpha(v):
        return max(0, min(255, round((v - bg) * 255 / max(1, 255 - bg))))
    w, h = region.size
    mask = Image.new('L', (w, h), 0)
    for y in range(h):
        for x in range(apex + 1):
            v = region.getpixel((x, y))
            a = alpha(v) if v > 100 else 0  # map roads behind the icon stay as they are
            if a:
                mask.putpixel((x, y), max(mask.getpixel((x, y)), a))
                mx = 2 * apex - x
                if 0 <= mx < w:
                    mask.putpixel((mx, y), max(mask.getpixel((mx, y)), a))
    # Erase the old right half (the notch's edge and the mark) by filling it in from the map or
    # background around it, so nothing patch-shaped shows on a map.
    from PIL import ImageFilter
    erase = Image.new('L', (w, h), 0)
    for y in range(h):
        for x in range(apex - 2, w):
            if region.getpixel((x, y)) > bg + 40:
                erase.putpixel((x, y), 255)
    erase = erase.filter(ImageFilter.MaxFilter(5))
    px = im.load()
    todo = {(x, y) for y in range(h) for x in range(w) if erase.getpixel((x, y))}
    while todo:
        done = {}
        for x, y in todo:
            near = [px[x0 + nx, y0 + ny] for nx, ny in ((x - 1, y), (x + 1, y), (x, y - 1), (x, y + 1))
                    if (nx, ny) not in todo]
            if near:
                done[(x, y)] = tuple(sum(c[i] for c in near) // len(near) for i in range(3))
        if not done:
            break
        for (x, y), c in done.items():
            px[x0 + x, y0 + y] = c
        todo -= done.keys()
    im.paste(Image.new('RGB', (w, h), 'white'), (x0, y0), mask)
    return im


def frame(capture, size, platform, caption):
    w, h = size
    canvas = background(size)
    draw = ImageDraw.Draw(canvas)
    # Caption block: an eyebrow and up to two lines, the same height on every image so the
    # devices line up across the set.
    top = round(h * 0.052)
    eyebrow = font('SemiBold', round(w * 0.028))
    title = font('ExtraBold', round(w * 0.078))
    draw.text((w / 2, top), ' '.join('FLEETBASE NAVIGATOR'), font=eyebrow, fill=EYEBROW, anchor='mt')
    line_h = round(w * 0.092)
    y = top + round(w * 0.06)
    lines = wrap(draw, caption, title, w * 0.84)
    y += (2 - len(lines)) * line_h // 2  # one-line captions sit in the middle of the block
    for line in lines:
        draw.text((w / 2, y), line, font=title, fill='white', anchor='mt')
        y += line_h
    block_bottom = top + round(w * 0.06) + 2 * line_h
    # Device: as large as fits under the caption, with even margins.
    gap = round(h * 0.03)
    bottom = round(h * 0.035)
    d = DEVICES[platform]
    avail_h = h - block_bottom - gap - bottom
    k = 1 + 2 * d['bezel']
    screen_w = min(w * 0.8 / k, avail_h / (capture.height / capture.width + 2 * d['bezel']))
    dev = device(capture, platform, screen_w)
    x0 = (w - dev.width) // 2
    y0 = block_bottom + gap + (avail_h - dev.height) // 2
    shadow = Image.new('L', size, 0)
    ImageDraw.Draw(shadow).rounded_rectangle((x0 + 6, y0 + dev.height * 0.02, x0 + dev.width - 6, y0 + dev.height + 8),
                                             dev.width * 0.12, fill=140)
    shadow = shadow.filter(ImageFilter.GaussianBlur(w * 0.022))
    canvas = Image.composite(Image.new('RGB', size, (5, 12, 36)), canvas, shadow)
    canvas.paste(dev, (x0, y0), dev)
    return canvas.convert('RGB')


def feature_graphic(out):
    """Play's feature graphic, 1024 x 500. Google's rules for it: no app icon or other branding that
    repeats the icon, no device imagery, no pure white, black or dark grey background, and the main
    message in the centre (Play may crop the edges and lays a play button over the middle when there
    is a promo video). So: the app's name and what it does, centred, on a Fleetbase blue street map
    with a day's route and its pickup and drop-off pins kept clear of the text."""
    from creative_assets import Grid, street_map, marker, LAND, PICKUP, DROPOFF
    ss = 2
    w, h = 1024 * ss, 500 * ss
    canvas = background((w, h))
    # The streets of the dark map, as light lines on the blue.
    grid = Grid((w * 1.4, h * 1.4), 3)
    grid.origin = (w / 2, h / 2)
    streets = street_map((w, h), grid, 3).convert('L').point(lambda v: max(0, v - sum(LAND) // 3) * 4)
    canvas = Image.composite(Image.new('RGB', (w, h), (150, 185, 255)), canvas, streets.point(lambda v: v * 0.32))
    text_box = (w * 0.2, h * 0.24, w * 0.6, h * 0.52)  # x, y, w, h
    # The day's route, square to the streets, around the text: in from the left, down, along under
    # it with a jog, and up the right side and away. Laid out level, then turned with the grid.
    level = [(-80, 150), (120, 150), (120, 385), (440, 385), (440, 435), (690, 435), (690, 375), (905, 375),
             (905, 125), (1110, 125)]
    ca, sa = math.cos(grid.angle), math.sin(grid.angle)
    corners = [(w / 2 + ((x - 512) * ca - (y - 250) * sa) * ss, h / 2 + ((x - 512) * sa + (y - 250) * ca) * ss)
               for x, y in level]
    glow = Image.new('L', (w, h), 0)
    ImageDraw.Draw(glow).line(corners, fill=255, width=22 * ss, joint='curve')
    canvas = Image.composite(Image.new('RGB', (w, h), (140, 200, 255)), canvas, glow.filter(ImageFilter.GaussianBlur(14 * ss)).point(lambda v: v * 0.5))
    d = ImageDraw.Draw(canvas)
    d.line(corners, fill=(235, 244, 255), width=6 * ss, joint='curve')
    tx, ty, tw, th = text_box
    # A soft deep-blue pool behind the text so it reads over the map.
    pool = Image.new('L', (w, h), 0)
    ImageDraw.Draw(pool).ellipse((tx - 40 * ss, ty - 30 * ss, tx + tw + 40 * ss, ty + th + 30 * ss), fill=215)
    canvas = Image.composite(Image.new('RGB', (w, h), BLUE_BOTTOM), canvas, pool.filter(ImageFilter.GaussianBlur(48 * ss)))
    d = ImageDraw.Draw(canvas)
    fnt = font('ExtraBold', 15 * ss)
    for k, color, label in ((1, PICKUP, 'P'), (3, DROPOFF, 'D'), (5, DROPOFF, 'D'), (7, PICKUP, 'P'), (8, DROPOFF, 'D')):
        marker(d, *corners[k], 14 * ss, color, label, fnt)
    cx = w / 2
    d.text((cx, h * 0.36), ' '.join('FLEETBASE'), font=font('SemiBold', 19 * ss), fill=EYEBROW, anchor='mm')
    d.text((cx, h * 0.5), 'Navigator', font=font('ExtraBold', 84 * ss), fill='white', anchor='mm')
    d.text((cx, h * 0.66), 'The driver app for Fleetbase', font=font('Medium', 27 * ss), fill=(224, 233, 255), anchor='mm')
    canvas.resize((1024, 500), Image.LANCZOS).save(out, optimize=True)


def play_icon(out):
    # 512 x 512, 32-bit PNG, full-bleed: Play applies its own corner mask.
    icon = Image.open(ROOT / 'assets/brand/navigator-icon-1024.png').convert('RGB').resize((512, 512), Image.LANCZOS)
    icon.convert('RGBA').save(out, optimize=True)


def main():
    for folder, size, platform in SETS:
        dest = ASSETS / folder
        dest.mkdir(parents=True, exist_ok=True)
        for src, name, caption in SCREENS:
            capture = Image.open(SOURCE / platform / f'{src}.webp')
            if platform == 'android':
                capture = clean_android_status(capture)
            frame(capture, size, platform, caption).save(dest / f'{name}.png', optimize=True)
            print(f'{folder}/{name}.png')
    gp = ASSETS / 'google-play'
    feature_graphic(gp / 'feature-graphic.png')
    play_icon(gp / 'app-icon-512.png')
    print('google-play/feature-graphic.png\ngoogle-play/app-icon-512.png')


if __name__ == '__main__':
    main()
