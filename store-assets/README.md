# Navigator v3 store assets

App Store and Google Play screenshots and listing graphics for Fleetbase Navigator v3. Every screenshot tells the same driver's day, in the same order. Each one has its caption above the app's real screen, framed in that device's body on Fleetbase blue. `contact-sheet.png` shows them all on one page.

Only the scripts and the text live in the repository. The images are made from the device captures, so they are not committed.

## Getting the assets

**From a release.** Every `v*` tag runs `.github/workflows/store-assets.yml`. It attaches two files to that tag's GitHub Release:

- `navigator-store-assets-<version>.zip`
- the contact sheet

To make them for an existing tag, run the workflow by hand with that tag. Nothing is uploaded to App Store Connect or Play Console. A person checks the set and uploads it.

**Locally.** You need Python 3 with Pillow (`pip install pillow`):

```bash
python3 store-assets/scripts/build.py
```

This makes everything under `store-assets/`, validates it, and zips it to `store-assets/navigator-store-assets-dev.zip`. Before it validates, it also makes the App Store search-result preview, but only on a Mac, because it needs Apple's SF font.

Until the iPad 13" set exists, validation reports it as a warning (see "Still needed"). Run on its own, `validate.py` still fails on it. Pass `--pending apple/ipad-13` for the same warning.

## Where the screens come from

These are real app screenshots, not web renders. They come from showcase's Maestro pipeline (`navigator-app-screenshots.yml`, which runs the app's own flows in `.maestro/screenshots`) and are published at `https://fleetbase.io/images/screenshots/navigator-app/{ios,android}/`. All are in the dark appearance.

- **iOS:** iPhone 16 Pro Max Simulator, 1320 x 2868.
- **Android:** Pixel 7 Pro Emulator, 1440 x 3120.

`sources.json` lists the captures used, with the sha256 each had when the set was last checked. `scripts/fetch.py` downloads them into `source/`, and runs first in `build.py`.

- **A tag re-frames the current captures.** The screens themselves change only when showcase recaptures them.
- **When they change,** `fetch.py` warns and names the captures that differ. Check the new set, then run `fetch.py --update` and commit `sources.json`.
- **To build exactly the recorded set,** run `fetch.py --strict`. It fails instead of warning.

| # | `source/…` | fleetbase.io file (`navigator-app-…`) |
| --- | --- | --- |
| 1 | `1-today` | `home-screen` (the 5 December reframe: the route to the next waypoint at street level) |
| 2 | `2-route` | `route-list` |
| 3 | `3-order` | `order-screen` |
| 4 | `4-proof` | `proof-create-signature` |
| 5 | `5-offer` | iOS: `offers-list`; Android: `offer-dialog` (the incoming offer, with its countdown). The dark iOS set has no incoming-offer capture. |
| 6 | `6-chat` | `chat-conversation-screen` |
| 7 | `7-inspection` | `inspection-create` |

Each capture is shown whole, at its own aspect ratio, inside a body drawn to match its device:

- **iPhone:** 62 pt display corners and the Dynamic Island.
- **Pixel 7 Pro:** rounded corners and the centred punch-hole camera.

Nothing is cropped or stretched. The device's own corner radius only clips what the phone's display itself would clip.

## Upload slots

### App Store Connect (Media Manager)

| Slot | Folder | Size | Files |
| --- | --- | --- | --- |
| **iPhone 6.1" or 6.3" Display** (the iPhone slot App Store Connect asks for) | `apple/iphone-6.3/` | 1206 x 2622 PNG, RGB, no alpha | 7 |
| iPhone 6.9" Display (if that slot is shown) | `apple/iphone-6.9/` | 1320 x 2868 PNG, RGB, no alpha | 7 |
| iPad 13" Display | `apple/ipad-13/` | 2064 x 2752 | **still needed** |

The 6.1"/6.3" slot rejects 6.9" files ("File dimensions are invalid"). It accepts only 1206 x 2622 or 1179 x 2556, in portrait or landscape.

### Google Play Console (Main store listing → Graphics)

| Slot | File(s) | Size | Count |
| --- | --- | --- | --- |
| App icon | `google-play/app-icon-512.png` | 512 x 512, 32-bit PNG, opaque, 26 KB | 1 |
| Feature graphic | `google-play/feature-graphic.png` | 1024 x 500 PNG, RGB, no alpha | 1 |
| Phone screenshots | `google-play/phone/` | 1080 x 1920 (9:16) PNG, RGB | 7 |
| 7-inch and 10-inch tablet screenshots | none | optional for Play | none |

Alt text for each graphic is in `listing/google-play/en-US/alt-text.md`.

### Screenshots, in upload order

Both sets use the same seven file names:

| # | File | Caption |
| --- | --- | --- |
| 1 | `01-today.png` | Your next waypoint, mapped |
| 2 | `02-route.png` | Today's route, in order |
| 3 | `03-order.png` | Every order, step by step |
| 4 | `04-proof-of-delivery.png` | Proof of delivery on the spot |
| 5 | `05-job-offer.png` | Accept or decline new jobs |
| 6 | `06-chat.png` | Chat with dispatch |
| 7 | `07-inspection.png` | Pre-trip vehicle inspections |

