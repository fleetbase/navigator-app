"""Checks every store asset against the App Store and Google Play specs (as read on 2026-12-05):
pixel size, aspect, format, colour mode, alpha, file size and the number of images per set.

    python3 store-assets/scripts/validate.py      # exits 1 on any failure
    python3 store-assets/scripts/validate.py --pending apple/ipad-13   # a required set not made yet: warn only
"""
import sys
from pathlib import Path

from PIL import Image

ASSETS = Path(__file__).resolve().parents[1]
ROOT = ASSETS.parent
MB = 1024 * 1024

# Apple: App Store Connect "Screenshot specifications". PNG or JPEG, no alpha, 1 to 10 per size
# (we hold ourselves to 3 or more).
# Google Play: "Add preview assets". Phone: PNG or JPEG (24-bit, no alpha), up to 8 MB, sides 320 to
# 3840, long side at most 2.3x the short one (we hold to 2:1), 2 to 8 images (4+ to be eligible for
# promotion, at 1080 px or more, 9:16). Tablets: 9:16 portrait, sides 1080 to 7680, at least 4.
SETS = {
    'apple/iphone-6.3': dict(sizes={(1206, 2622), (1179, 2556)}, count=(3, 10)),
    'apple/iphone-6.9': dict(sizes={(1320, 2868), (1290, 2796), (1260, 2736)}, count=(3, 10)),
    'apple/ipad-13': dict(sizes={(2064, 2752), (2048, 2732)}, count=(3, 10)),
    'google-play/phone': dict(sides=(320, 3840), max_aspect=2.0, nine_sixteen=True, min_short=1080, count=(4, 8), max_bytes=8 * MB),
    'google-play/tablet-7': dict(optional=True, sides=(1080, 7680), max_aspect=2.0, nine_sixteen=True, count=(4, 8), max_bytes=8 * MB),
    'google-play/tablet-10': dict(optional=True, sides=(1080, 7680), max_aspect=2.0, nine_sixteen=True, count=(4, 8), max_bytes=8 * MB),
}
SINGLES = {
    'google-play/feature-graphic.png': dict(size=(1024, 500), alpha=False, max_bytes=15 * MB),
    'google-play/app-icon-512.png': dict(size=(512, 512), alpha=True, max_bytes=1024 * 1024),
    # App Store creative assets (iOS 27+): header and universal must be PNG; search results PNG or JPEG.
    'apple/creative-assets/header.png': dict(size=(3840, 1646), alpha=False, png=True, max_bytes=50 * MB),
    'apple/creative-assets/search-results.png': dict(size=(3840, 2560), alpha=False, max_bytes=50 * MB),
    'apple/creative-assets/universal.png': dict(size=(5244, 2950), alpha=False, png=True, max_bytes=50 * MB),
}

failures = []


def fail(path, why):
    failures.append(f'FAIL {path}: {why}')


def has_alpha(im):
    return im.mode in ('RGBA', 'LA', 'PA') or (im.mode == 'P' and 'transparency' in im.info)


def check_common(path, im):
    if im.format not in ('PNG', 'JPEG'):
        fail(path, f'format {im.format}, want PNG or JPEG')
    if im.mode not in ('RGB', 'RGBA'):
        fail(path, f'colour mode {im.mode}, want RGB')


