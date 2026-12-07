"""Builds the whole store asset set and zips it: fetch the captures, compose the screenshots and
Play graphics, make the App Store creative assets and the contact sheet, validate, zip.

    python3 store-assets/scripts/build.py [version]   # writes store-assets/navigator-store-assets-<version>.zip

The App Store search-result preview needs Apple's SF font, so it is made only on a Mac.
The iPad 13" set is still to be captured, so its absence is a warning here, not a failure.
"""
import subprocess
import sys
import zipfile
from pathlib import Path

ASSETS = Path(__file__).resolve().parents[1]
SCRIPTS = ASSETS / 'scripts'
OUTPUTS = ['apple', 'google-play', 'previews', 'contact-sheet.png', 'README.md', 'listing',
           '../ios/fastlane/metadata/en-US']


def run(script, *args):
    print(f'\n== {script} {" ".join(args)}', flush=True)
    subprocess.run([sys.executable, str(SCRIPTS / script), *args], check=True)


def main():
    version = sys.argv[1] if len(sys.argv) > 1 else 'dev'
    run('fetch.py')
    run('compose.py')
    run('creative_assets.py')
    if Path('/System/Library/Fonts/SFNS.ttf').exists():
        run('search_preview.py')
    run('contact_sheet.py')
    run('validate.py', '--pending', 'apple/ipad-13')
    out = ASSETS / f'navigator-store-assets-{version}.zip'
    with zipfile.ZipFile(out, 'w', zipfile.ZIP_DEFLATED) as z:
        for item in OUTPUTS:
            src = (ASSETS / item).resolve()
            base = 'app-store-metadata/en-US' if item.startswith('..') else item
            files = [src] if src.is_file() else sorted(p for p in src.rglob('*') if p.is_file())
            for f in files:
                z.write(f, f'navigator-store-assets/{base}' if src.is_file() else f'navigator-store-assets/{base}/{f.relative_to(src)}')
    print(f'\n{out.relative_to(ASSETS.parent)}  {out.stat().st_size / 1024 / 1024:.1f} MB')


if __name__ == '__main__':
    main()