## Listing text

- **App Store:** the text is `ios/fastlane/metadata/en-US/`. The App Store lane (`deploy_appstore`) uploads it with each release, so that folder is the one place to edit it.
- **Google Play:** the text is `store-assets/listing/google-play/en-US/`, and gets pasted into Play Console. The files use `supply`'s names. It is not in `android/fastlane/metadata/`, because the Android lanes call `upload_to_play_store` without `skip_upload_metadata`. A metadata folder there would start pushing the listing with every build. Moving it there is a deliberate step for later.
- **Play alt text:** `listing/google-play/en-US/alt-text.md`.

Both are included in the zip.

`scripts/validate.py` checks every field's length, and that the text never says "stop" or "turn-by-turn".

| Store field | File | Length / limit |
| --- | --- | --- |
| App Store name | `ios/fastlane/metadata/en-US/name.txt` | 19 / 30 |
| App Store subtitle | `ios/fastlane/metadata/en-US/subtitle.txt` | 28 / 30 |
| App Store promotional text (editable without a release) | `ios/fastlane/metadata/en-US/promotional_text.txt` | 166 / 170 |
| App Store description | `ios/fastlane/metadata/en-US/description.txt` | 2940 / 4000 |
| App Store keywords (bytes, comma-separated, no spaces) | `ios/fastlane/metadata/en-US/keywords.txt` | 96 / 100 |
| App Store What's New | `ios/fastlane/metadata/en-US/release_notes.txt` | 574 / 4000 |
| Play app name | `listing/google-play/en-US/title.txt` | 19 / 30 |
| Play short description | `listing/google-play/en-US/short_description.txt` | 80 / 80 |
| Play full description | `listing/google-play/en-US/full_description.txt` | 2875 / 4000 |
| Play release notes | `listing/google-play/en-US/changelogs/default.txt` | 370 / 500 |

Some notes on the text:

- **Keywords.** These skip words already in the name or subtitle ("Fleetbase", "Navigator", "open-source", "fleet", "driver", "app"), because Apple indexes those already.
- **Play description.** It is the App Store one without the iPhone-only Live Activity and Apple Maps. Both are written for the operator choosing a platform (fleet owners, transport companies, couriers), since drivers install whatever their company uses.
- **What's New.** Both stores' notes present v3 as a whole, on the assumption that the live listings are still on v2.

## Header and search images

### App Store creative assets

App Store Connect → the version's page → **Header and Search Results**. Apple added these on 5 October 2026, and they show on iOS and iPadOS 27 and later. They are optional, and separate from the screenshots.

| Slot | File | Canvas | Art safe area (centred) | Format |
| --- | --- | --- | --- | --- |
| Header | `apple/creative-assets/header.png` | 3840 x 1646 (21:9) | 1646 x 661 at (1097, 493) | PNG |
| Search Results | `apple/creative-assets/search-results.png` | 3840 x 2560 (3:2; minimum 1920 x 1280) | 2168 x 1030 at (836, 765) | PNG or JPEG |
| Either one, via "Use header asset in search results" | `apple/creative-assets/universal.png` | 5244 x 2950 (16:9) | 1402 x 962 at (1921, 660) | PNG |

All three have no alpha. The sizes come from Apple's [creative assets specifications](https://developer.apple.com/help/app-store-connect/reference/app-information/creative-assets-specifications) and [best practices](https://developer.apple.com/app-store/asset-best-practices/). The table on Apple's page could only be read through a summary. Its figures are self-consistent, though: each safe area is centred on its canvas, except the universal one, which sits higher.

**Sized for the iPhone, not the safe area.** The first set (3.0.7) kept everything inside Apple's art safe area. That area survives the tightest crop on any device, but it is only a third of the canvas. On an iPhone, the header shows the full height of the canvas, cropped at the sides to about 1.5:1, and the search result shows a 1.5:1 card of the full height. So the screens came out too small to read. Now:

- **The real app screens fill what an iPhone shows.** They are the job offer, Home with the route, and proof of delivery. On the search asset, a large line of text sits beside them.
- **Their centres stay inside the safe area.** On devices that crop tighter, such as iPad landscape, the crop cuts into the screens' edges instead of everything shrinking.
- **The header's content starts below its top sixth.** On iPhone the header runs up behind the status bar, the Dynamic Island, and the back and share buttons.
- **Around the screens is atmosphere:** a dark street map in Navigator's style, with a route and its pickup and drop-off pins.

The text follows Apple's rules: no logos of other platforms, and no prices, URLs or copyright symbols.

To check how the assets fit:

- `previews/<asset>-as-header-on-iphone.png` and `previews/<asset>-as-search-on-iphone.png` show each asset as an iPhone shows it, cropped and at its real size (pixels of a 3x screen).
- `previews/<asset>-safe-area.png` shows each asset with Apple's safe area outlined.
- App Store Connect's **Preview** button shows the real crop on iPhone and iPad, in each orientation. Check it before you submit.

