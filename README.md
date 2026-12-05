<p align="center">
  <img src="https://flb-assets.s3.ap-southeast-1.amazonaws.com/static/fleetbase-logo-svg.svg" width="380" height="100" alt="Fleetbase" />
</p>

<p align="center">
  The driver app for <a href="https://fleetbase.io">Fleetbase</a>.<br>
  Routes, orders, proof of delivery, chat and the driver's vehicle, on iOS, Android and the web.
</p>

<p align="center">
  <a href="https://github.com/fleetbase/navigator-app/actions/workflows/react-native-ci.yml"><img src="https://github.com/fleetbase/navigator-app/actions/workflows/react-native-ci.yml/badge.svg" alt="CI" /></a>
  <a href="https://github.com/fleetbase/navigator-app/actions/workflows/store-release.yml"><img src="https://github.com/fleetbase/navigator-app/actions/workflows/store-release.yml/badge.svg" alt="Store release" /></a>
  <a href="https://github.com/fleetbase/navigator-app/releases"><img src="https://img.shields.io/github/v/release/fleetbase/navigator-app?sort=semver" alt="Latest release" /></a>
  <img src="https://img.shields.io/badge/React%20Native-0.86-61dafb?logo=react&logoColor=white" alt="React Native 0.86" />
  <img src="https://img.shields.io/badge/platforms-iOS%20%7C%20Android%20%7C%20Web-4b5563" alt="Platforms: iOS, Android, Web" />
  <img src="https://img.shields.io/badge/languages-7-4b5563" alt="Seven languages" />
  <a href="LICENSE.md"><img src="https://img.shields.io/github/license/fleetbase/navigator-app" alt="License: AGPL-3.0" /></a>
  <a href="https://discord.gg/V7RVWRQ2Wm"><img src="https://img.shields.io/discord/699834923032248430?logo=discord&logoColor=white&label=discord" alt="Discord" /></a>
</p>

<p align="center">
  <a href="https://apphelm.fleetbase.io/sign-up?app=navigator&utm_source=github&utm_medium=readme&utm_campaign=launch&utm_content=navigator-app"><b>Launch with AppHelm</b></a> · <a href="https://apps.apple.com/app/id1554208255">App Store</a> · <a href="https://play.google.com/store/apps/details?id=io.fleetbase.navigator">Google Play</a> · <a href="https://fleetbase.io/docs/apps/navigator-app/overview">Docs</a> · <a href="https://console.fleetbase.io">Console</a> · <a href="https://discord.gg/V7RVWRQ2Wm">Discord</a>
</p>

<p align="center">
  <img src="https://fleetbase.io/images/screenshots/navigator-app/ios/navigator-app-home-screen.webp" width="240" alt="Home: the driver's current order, with the road route to the next waypoint on the map, the distance and time to it, and Navigate to waypoint" />
  <img src="https://fleetbase.io/images/screenshots/navigator-app/ios/navigator-app-offers-list.webp" width="240" alt="A job offered nearby: pickup and drop-off on the map, the distance to the pickup and the trip, with Accept and Decline" />
  <img src="https://fleetbase.io/images/screenshots/navigator-app/ios/navigator-app-proof-create-signature.webp" width="240" alt="Proof of delivery: the customer's signature, taken on the driver's phone" />
</p>

## Launch your own driver app

<table>
  <tr>
    <td width="34%" valign="top">
      <img src="https://fleetbase.io/images/screenshots/navigator-app/ios/navigator-app-home-screen-light.webp" alt="Home in the light appearance: the driver's current order, with the road route to the next waypoint on the map" width="100%" />
    </td>
    <td valign="top">