def main():
    args = sys.argv[1:]
    pending = {args[i + 1] for i, a in enumerate(args) if a == '--pending' and i + 1 < len(args)}
    for folder, spec in SETS.items():
        if spec.get('optional') and not (ASSETS / folder).exists():
            print(f'--   {folder}: optional, not included')
            continue
        if folder in pending and not any((ASSETS / folder).glob('*.png')):
            print(f'WARN {folder}: required by the store, not made yet')
            continue
        files = sorted(p for p in (ASSETS / folder).glob('*') if p.suffix.lower() in ('.png', '.jpg', '.jpeg'))
        lo, hi = spec['count']
        if not lo <= len(files) <= hi:
            fail(folder, f'{len(files)} images, want {lo} to {hi}')
        for p in files:
            rel = p.relative_to(ASSETS)
            im = Image.open(p)
            w, h = im.size
            check_common(rel, im)
            if has_alpha(im):
                fail(rel, f'has an alpha channel ({im.mode})')
            if 'sizes' in spec and (w, h) not in spec['sizes']:
                fail(rel, f'{w}x{h}, want one of {sorted(spec["sizes"])}')
            if 'sides' in spec:
                a, b = spec['sides']
                if not (a <= w <= b and a <= h <= b):
                    fail(rel, f'{w}x{h}, each side must be {a} to {b}')
                if max(w, h) / min(w, h) > spec['max_aspect'] + 1e-9:
                    fail(rel, f'aspect {max(w, h) / min(w, h):.3f} over {spec["max_aspect"]}')
            if spec.get('nine_sixteen') and abs(h / w - 16 / 9) > 0.01:
                fail(rel, f'{w}x{h} is not 9:16 portrait')
            if spec.get('min_short') and min(w, h) < spec['min_short']:
                fail(rel, f'short side {min(w, h)} under {spec["min_short"]}')
            if spec.get('max_bytes') and p.stat().st_size > spec['max_bytes']:
                fail(rel, f'{p.stat().st_size / MB:.1f} MB over {spec["max_bytes"] / MB:.0f} MB')
            print(f'ok   {rel}  {w}x{h} {im.format} {im.mode} {p.stat().st_size / MB:.2f} MB')

    for rel, spec in SINGLES.items():
        p = ASSETS / rel
        if not p.exists():
            fail(rel, 'missing')
            continue
        im = Image.open(p)
        check_common(rel, im)
        if spec.get('png') and im.format != 'PNG':
            fail(rel, f'{im.format}, must be PNG')
        if im.size != spec['size']:
            fail(rel, f'{im.size}, want {spec["size"]}')
        if spec['alpha']:
            # Play's icon: 32-bit PNG. Keep it fully opaque: Play masks the corners itself.
            if im.format != 'PNG' or im.mode != 'RGBA':
                fail(rel, f'{im.format} {im.mode}, want a 32-bit (RGBA) PNG')
            elif im.getchannel('A').getextrema()[0] < 255:
                fail(rel, 'has transparent pixels')
        elif has_alpha(im):
            fail(rel, f'has an alpha channel ({im.mode})')
        if p.stat().st_size > spec['max_bytes']:
            fail(rel, f'{p.stat().st_size / 1024:.0f} KB over {spec["max_bytes"] / 1024:.0f} KB')
        print(f'ok   {rel}  {im.size[0]}x{im.size[1]} {im.format} {im.mode} {p.stat().st_size / 1024:.0f} KB')

    # Listing text: App Store Connect and Play Console limits (characters; Apple counts keywords in bytes).
    # The App Store text is what fastlane deliver uploads with each release; the Play text is pasted
    # into Play Console (supply's file names, so it can move to android/fastlane/metadata later).
    TEXT = {
        'ios/fastlane/metadata/en-US/name.txt': 30,
        'ios/fastlane/metadata/en-US/subtitle.txt': 30,
        'ios/fastlane/metadata/en-US/promotional_text.txt': 170,
        'ios/fastlane/metadata/en-US/description.txt': 4000,
        'ios/fastlane/metadata/en-US/keywords.txt': 100,
        'ios/fastlane/metadata/en-US/release_notes.txt': 4000,
        'store-assets/listing/google-play/en-US/title.txt': 30,
        'store-assets/listing/google-play/en-US/short_description.txt': 80,
        'store-assets/listing/google-play/en-US/full_description.txt': 4000,
        'store-assets/listing/google-play/en-US/changelogs/default.txt': 500,
    }
    for rel, limit in TEXT.items():
        p = ROOT / rel
        if not p.exists():
            fail(rel, 'missing')
            continue
        text = p.read_text(encoding='utf-8').rstrip('\n')
        size = len(text.encode('utf-8')) if rel.endswith('keywords.txt') else len(text)
        if not text.strip():
            fail(rel, 'empty')
        elif size > limit:
            fail(rel, f'{size} over {limit}')
        if rel.endswith('keywords.txt') and ', ' in text:
            fail(rel, 'keywords are comma-separated without spaces')
        # House vocabulary: waypoints, never stops; no in-app turn-by-turn.
        low = text.lower()
        for word in ('turn-by-turn', 'turn by turn', ' stop ', ' stops'):
            if word in f' {low} ':
                fail(rel, f'says "{word.strip()}"')
        print(f'ok   {rel}  {size}/{limit}')

    # The same story in the same order in every set.
    names = {folder: [p.name for p in sorted((ASSETS / folder).glob('*.png'))] for folder in SETS if (ASSETS / folder).exists()}
    first = next(iter(names.values()), [])
    for folder, n in names.items():
        if n and n != first:
            fail(folder, f'screens differ from the other sets: {n}')

    print()
    if failures:
        print('\n'.join(failures))
        print(f'\n{len(failures)} problem(s)')
        sys.exit(1)
    print('All store assets pass.')


if __name__ == '__main__':
    main()
