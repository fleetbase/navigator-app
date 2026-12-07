"""A preview (not an upload) of Navigator's App Store search result: icon, name, subtitle and the
first three iPhone screenshots, which is what the App Store shows in search when there's no app
preview video. Written to store-assets/previews/app-store-search-result.png.

    python3 store-assets/scripts/search_preview.py
"""
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ASSETS = Path(__file__).resolve().parents[1]
ROOT = ASSETS.parent
S = 3  # pixels per point, as on the iPhone the screenshots were made for
SF = '/System/Library/Fonts/SFNS.ttf'  # macOS only: this preview is made on a Mac, not in CI


def sf(size, weight='Regular'):
    f = ImageFont.truetype(SF, size * S)
    try:
        f.set_variation_by_name(weight)
    except Exception:
        pass
    return f


def rounded(im, radius):
    m = Image.new('L', (im.width * 4, im.height * 4), 0)
    ImageDraw.Draw(m).rounded_rectangle((0, 0, m.width - 1, m.height - 1), radius * 4, fill=255)
    out = Image.new('RGB', im.size, 'white')
    out.paste(im, (0, 0), m.resize(im.size, Image.LANCZOS))
    return out


def main():
    name = (ROOT / 'ios/fastlane/metadata/en-US/name.txt').read_text().strip()
    subtitle = (ROOT / 'ios/fastlane/metadata/en-US/subtitle.txt').read_text().strip()
    shots = sorted((ASSETS / 'apple/iphone-6.3').glob('*.png'))[:3]
    w = 440 * S
    pad, gap = 20 * S, 8 * S
    shot_w = (w - 2 * pad - 2 * gap) // 3
    shot_h = round(shot_w * 2622 / 1206)
    h = pad + 64 * S + 14 * S + shot_h + pad
    page = Image.new('RGB', (w, h), 'white')
    draw = ImageDraw.Draw(page)
    icon = Image.open(ROOT / 'assets/brand/navigator-icon-1024.png').convert('RGB').resize((64 * S, 64 * S), Image.LANCZOS)
    page.paste(rounded(icon, 14 * S), (pad, pad))
    tx = pad + 64 * S + 12 * S
    draw.text((tx, pad + 10 * S), name, font=sf(17, 'Semibold'), fill=(0, 0, 0))
    draw.text((tx, pad + 32 * S), subtitle, font=sf(13), fill=(138, 138, 142))
    # The Get button.
    bx1, by0 = w - pad, pad + 18 * S
    bx0, by1 = bx1 - 74 * S, by0 + 28 * S
    draw.rounded_rectangle((bx0, by0, bx1, by1), 14 * S, fill=(238, 238, 240))
    draw.text(((bx0 + bx1) / 2, (by0 + by1) / 2), 'Get', font=sf(15, 'Bold'), fill=(0, 122, 255), anchor='mm')
    y = pad + 64 * S + 14 * S
    for i, p in enumerate(shots):
        shot = Image.open(p).convert('RGB').resize((shot_w, shot_h), Image.LANCZOS)
        page.paste(rounded(shot, 8 * S), (pad + i * (shot_w + gap), y))
    out = ASSETS / 'previews'
    out.mkdir(exist_ok=True)
    page.save(out / 'app-store-search-result.png', optimize=True)
    print(out / 'app-store-search-result.png', page.size)


if __name__ == '__main__':
    main()
