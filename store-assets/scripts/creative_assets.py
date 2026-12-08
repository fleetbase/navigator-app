"""App Store creative assets (App Store Connect → Header and Search Results, iOS 27 and later):
the product page header, the search results asset and the universal asset that can serve as both.

    python3 store-assets/scripts/creative_assets.py

Specs (developer.apple.com/help/app-store-connect/reference/app-information/creative-assets-specifications):

    asset            canvas        aspect  art safe area (centred)        format
    header           3840 x 1646   21:9    1646 x 661  at (1097, 493)    PNG
    search results   3840 x 2560   3:2     2168 x 1030 at (836, 765)     PNG or JPEG (min 1920 x 1280)
    universal        5244 x 2950   16:9    1402 x 962  at (1921, 660)    PNG

No alpha. Everything that matters (the app's screens, any text) stays inside the art safe area;
the rest of the canvas is atmosphere that may be cropped on some devices and orientations: a dark
street map in Navigator's own style, with the day's road route and its waypoints.

Also writes previews/<asset>-safe-area.png with the safe area outlined, for checking.
"""
import math
import random
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont

sys.path.insert(0, str(Path(__file__).resolve().parent))
from compose import ASSETS, SOURCE, device, font  # noqa: E402

OUT = ASSETS / 'apple' / 'creative-assets'
PREVIEWS = ASSETS / 'previews'

SPECS = {
    'header': dict(size=(3840, 1646), safe=(1097, 493, 1646, 661)),
    'search-results': dict(size=(3840, 2560), safe=(836, 765, 2168, 1030)),
    'universal': dict(size=(5244, 2950), safe=(1921, 660, 1402, 962)),
}

# Navigator's dark map and markers (src/v3/theme/palette.ts, the route and waypoint colours).
LAND = (13, 20, 33)
WATER = (9, 27, 56)
STREET = (34, 46, 68)
ARTERIAL = (52, 66, 94)
ROUTE = (61, 123, 250)
PICKUP = (34, 197, 94)
DROPOFF = (239, 68, 68)
WAYPOINT = (139, 92, 246)
DRIVER = (59, 130, 246)


def catmull(points, n=24):
    out = []
    pts = [points[0]] + points + [points[-1]]
    for i in range(1, len(pts) - 2):
        p0, p1, p2, p3 = pts[i - 1], pts[i], pts[i + 1], pts[i + 2]
        for k in range(n):
            t = k / n
            t2, t3 = t * t, t * t * t
            out.append(tuple(0.5 * ((2 * p1[j]) + (-p0[j] + p2[j]) * t + (2 * p0[j] - 5 * p1[j] + 4 * p2[j] - p3[j]) * t2
                                    + (-p0[j] + 3 * p1[j] - 3 * p2[j] + p3[j]) * t3) for j in range(2)))
    out.append(points[-1])
    return out


class Grid:
    """A city street grid, turned slightly, with uneven blocks."""

    def __init__(self, size, seed):
        w, h = size
        self.unit = w / 3840
        rnd = random.Random(seed)
        self.angle = math.radians(-11)
        self.e1 = (math.cos(self.angle), math.sin(self.angle))
        self.e2 = (-math.sin(self.angle), math.cos(self.angle))
        self.origin = (w / 2, h / 2)
        reach = (w + h) * 0.75
        self.u = self._positions(rnd, reach, 150, 260)
        self.v = self._positions(rnd, reach, 120, 210)
        self.rnd = rnd

    def _positions(self, rnd, reach, lo, hi):
        out, t = [0.0], 0.0
        while t < reach:
            t += rnd.uniform(lo, hi) * self.unit
            out.append(t)
        neg = [-x for x in out[1:]]
        return sorted(neg + out)

    def at(self, i, j):
        u, v = self.u[i], self.v[j]
        return (self.origin[0] + u * self.e1[0] + v * self.e2[0], self.origin[1] + u * self.e1[1] + v * self.e2[1])


