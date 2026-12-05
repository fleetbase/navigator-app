# Screenshot flows

[Maestro](https://maestro.mobile.dev) flows that capture the app's screens on the iOS Simulator and the Android Emulator. Fleetbase's screenshot pipeline ([fleetbase/showcase](https://github.com/fleetbase/showcase), `navigator-app-screenshots.yml`) runs them against seeded demo data and proposes the images that changed to fleetbase.io. They live here so they change together with the screens they walk through.

The data is a driver's day in Singapore, seeded by showcase's `./scripts/seed.sh navigator`: two drops done this morning, an order on the way with its current waypoint, two more this afternoon, one tomorrow, a job on offer nearby, a chat with dispatch, fuel reports, issues, a pre-trip inspection and a pay plan that shows earnings. The flows only look at it. Nothing they do reaches the server: the next step is taken only as far as the signature it asks for, which is closed unsigned, and the new fuel report, issue and inspection are not sent. So they can run again, in the other appearance, against the same day.

| Flow | Screens |
| --- | --- |
| `01-sign-in.yaml` | welcome, sign-in by phone, sign-in by email and password, home with the next waypoint |
| `02-jobs.yaml` | orders, today's route, the order and its trip and items, its activity, change destination, the next step, the signature, offers |
| `03-chat.yaml` | chats, the conversation with dispatch |
| `04-vehicle.yaml` | me, profile, my vehicle, its inspections, the checklist, a failed check's result |
| `05-reports.yaml` | fuel reports, one report, a new one; issues, one issue, a new one |
| `06-account.yaml` | earnings, settings |

`01-sign-in.yaml` starts the app from a clean state (`common/launch.yaml`) and signs out a driver the device kept. The others carry on from where the previous flow left the app, so run them in order.

The driver signs in with his email and password, not a texted code: the phone screen is captured, then its password option. The password is made for each run and set by showcase's `scripts/mobile/navigator-fixtures.sh`.

## Running locally

1. Seed a Fleetbase with showcase's `./scripts/seed.sh organization`, `./scripts/seed.sh developers` and `./scripts/seed.sh navigator`, then run `NAVIGATOR_DRIVER_PASSWORD=<a password> ./scripts/mobile/navigator-fixtures.sh` for the driver's password and the ids below (in `.navigator-fixtures.json`).
2. Build a Release app (the JS must be bundled) with `NAVIGATOR_V3=true`, `FLEETBASE_HOST` and `FLEETBASE_KEY` in its env file, and install it on a booted simulator or emulator. Set the appearance there (`xcrun simctl ui booted appearance dark`, `adb shell cmd uimode night yes`); the app follows it.
3. Run the flows in order:

```bash
maestro test .maestro/screenshots/01-sign-in.yaml \
    -e APP_ID=io.fleetbase.navigator -e SHOT_SUFFIX= -e LATITUDE=1.29902 -e LONGITUDE=103.86512 \
    -e DRIVER_EMAIL=hafiz.rahman@demo.fleetbase.io -e DRIVER_PASSWORD=<the password> \
    -e ROUTE_ORDER=<order_…> -e OFFER_ORDER=<order_…> -e DISPATCH_CHAT=<chat_…> \
    -e FUEL_REPORT=<fuel_report_…> -e ISSUE=<issue_…> -e INSPECTION_FORM=<…>
```

showcase's `scripts/mobile/navigator-capture.sh` does all of it, for both appearances, with its own env file (`.env.showcase`, through `ENVFILE`) so the app's `.env` is left alone.

Screenshots are written to the working directory as `<shot>.png`. Names the v2 screenshots on fleetbase.io already use are kept for the same screen (`navigator-app-order-screen`, `navigator-app-chats-screen`); screens new in v3 are named by showcase's rule (`<area>-<subject>-<view>[-qualifier]`, e.g. `navigator-app-route-list`). Pass `-e SHOT_SUFFIX=-light` for the light appearance.

## Variables

Pass every one with `-e`. The flows declare no defaults, because a flow's own `env` takes precedence over the command line.

| Name | Example | Purpose |
| --- | --- | --- |
| `APP_ID` | `io.fleetbase.navigator` | Bundle id / application id |
| `SHOT_SUFFIX` | empty | Appended to every file name, e.g. `-light` |
| `LATITUDE`, `LONGITUDE` | Kallang | Where the driver is: between his second and third waypoints, near the offer |
| `DRIVER_EMAIL` | `hafiz.rahman@demo.fleetbase.io` | The seeded driver |
| `DRIVER_PASSWORD` | none | The password `navigator-fixtures.sh` set for this run |
| `ROUTE_ORDER` | `order_…` | The order on the way, whose waypoints make today's route |
| `OFFER_ORDER` | `order_…` | The unassigned job offered to the driver |
| `DISPATCH_CHAT` | `chat_…` | The chat with dispatch |
| `FUEL_REPORT` | `fuel_report_…` | Today's fuel report |
| `ISSUE` | `issue_…` | The open tyre issue |
| `INSPECTION_FORM` | `…` | The pre-trip inspection form |
| `INSPECTION_FAILED` | `…` | The failed pre-trip check from earlier in the week, whose result is captured |

## Selectors

Flows select by `testID` only, never by text, so copy and language changes don't break them. Ids are kebab-case: `welcome-sign-in`, `otp-use-password`, `tab-Orders`, `order-<public id>`, `advance-activity`, `fuel-add`. When a screen changes, keep its ids, or update the flow in the same pull request.