**The easiest way to launch this app is [Fleetbase AppHelm](https://apphelm.fleetbase.io/sign-up?app=navigator&utm_source=github&utm_medium=readme&utm_campaign=launch&utm_content=navigator-app).** It takes your Fleetbase organization and publishes Navigator as your own branded driver app in the App Store and Google Play, with no code to write and no builds to run.

<p>
  <a href="https://apphelm.fleetbase.io/sign-up?app=navigator&utm_source=github&utm_medium=readme&utm_campaign=launch&utm_content=navigator-app"><img src="https://img.shields.io/badge/Launch%20with%20AppHelm-1C6CC7?style=for-the-badge" alt="Launch with AppHelm" /></a>
</p>

1. **Connect** your Fleetbase organization, on Fleetbase Cloud or your own server.
2. **Add your brand**: your app's name, color, logo and icon. Try it in the live preview, on a sample driver's day.
3. **Follow the checklist.** AppHelm walks you through each store's requirements, from your Apple and Google developer accounts to the store screenshots and listing.
4. **Publish.** AppHelm builds your iPhone and Android apps and submits them from your own accounts.

</td>
  </tr>
</table>

**Prefer to build it yourself?** Clone this repository, set your keys and build with your own tools and accounts. Start with the [Quick start](#quick-start), then [Branding and customization](#branding-and-customization) and [Releasing](#releasing).

## Contents

- [Overview](#overview)
- [Screenshots](#screenshots)
- [Features](#features)
- [What the server needs](#what-the-server-needs)
- [Quick start](#quick-start)
- [Configuration](#configuration)
- [Sign-in](#sign-in)
- [Background location](#background-location)
- [Languages](#languages)
- [Branding and customization](#branding-and-customization)
- [Releasing](#releasing)
- [Development](#development)
- [Contributing](#contributing)
- [License](#license)

## Overview

Navigator is the app your drivers carry. Dispatchers plan and assign the work in Fleet-Ops, in the Fleetbase Console; drivers do it in Navigator: they go online, follow the day's route, work each order through your organization's own steps, capture proof, chat with dispatch and customers, and look after their vehicle.

One build serves a whole Fleetbase instance. Drivers sign in, and a driver who belongs to several organizations picks one. Operators also rebrand it and publish it as their own app, without forking it: everything a client build owns lives in one `brand/` folder.

It is built for the road: one-handed, outdoors in glare or at night, with signal that comes and goes. The next action is always in reach, identifiers are shown in full, and nothing a driver does offline is lost.

## Screenshots

From the seeded Navigator showcase, taken on an iPhone 16 Pro Max and an Android phone emulator. Every map draws the road route from the organization's routing engine.

**Starting the shift**

| Welcome | Sign-in | Home | Jobs | Today's route |
| :-: | :-: | :-: | :-: | :-: |
| <img src="https://fleetbase.io/images/screenshots/navigator-app/ios/navigator-app-welcome-details.webp" width="160" alt="The welcome screen, with Get started, sign-in for existing drivers, and Scan its QR code for a self-hosted server" /> | <img src="https://fleetbase.io/images/screenshots/navigator-app/ios/navigator-app-login-create.webp" width="160" alt="Sign-in by phone number, with a texted code" /> | <img src="https://fleetbase.io/images/screenshots/navigator-app/ios/navigator-app-home-screen.webp" width="160" alt="Home: the current order and the road route to the next waypoint" /> | <img src="https://fleetbase.io/images/screenshots/navigator-app/ios/navigator-app-orders-screen.webp" width="160" alt="Jobs: the current job, an offer nearby, and the next jobs today" /> | <img src="https://fleetbase.io/images/screenshots/navigator-app/ios/navigator-app-route-list.webp" width="160" alt="Today's waypoints in order, with Optimise and Add a waypoint" /> |

**Doing the work**

| Order | Trip | Items | Next step | Signature |
| :-: | :-: | :-: | :-: | :-: |
| <img src="https://fleetbase.io/images/screenshots/navigator-app/ios/navigator-app-order-screen.webp" width="160" alt="An order: the next step, the distance and time to the waypoint, and Mark Completed" /> | <img src="https://fleetbase.io/images/screenshots/navigator-app/ios/navigator-app-order-screen-route-details.webp" width="160" alt="The order's trip: five waypoints, done and still to go" /> | <img src="https://fleetbase.io/images/screenshots/navigator-app/ios/navigator-app-order-screen-customer-items-details.webp" width="160" alt="The order's items, with each one's waypoint and weight" /> | <img src="https://fleetbase.io/images/screenshots/navigator-app/ios/navigator-app-order-activity-update.webp" width="160" alt="Updating the order to the organization's next step, with a slide to confirm" /> | <img src="https://fleetbase.io/images/screenshots/navigator-app/ios/navigator-app-proof-create-signature.webp" width="160" alt="The customer's signature as proof of delivery" /> |

**Offers, chat and earnings**

| Offers | Incoming offer | Chats | Conversation | Earnings |
| :-: | :-: | :-: | :-: | :-: |
| <img src="https://fleetbase.io/images/screenshots/navigator-app/ios/navigator-app-offers-list.webp" width="160" alt="A job offered nearby on the map, with Accept and Decline" /> | <img src="https://fleetbase.io/images/screenshots/navigator-app/android/navigator-app-offer-dialog.webp" width="160" alt="An incoming offer over the map, with its countdown, the distance to the pickup and the trip" /> | <img src="https://fleetbase.io/images/screenshots/navigator-app/ios/navigator-app-chats-screen.webp" width="160" alt="Chats with dispatch, customers and other drivers" /> | <img src="https://fleetbase.io/images/screenshots/navigator-app/ios/navigator-app-chat-conversation-screen.webp" width="160" alt="A conversation with dispatch, with photos, read receipts and quick replies" /> | <img src="https://fleetbase.io/images/screenshots/navigator-app/ios/navigator-app-earnings-details.webp" width="160" alt="The week's earnings: pay, tips and cash held, by job" /> |

**The vehicle**

| Vehicle | Inspection | Fill-up | Report an issue | Issues |
| :-: | :-: | :-: | :-: | :-: |
| <img src="https://fleetbase.io/images/screenshots/navigator-app/ios/navigator-app-vehicle-details.webp" width="160" alt="The driver's vehicle: odometer, checks, issues, fuel, papers and trailer" /> | <img src="https://fleetbase.io/images/screenshots/navigator-app/ios/navigator-app-inspection-create.webp" width="160" alt="A pre-trip inspection: each check marked OK or Problem" /> | <img src="https://fleetbase.io/images/screenshots/navigator-app/ios/navigator-app-create-fuel-report-screen.webp" width="160" alt="Logging a fill-up: amount, litres, price per litre and odometer" /> | <img src="https://fleetbase.io/images/screenshots/navigator-app/ios/navigator-app-create-issue-screen.webp" width="160" alt="Reporting an issue: what it is about, the type, how urgent, and photos" /> | <img src="https://fleetbase.io/images/screenshots/navigator-app/ios/navigator-app-issues-list.webp" width="160" alt="The driver's issues, open, in progress and closed" /> |

**On Android**

| Home | Order | Incoming offer | Conversation | Vehicle |
| :-: | :-: | :-: | :-: | :-: |
| <img src="https://fleetbase.io/images/screenshots/navigator-app/android/navigator-app-home-screen.webp" width="160" alt="Home on Android" /> | <img src="https://fleetbase.io/images/screenshots/navigator-app/android/navigator-app-order-screen.webp" width="160" alt="An order on Android" /> | <img src="https://fleetbase.io/images/screenshots/navigator-app/android/navigator-app-offer-dialog.webp" width="160" alt="An incoming offer on Android" /> | <img src="https://fleetbase.io/images/screenshots/navigator-app/android/navigator-app-chat-conversation-screen.webp" width="160" alt="A conversation on Android" /> | <img src="https://fleetbase.io/images/screenshots/navigator-app/android/navigator-app-vehicle-details.webp" width="160" alt="The vehicle on Android" /> |

**Light appearance**

| Home | Jobs | Order | Offers | Me |
| :-: | :-: | :-: | :-: | :-: |
| <img src="https://fleetbase.io/images/screenshots/navigator-app/ios/navigator-app-home-screen-light.webp" width="160" alt="Home in the light appearance" /> | <img src="https://fleetbase.io/images/screenshots/navigator-app/ios/navigator-app-orders-screen-light.webp" width="160" alt="Jobs in the light appearance" /> | <img src="https://fleetbase.io/images/screenshots/navigator-app/ios/navigator-app-order-screen-light.webp" width="160" alt="An order in the light appearance" /> | <img src="https://fleetbase.io/images/screenshots/navigator-app/ios/navigator-app-offers-list-light.webp" width="160" alt="A job offered nearby in the light appearance" /> | <img src="https://fleetbase.io/images/screenshots/navigator-app/ios/navigator-app-account-screen-light.webp" width="160" alt="The driver's account in the light appearance" /> |

## Features

**The day**
- A Home screen that follows the shift: going online, the vehicle check, the next waypoint with its map, how the day is going, and anything that needs attention.
- Jobs: today's route and loose orders together, with upcoming and past work, search, and the road route on the map.
- Shifts and hours, breaks, and an end-of-day summary.

**Doing the work**
- Navigate with the driver's own maps app (Apple Maps, Google Maps, Waze or Uber), with a remembered default.
- Arrive automatically by geofence or by hand, then your organization's own steps for that order type, including a choice of next step.
- Proof per step: photo, signature, or scan with multi-scan against the expected items.
- Cash on delivery, and failed deliveries with a reason, evidence and the outcome.
- Re-optimizing the rest of the route, with a before and after; adding a waypoint (a place, a depot, a fuel or break stop, or a pin on the map).
- Drivers can create orders where the organization allows it.

**Offers**
- Ad-hoc orders arrive as offers with a countdown, in the app, as a push or on the lock screen, with the route on a map. Accepted offers join the driver's work.
- A Live Activity on iPhone for the job in progress.

**Chat**
- One-to-one and group chats with dispatch, customers and other drivers, tied to orders where they belong.
- Photos, files and voice messages, quick replies, read state and unread counts.

**Vehicle and paperwork**
- The assigned vehicle and trailers, inspections with defects, photos and a signature, and vehicle papers.
- Fuel log with receipt reading, and issue reports that can raise a work order.
- Documents the organization asks drivers for.

**Money**
- Earnings with each job's pay worked out line by line, cash hand-ins and the driver's float, where the organization turns them on.

**Always**
- Works offline: actions taken without signal are queued, shown and sent when the phone is back online; anything that fails can be retried on its own.
- Four themes: dark, light, sunlight (high contrast) and night (for driving).
- Notifications, devices and sessions, help with diagnostics, account deletion.

## What the server needs

- **Fleetbase v0.9.0 or later**, which brings **Fleet-Ops v0.7.4** and **core-api v2.0.6**. Older servers lack the endpoints the app's screens use.
- **The instance's platform token**, from the instance's admin settings. It only opens the sign-in routes; after sign-in the app works as the driver. An organization's API key works instead, for a build tied to one organization or an older server.
- **Drivers** in Fleet-Ops with a phone number or an email and password, and ideally a vehicle.
- **Ledger v0.1.1** for the cash desk (cash hand-ins and floats), and **VROOM** (or Fleetbase Hosted Routing) for route optimization, if you use them.

## Quick start

You need Node 20.19.4 or later, Yarn, Ruby with Bundler, Xcode for iOS and Android Studio for Android ([React Native environment setup](https://reactnative.dev/docs/set-up-your-environment)).

```bash
git clone git@github.com:fleetbase/navigator-app.git
```

```bash
cd navigator-app && yarn install
```

```bash
cp .env.example .env
```

Fill in `.env` (see [Configuration](#configuration)), then install the iOS pods and run the app:

```bash
yarn pod:install
```

```bash
yarn ios
```

```bash
yarn android
```

```bash
yarn web
```

The web build shows the app as a phone-width column in the browser; [docs/web.md](docs/web.md) covers production builds and what a browser can't do.

## Configuration

Debug builds read `.env`; release builds (TestFlight, App Store, Google Play) read `.env.prod`. Every key in these files is compiled into the app, so keep signing passwords and store keys out of them.

| Key | What it's for |
| --- | --- |
| `APP_NAME`, `APP_IDENTIFIER`, `APP_LINK_PREFIX` | The app's name, bundle id / package name, and its link scheme. |
| `NAVIGATOR_V3` | `true` builds this app. `false` builds the old v2 app, kept for existing client builds. |
| `FLEETBASE_HOST` | Your Fleetbase API, for example `https://api.fleetbase.io`. |
| `FLEETBASE_PLATFORM_TOKEN` | The instance's platform token, for sign-in. |
| `FLEETBASE_KEY` | An organization's API key: the fallback when there is no platform token. |
| `SOCKETCLUSTER_HOST`, `_PORT`, `_SECURE`, `_PATH` | Live updates from the server. |
| `GOOGLE_MAPS_API_KEY` | Google Maps on Android. |
| `DEFAULT_COORDINATES` | Where the map opens before the phone has a location. |
| `TRANSISTORSOFT_LICENSE_KEY_IOS`, `_ANDROID` | The background location licence, per platform. See [Background location](#background-location). |
| `SENTRY_DSN` | Crash reporting. Off when empty; reports carry no names, phones, emails or request bodies. |
| `ANDROID_VERSION_CODE`, `ANDROID_VERSION_NAME` | Android's version, for builds made outside the release workflow. |

Self-hosted operators can also connect drivers to their instance without a special build: the instance shows a QR code, and the driver scans it from the sign-in screen.

**Android release signing** reads the upload keystore from `android/local.properties`, Gradle properties or the environment, never from `.env`: `ANDROID_NAVIGATOR_APP_UPLOAD_STORE_FILE`, `_STORE_PASSWORD`, `_KEY_ALIAS` and `_KEY_PASSWORD`. Android Studio's **Generate Signed App Bundle** works too.

## Sign-in

- **Phone number** with a texted six-digit code. The server falls back to email if the text can't be sent, and the app says which it used.
- **Email and password**, with forgot and reset password by code.
- **QR code** from a self-hosted instance, which connects the app to that server.

A driver in several organizations chooses one after signing in, and can switch later from Me.

## Background location

Navigator shares the driver's location only while they are online, including when the app is in the background, using Transistor Software's [react-native-background-geolocation](https://www.transistorsoft.com/shop/products/react-native-background-geolocation). Debug builds run without a licence. Release builds need one per platform, bought from Transistor Software for your bundle id and package name, in `TRANSISTORSOFT_LICENSE_KEY_IOS` and `TRANSISTORSOFT_LICENSE_KEY_ANDROID`.

## Languages

English, Spanish, French, German, Arabic, Mongolian and Simplified Chinese. The app follows the phone's language, and drivers can choose another in Settings (and, on iPhone, in iOS Settings). Arabic lays out right to left. Each language is one file in [`translations/`](translations); a client build can add or replace copy in `brand/translations/<locale>.json`.

## Branding and customization

Everything a client build owns sits in a `brand/` folder that this repository never ships, so pulling a new release never touches a client's files.

- **Branding** (`brand/navigator.brand.ts`): name, colours per theme, which themes drivers can pick, fonts, tabs, links, features and order statuses. See [docs/branding.md](docs/branding.md).
- **Screens and components** (`brand/navigator.extensions.ts`): replace a screen or a component, or add routes, tabs and menu entries. See [docs/extensibility.md](docs/extensibility.md).
- **Assets**: `brand/app-icon.png`, `brand/splash-screen.png` and `brand/logo.png`, turned into every size by `yarn generate:app-icon` and `yarn generate:launch-screen`.

[docs/client-builds.md](docs/client-builds.md) covers setting up a client repository and upgrading it. To have it done for you, with store listings and submission handled, use [Fleetbase AppHelm](https://apphelm.fleetbase.io/sign-up?app=navigator&utm_source=github&utm_medium=readme&utm_campaign=launch&utm_content=navigator-app).

## Releasing

Merging a `release/vX.Y.Z` branch into `main` tags the version and publishes its GitHub release from [`RELEASE.md`](RELEASE.md). The tag then runs the [Store Release](.github/workflows/store-release.yml) workflow:

- **iOS**: archived, signed and uploaded to TestFlight, then added to Internal Testers.
- **Android**: built, signed and released on the Google Play internal track.

Build numbers come from the stores, one past the highest already uploaded, so the project never needs editing for a release. Run the workflow by hand to rebuild a tag or to choose the platform, the TestFlight group or the Play track. Its header lists the secrets it needs.

## Development

```bash
yarn test
```

```bash
yarn typecheck
```

```bash
yarn lint
```

- The app is in [`src/v3`](src/v3): React Native 0.86 with the New Architecture, Tamagui for the UI, and i18n-js for copy.
- Use `yarn brand:link` (and restart Metro) after adding or removing a file in `brand/`.
- `yarn pod:reset` rebuilds the iOS pods from scratch.

## Contributing

Issues and pull requests are welcome. For anything larger than a fix, open an issue or ask on [Discord](https://discord.gg/V7RVWRQ2Wm) first so we can agree on the approach. Pull requests run the tests, the web build and both native builds.

## License

[AGPL-3.0](LICENSE.md). Fleetbase is open source; for a commercial licence, contact [hello@fleetbase.io](mailto:hello@fleetbase.io).