def street_map(size, grid, seed):
    """A dark city map: water, a street grid with some blocks merged, arterials across it."""
    w, h = size
    unit = grid.unit
    rnd = random.Random(seed)
    img = Image.new('RGB', size, LAND)
    d = ImageDraw.Draw(img)
    coast = [(w * 0.5, h * 1.08), (w * 0.6, h * 0.9), (w * 0.72, h * 0.86), (w * 0.85, h * 0.74), (w * 1.08, h * 0.7), (w * 1.08, h * 1.08)]
    d.polygon(catmull(coast, 12), fill=WATER)
    nu, nv = len(grid.u), len(grid.v)
    # Streets: every block edge, with some left out so blocks merge, as in a real city.
    for i in range(nu):
        for j in range(nv - 1):
            if rnd.random() < 0.82:
                d.line([grid.at(i, j), grid.at(i, j + 1)], fill=STREET, width=max(2, round(4 * unit)))
    for j in range(nv):
        for i in range(nu - 1):
            if rnd.random() < 0.82:
                d.line([grid.at(i, j), grid.at(i + 1, j)], fill=STREET, width=max(2, round(4 * unit)))
    # Main roads: a few full grid lines, wider.
    for i in rnd.sample(range(nu), max(2, nu // 6)):
        d.line([grid.at(i, 0), grid.at(i, nv - 1)], fill=ARTERIAL, width=round(8 * unit))
    for j in rnd.sample(range(nv), max(2, nv // 6)):
        d.line([grid.at(0, j), grid.at(nu - 1, j)], fill=ARTERIAL, width=round(8 * unit))
    # Two expressways that cut across at their own angle.
    for k in range(2):
        y0 = h * (0.2 + 0.55 * k) + rnd.uniform(-0.05, 0.05) * h
        pts = catmull([(-w * 0.05, y0), (w * 0.35, y0 + h * rnd.uniform(-0.15, 0.15)), (w * 0.7, y0 + h * rnd.uniform(-0.2, 0.2)), (w * 1.05, y0 + h * rnd.uniform(-0.1, 0.1))], 30)
        d.line(pts, fill=(64, 58, 92), width=round(12 * unit), joint='curve')
    return img.filter(ImageFilter.GaussianBlur(0.6 * unit))


def road_route(size, grid, avoid, seed):
    """A route along the streets, corner to corner, from off the left edge to off the right.
    Keeps out of the rectangles in avoid (x, y, w, h). Returns its corners."""
    w, h = size
    rnd = random.Random(seed)

    def ok(p):
        x, y = p
        if not (h * 0.1 < y < h * 0.9):
            return False
        return not any(ax - 60 < x < ax + aw + 60 and ay - 60 < y < ay + ah + 60 for ax, ay, aw, ah in avoid)

    def clear(a, b):
        return all(ok((a[0] + (b[0] - a[0]) * t / 20, a[1] + (b[1] - a[1]) * t / 20)) for t in range(21))

    nv = len(grid.v)
    # Start at the left edge, on a row near the middle.
    i = next(k for k in range(len(grid.u)) if grid.at(k, nv // 2)[0] > -w * 0.02) - 1
    j = min(range(nv), key=lambda k: abs(grid.at(i, k)[1] - h * rnd.uniform(0.45, 0.65)))
    corners = [grid.at(i, j)]
    for _ in range(400):
        if corners[-1][0] > w * 1.02:
            break
        moved = False
        # Along the street to the right for a few blocks, then up or down a few.
        for step in rnd.sample([2, 3, 4], 3):
            if i + step < len(grid.u) and clear(grid.at(i, j), grid.at(i + step, j)):
                i += step
                corners.append(grid.at(i, j))
                moved = True
                break
        for dj in rnd.sample([-3, -2, -1, 1, 2, 3], 6):
            if 0 <= j + dj < nv and clear(grid.at(i, j), grid.at(i, j + dj)):
                j += dj
                corners.append(grid.at(i, j))
                moved = True
                break
        if not moved:
            # Boxed in: one block right regardless (behind the screens, which cover it).
            i += 1
            corners.append(grid.at(i, j))
    return corners


def marker(d, x, y, r, color, label, fnt):
    d.ellipse((x - r * 1.18, y - r * 1.18, x + r * 1.18, y + r * 1.18), fill=(255, 255, 255))
    d.ellipse((x - r, y - r, x + r, y + r), fill=color)
    d.text((x, y + r * 0.04), label, font=fnt, fill='white', anchor='mm')


def route_layer(img, corners, unit, seed, safe):
    """The day's road route, glowing, with waypoints at some of its corners and the driver."""
    glow = Image.new('L', img.size, 0)
    ImageDraw.Draw(glow).line(corners, fill=255, width=round(30 * unit), joint='curve')
    glow = glow.filter(ImageFilter.GaussianBlur(24 * unit))
    img = Image.composite(Image.new('RGB', img.size, ROUTE), img, glow.point(lambda v: v * 0.6))
    d = ImageDraw.Draw(img)
    d.line(corners, fill=ROUTE, width=round(13 * unit), joint='curve')
    fnt = font('ExtraBold', round(30 * unit))
    sx, sy, sw, sh = safe
    pad = 60 * unit
    inside = [c for c in corners[1:-1] if 0 < c[0] < img.width and 0 < c[1] < img.height
              and not (sx - pad < c[0] < sx + sw + pad and sy - pad < c[1] < sy + sh + pad)]
    kinds = [(PICKUP, 'P'), (DROPOFF, 'D'), (DROPOFF, 'D'), (PICKUP, 'P'), (DROPOFF, 'D'), (DROPOFF, 'D'), (PICKUP, 'P')]
    step = max(1, len(inside) // 7)
    for (x, y), (color, label) in zip(inside[step // 2::step], kinds):
        marker(d, x, y, 30 * unit, color, label, fnt)
    # The driver, between two corners early on.
    a, b = inside[1], inside[2]
    x, y = (a[0] + b[0]) / 2, (a[1] + b[1]) / 2
    halo = Image.new('L', img.size, 0)
    ImageDraw.Draw(halo).ellipse((x - 70 * unit, y - 70 * unit, x + 70 * unit, y + 70 * unit), fill=90)
    img = Image.composite(Image.new('RGB', img.size, DRIVER), img, halo.filter(ImageFilter.GaussianBlur(6 * unit)))
    d = ImageDraw.Draw(img)
    d.ellipse((x - 26 * unit, y - 26 * unit, x + 26 * unit, y + 26 * unit), fill='white')
    d.ellipse((x - 19 * unit, y - 19 * unit, x + 19 * unit, y + 19 * unit), fill=DRIVER)
    return img


def vignette(img, safe):
    """Darkens toward the edges and lifts the safe area, so the phones stand out."""
    w, h = img.size
    x, y, sw, sh = safe
    m = Image.new('L', img.size, 150)
    ImageDraw.Draw(m).ellipse((x - sw * 0.35, y - sh * 0.45, x + sw * 1.35, y + sh * 1.45), fill=0)
    m = m.filter(ImageFilter.GaussianBlur(min(w, h) * 0.12))
    return Image.composite(Image.new('RGB', img.size, (4, 8, 18)), img, m)


def phones(canvas, box, names, sizes, unit):
    """Real iPhone screens in their device bodies, side by side, centred in box (x, y, w, h)."""
    bx, by, bw, bh = box
    devs = []
    for name, rel in zip(names, sizes):
        cap = Image.open(SOURCE / 'ios' / f'{name}.webp')
        screen_h = bh * rel / (1 + 2 * 0.036 * cap.width / cap.height)
        devs.append(device(cap, 'ios', screen_h * cap.width / cap.height))
    overlap = -round(0.05 * min(d.width for d in devs))
    total = sum(d.width for d in devs) + overlap * (len(devs) - 1)
    x = bx + (bw - total) // 2
    order = sorted(range(len(devs)), key=lambda i: devs[i].height)  # the tallest drawn last, on top
    placed = []
    for d in devs:
        placed.append((x, by + (bh - d.height) // 2))
        x += d.width + overlap
    for i in order:
        d, (px, py) = devs[i], placed[i]
        shadow = Image.new('L', canvas.size, 0)
        ImageDraw.Draw(shadow).rounded_rectangle((px, py + d.height * 0.03, px + d.width, py + d.height + 10 * unit),
                                                 d.width * 0.14, fill=170)
        canvas = Image.composite(Image.new('RGB', canvas.size, (0, 0, 0)), canvas, shadow.filter(ImageFilter.GaussianBlur(30 * unit)))
        canvas.paste(d, (px, py), d)
    return canvas


def background(size, safe, seed, avoid=()):
    grid = Grid(size, seed)
    img = street_map(size, grid, seed)
    img = route_layer(img, road_route(size, grid, list(avoid), seed), grid.unit, seed, safe)
    return vignette(img, safe)


# What the App Store shows of each asset on iPhone, the device most people browse on. Search shows
# the whole canvas; the header is about 1.5:1, so it shows the full height and crops only the sides.
# Apple's art safe areas (SPECS) are what survives the tightest crop on any device, and kept
# everything to a third of the canvas, unreadable on a phone. So the screens and text fill what
# the iPhone shows, with their centres inside the safe area, and other devices crop into the
# screens' edges rather than shrinking everything.
IPHONE_HEADER_ASPECT = 1.5


def content_box(size, top, bottom, aspect=IPHONE_HEADER_ASPECT, width_share=0.9):
    """The box the iPhone shows (full height, centred, cropped to aspect), from top to bottom (shares
    of the height). The header runs up behind the status bar, the Dynamic Island and the back and
    share buttons, which cover its top sixth, so its content starts below them."""
    w, h = size
    bw = round(min(w, h * aspect) * width_share)
    return ((w - bw) // 2, round(h * top), bw, round(h * (bottom - top)))


def header():
    spec = SPECS['header']
    size = spec['size']
    box = content_box(size, 0.17, 0.94)
    img = background(size, box, 7)
    # Three screens, the day at a glance: the job offer, Home with the route, proof of delivery.
    return phones(img, box, ['5-offer', '1-today', '4-proof'], [0.86, 1.0, 0.86], 1)


def fit(d, text, weight, size, max_w):
    """The font at size, or smaller until text fits max_w."""
    while True:
        f = font(weight, size)
        if d.textlength(text, font=f) <= max_w or size <= 20:
            return f
        size -= 4


def search_results():
    spec = SPECS['search-results']
    size = spec['size']
    w, h = size
    # Search shows the whole canvas, small: a big line of text on the left, two big screens right.
    text_x, text_w = round(w * 0.07), round(w * 0.38)
    screens = (round(w * 0.5), round(h * 0.1), round(w * 0.46), round(h * 0.8))
    text_box = (text_x - 60, round(h * 0.26), text_w + 120, round(h * 0.5))
    img = background(size, screens, 11, avoid=[text_box])
    d = ImageDraw.Draw(img)
    eyebrow = fit(d, ' '.join('FLEETBASE NAVIGATOR'), 'SemiBold', 84, text_w)
    title = fit(d, 'The driver app', 'ExtraBold', 260, text_w)
    sub = fit(d, 'Routes, job offers, proof of delivery', 'Medium', 110, text_w)
    tsize = title.size
    y = round(h * 0.36)
    d.text((text_x + 4, y), ' '.join('FLEETBASE NAVIGATOR'), font=eyebrow, fill=(170, 196, 255), anchor='ls')
    y += round(tsize * 1.25)
    for line in ('The driver app', 'for Fleetbase'):
        d.text((text_x, y), line, font=title, fill='white', anchor='ls')
        y += round(tsize * 1.12)
    d.text((text_x + 4, y + round(tsize * 0.2)), 'Routes, job offers, proof of delivery', font=sub, fill=(214, 226, 255), anchor='ls')
    return phones(img, screens, ['1-today', '5-offer'], [1.0, 0.9], 1)


def universal():
    spec = SPECS['universal']
    size = spec['size']
    box = content_box(size, 0.15, 0.9)  # the universal safe area sits higher
    img = background(size, box, 5)
    unit = size[0] / 3840
    return phones(img, box, ['5-offer', '1-today', '4-proof'], [0.86, 1.0, 0.86], unit)


def preview(name, img, safe):
    x, y, sw, sh = safe
    p = img.copy()
    d = ImageDraw.Draw(p)
    lw = max(6, img.width // 600)
    d.rectangle((x, y, x + sw, y + sh), outline=(255, 214, 10), width=lw)
    d.text((x + lw * 3, y + lw * 3), 'art safe area', font=font('Bold', max(28, img.width // 110)), fill=(255, 214, 10))
    p.thumbnail((1920, 1920))
    p.save(PREVIEWS / f'{name}-safe-area.png', optimize=True)


def iphone_preview(name, img, as_header):
    """The asset as an iPhone shows it, at the size it shows it (pixels of a 3x screen). Header and
    search result both show a 1.5:1 band of the full height (search-results is 3:2 already, so it
    shows whole); the header spans the 393 pt screen, the search result a card 20 pt in from each side."""
    w, h = img.size
    cw = min(w, round(h * IPHONE_HEADER_ASPECT))
    out_w = (393 if as_header else 393 - 40) * 3
    shot = img.crop(((w - cw) // 2, 0, (w - cw) // 2 + cw, h)).resize((out_w, round(out_w * h / cw)), Image.LANCZOS)
    shot.convert('RGB').save(PREVIEWS / f'{name}-on-iphone.png', optimize=True)


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    PREVIEWS.mkdir(exist_ok=True)
    for name, build in (('header', header), ('search-results', search_results), ('universal', universal)):
        img = build().convert('RGB')
        assert img.size == SPECS[name]['size']
        img.save(OUT / f'{name}.png', optimize=True)
        preview(name, img, SPECS[name]['safe'])
        if name in ('header', 'universal'):
            iphone_preview(f'{name}-as-header', img, True)
        if name in ('search-results', 'universal'):
            iphone_preview(f'{name}-as-search', img, False)
        print(f'apple/creative-assets/{name}.png {img.size}')


if __name__ == '__main__':
    main()
