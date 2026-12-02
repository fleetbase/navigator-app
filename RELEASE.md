> v3.0.0 ~ "Navigator, redesigned"

---

## Highlights

- **A new driver app.** Navigator is rebuilt around the driver's day: a Home screen that adapts to before, during and after a shift; Jobs with today's route and loose orders together; Chat; and Me. Geist type, four themes (dark, light, sunlight, night) and white-label branding throughout.
- **The whole delivery in a few taps.** Navigate with the driver's own maps app, arrive, then the organization's own steps with proof (photo, signature, scan with multi-scan), cash on delivery, failed deliveries with reasons and evidence, and the hand-over to the next waypoint.
- **Routes.** Today's manifest with waypoints in order, adding a waypoint (a place, a depot, a fuel or break stop, or a pin on the map), re-optimisation with a before/after, and the road route on the map.
- **Drivers create orders**, where the organization allows it: waypoints from search or the map, items, and the customer from the organization's contacts and vendors, with a customer per waypoint.
- **Offers.** Ad-hoc orders arrive as offers with a countdown, from the app, a push or the lock screen.
- **Chat that works like a chat app**: photos, files, voice messages, quick replies, read state, threads tied to orders.
- **Vehicle**: inspections with defects, photos and signature, fuel log, issues, vehicle papers.
- **Money**: earnings with each job's pay worked out line by line, cash hand-ins and the driver's float.
- **Shifts and hours**, documents, notifications, devices, account deletion.
- **Works offline.** Actions taken without signal are queued, shown and sent when the phone is back online.
- **Sign in** by phone with a texted code, by email and password, or with an instance's QR code for self-hosted servers. The new app icon and launch screen.

---

## Upgrading

- Needs a Fleetbase server with **fleetbase/fleetops v0.7.4** and **fleetbase/core-api v2.0.6** (Fleetbase v0.9.0). Older servers lack the endpoints the new screens use.
- The redesign ships when the build sets `NAVIGATOR_V3=true` (the release env does). Without it the v2 app is built, unchanged.
- From v2.0.12: Android release signing secrets are read from `android/local.properties`, CI environment variables or Gradle properties, not `.env`. Facebook login is gone.