**Search results.** Without a search results asset, search shows the first one to three screenshots instead. `previews/app-store-search-result.png` shows how that looks with the iPhone set.

### Google Play

The feature graphic, `google-play/feature-graphic.png`, is the header. It follows Google's [feature graphic guidelines](https://support.google.com/googleplay/android-developer/answer/9866151):

- It has no app icon and no branding that repeats it.
- It has no device imagery.
- Its background is Fleetbase blue, not white, black or dark grey.
- Its message ("Fleetbase Navigator, the driver app for Fleetbase") is in the centre, where Play's crops and a promo video's play button leave it readable.
- Around the text is a street map with a route and its pickup and drop-off pins.

## Specs (checked 2026-12-07)

- **Apple** ([screenshot specifications](https://developer.apple.com/help/app-store-connect/reference/app-information/screenshot-specifications)):
  - 6.1"/6.3" iPhone accepts 1206 x 2622 or 1179 x 2556 (as App Store Connect quotes it).
  - 6.9" iPhone accepts 1320 x 2868, 1290 x 2796 or 1260 x 2736.
  - Creative assets, as App Store Connect quotes them:
    - The header takes 3840 x 1646 or 5244 x 2950.
    - Search results take 3840 x 2560, 1920 x 1280 or 5244 x 2950.
  - 13" iPad accepts 2064 x 2752 or 2048 x 2732.
  - Files are PNG or JPEG, with no alpha.
  - Each size takes 1 to 10 images.
  - The iPad set is required because the app runs on iPad.
- **Google Play** ([preview assets](https://support.google.com/googleplay/android-developer/answer/9866151)):
  - Phone screenshots are PNG or JPEG (24-bit, no alpha), up to 8 MB each, with sides from 320 to 3840 px. The long side can be at most 2.3 times the short side. A listing takes 2 to 8 images. To be eligible for promotion, a listing needs 4 or more at 1080 px or more, in 9:16.
  - Large-screen screenshots need 4 or more, with sides from 1080 to 7680 px, in 16:9 or 9:16.
  - The feature graphic is 1024 x 500, JPEG or 24-bit PNG, with no alpha.
  - The icon is 512 x 512, a 32-bit PNG, up to 1024 KB. It is full-bleed and square, because Play applies its own corner mask and shadow.
  - Screenshots must show the app as it is used. The status bar must show full Wi-Fi, signal and battery, with no error states.
  - Text on a graphic takes up at most 20% of it. It must not say things like "best", "#1", "free" or "download now", and must not mention prices or rankings.
  - Each graphic can have alt text of up to 140 characters.

`scripts/validate.py` checks each file's size, aspect ratio, format, colour mode, alpha and file size, the number of images in each set, and that every set has the same screens. It holds Play to 2:1, which is stricter than Play's 2.3.

## Scripts

- `scripts/build.py` runs all the scripts below in order, then zips the result. CI runs this.
- `scripts/fetch.py` downloads the captures listed in `sources.json` into `source/`.
- `scripts/compose.py` makes the screenshot sets, the Play feature graphic and the Play icon from `source/`.
- `scripts/validate.py` checks every file against the specs.
- `scripts/contact_sheet.py` makes `contact-sheet.png`.
- `scripts/search_preview.py` makes `previews/app-store-search-result.png` (Mac only).
- `scripts/creative_assets.py` makes the App Store header, search results and universal assets, and their safe-area previews.

## Notes on the captures

- **iOS Today:** its status bar reads "09:41" (iOS in 24-hour time), and every other iOS capture reads "9:41". This is the reframed Home capture from 5 December.
- **Android Wi-Fi icon:** the emulator's Wi-Fi icon shows "!", meaning no internet. Play asks for full status-bar icons, so `compose.py` (`clean_android_status`) makes it whole for the Play set:
  - It removes the "!" and the notch beside it, filling them in from the surrounding map or background.
  - It redraws the right half of the wedge as a mirror of the untouched left half.

  The originals in `source/android/` are unchanged.
- **Route distances:** each waypoint card reads "0 m". This comes from the seeded demo data.

## Still needed

- **iPad 13" set (required by Apple).** There are no iPad captures yet: showcase only captures on iPhone and Pixel. The way to make them is to run the same Maestro flows on the iPad Pro 13-inch (M5) simulator, whose native resolution is 2064 x 2752. That uses `showcase/scripts/mobile/navigator-capture.sh` with `SIMULATOR_ID` set, against a seeded showcase stack. Then add an `ipad` platform to `compose.py`, add the captures to `sources.json`, and drop `--pending apple/ipad-13` from `build.py`.
- **Optional:**
  - Play tablet sets, from the same flows on an Android tablet emulator.
  - App Store preview videos.
  - Localised sets.
  - A light-appearance set (`-light.webp` sources).
