"""Downloads the device captures the store assets are made from into store-assets/source/.

The captures are showcase's Maestro screenshots of the real app (dark appearance), published on
fleetbase.io; sources.json lists them with the sha256 they had when the set was last checked.

    python3 store-assets/scripts/fetch.py            # download; warn about any capture that changed
    python3 store-assets/scripts/fetch.py --strict   # fail instead, so the set is exactly the recorded one
    python3 store-assets/scripts/fetch.py --update   # record the new hashes after showcase recaptures
"""
import hashlib
import json
import sys
import urllib.request
from pathlib import Path

ASSETS = Path(__file__).resolve().parents[1]


def main():
    strict, update = '--strict' in sys.argv, '--update' in sys.argv
    manifest_path = ASSETS / 'sources.json'
    manifest = json.loads(manifest_path.read_text())
    changed = []
    for key, entry in manifest['captures'].items():
        url = f"{manifest['base']}/{entry['file']}"
        req = urllib.request.Request(url, headers={'User-Agent': 'navigator-store-assets'})
        with urllib.request.urlopen(req, timeout=60) as r:
            data = r.read()
        digest = hashlib.sha256(data).hexdigest()
        dest = ASSETS / 'source' / f'{key}.webp'
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_bytes(data)
        if digest != entry['sha256']:
            changed.append(key)
            entry['sha256'] = digest
        print(f"{'changed' if key in changed else 'ok     '} {key}  {entry['file']}")
    if changed and update:
        manifest_path.write_text(json.dumps(manifest, indent=2) + '\n')
        print(f'\nRecorded new hashes for {len(changed)} capture(s) in sources.json.')
    elif changed:
        print(f'\n{len(changed)} capture(s) differ from sources.json: {", ".join(changed)}. '
              'Showcase has recaptured them; check the new set, then run fetch.py --update and commit sources.json.')
        if strict:
            sys.exit(1)


if __name__ == '__main__':
    main()
