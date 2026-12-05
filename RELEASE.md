> v3.0.5 ~ "Hosted preview"

---

## Highlights

- **A hosted preview of Navigator for the web.** A web build made with `NAVIGATOR_PREVIEW=true` opens signed in as a sample driver and answers every API call from sample data recorded from the Navigator showcase, so it needs no server and reaches no real drivers or orders. Dates in the sample move to the day it is opened. AppHelm uses it for its live Navigator preview and to take Navigator's store screenshots.
- The page hosting the preview can brand it: `window.__NAVIGATOR_PREVIEW__ = { branding, logo }` is layered over the build's brand file, with the same contrast checks.
- Builds without the flag, including every native build, behave exactly as before.
- **The web build signs in again.** Since v3.0.4 its stand-in for the background location SDK lacked SDK 5's names (`DesiredAccuracy`, `onHeartbeat`, `deviceSettings`) and the grouped config, so the web app crashed straight after sign-in. It now takes both, and posts positions to the driver's track endpoint as before.
- On the web, buttons carry their test ID as the element's `id`, so browser tests and the preview's screenshots can find them.

---

## Upgrading

- Nothing to change for native builds or the regular web build.
- To refresh the sample, run fleetbase/showcase `scripts/mobile/navigator-record-sample.mjs` against a seeded stack; it writes `src/v3/preview/sample-data.json`.

---

## Need help?
- [GitHub Discussions](https://github.com/fleetbase/fleetbase/discussions)
- [Discord](https://discord.gg/HnTqQ6zAVn)
