# Route optimisation: implementation plan

Status: draft for decision · 2026-12-01
Scope: the Jobs → Route (manifest) view in Navigator v3; FleetOps server and console; the VROOM and Valhalla extensions.

## Where we start

- **What already exists.** FleetOps has `manifests` and `manifest_stops`, a driver optimise endpoint (`POST v1/manifests/{id}/optimize`), and an optimise preview screen in the app (`OptimisePreviewScreen`).
- **The driver optimise is weak:**
  - It is a straight-line nearest-neighbour walk that writes the result at once.
  - It ignores pickup-before-drop-off, time windows and the waypoint the driver is standing at.
  - It never recomputes legs, ETAs or totals.
- **Manifests are rare.** Only the console Orchestrator creates them, with one stop per order (at the drop-off). Most drivers have no manifest, so Jobs → Route falls back to listing orders one after another.
- **Nothing is live.** There is no revision, no change history and no live update when dispatch changes a route, and the console has no screen for a manifest's stops.
- **Already fixed in this round:**
  - Driver tokens can no longer run or commit the Orchestrator.
  - Driver tokens can no longer rewrite an order's waypoints through `PUT v1/orders/{id}`.
  - Every v1 route has a driver rule (`RestrictDriverToken`).

## Decisions (recommended defaults; confirm or change)

| # | Question | Recommendation |
|---|---|---|
| 1 | Should every driver-day have a manifest? | **Yes, built automatically** when an order is assigned or dispatched to a driver, and lazily on `GET drivers/{id}/manifests?ensure=today`. The Orchestrator still builds manifests in bulk. |
| 2 | Do driver changes apply at once, or does dispatch approve them? | **At once by default.** An organisation setting `driverRouteChangesNeedApproval` holds them as proposals instead. |
| 3 | Can drivers add waypoints to customers' orders? | **No.** Drivers add only standalone stops (fuel, break, depot, other). Adding to an order is a separate setting, off by default, and goes through dispatch approval. |
| 4 | Which solver is used when VROOM isn't configured? | **A built-in solver on a road matrix:** cheapest insertion plus 2-opt/or-opt under precedence. The matrix comes from Valhalla, OSRM or Google; straight line is the last resort, and is labelled as such. |
| 5 | Which waypoints are locked? | **The arrived or current waypoint is always locked.** Drivers may pin a waypoint ("do this one next"); dispatch may lock any waypoint. |
| 6 | Today only, or future days too? | **Today only for drivers.** Dispatch can optimise any day from the console. |

## Phases

Each phase ships on its own and leaves the app working.

### Phase 0: one stop per waypoint, a manifest every day (foundation) · L

Server (fleetops):
- **Migration:**
  - `manifests`: add `revision` (int), `optimized_at`, `optimized_by`.
  - `manifest_stops`:
    - make `order_uuid` nullable;
    - add `kind` (order_point, fuel, break, depot, custom), `role` (pickup, waypoint, dropoff, return), `locked`, `added_by` (driver, dispatch, orchestrator), `label` and `planned_duration_s`.
  - New `manifest_events` table: who, source, before and after, distance and time difference.
- **New `ManifestBuilder` service.** An order produces stops for its pickup, each waypoint and its drop-off or return, in `waypoints.order`, with `waypoint_uuid` and `role` filled in.
  - The Orchestrator commit uses it, and the VROOM mapping keeps `pickup` steps.
  - Observers on order assign, dispatch, unassign and cancel append or remove the order's pending stops on the driver's open manifest for the day.
- **Lifecycle:**
  - The manifest becomes `active` when the driver goes online or opens it, `in_progress` on the first arrival, and `completed` when every stop is done or skipped.
  - Completing a waypoint in the order flow completes its stop, and the other way round, so there is one rule in both directions.
- **Backfill:** existing drop-off-only manifests are rebuilt for open days. Past days are left read-only.

App:
- Jobs → Route always reads the manifest. `fromOrders` stays only as an offline and old-server fallback.
- `fromManifest` handles stops that have no order (kind and label).

### Phase 1: "Optimise my route", with preview and accept · L

Server:
- **`ManifestSequencer`** with two engines:
  - **VROOM**, when the organisation has it. Each order is modelled as shipments, so pickup comes before later points. Because VROOM can't chain more than two points, multi-waypoint orders are checked after solving.
  - **The built-in solver.** It takes a duration matrix from the routing engine resolver and is capped at about 50 stops. The time limit is about 5 seconds.
- **Constraints:**
  - Done and skipped stops stay at the front.
  - Locked and arrived stops stay where they are.
  - Each order keeps its own point order.
  - Waypoint time windows apply, falling back to the order's window. Service time is counted.
  - The driver's shift end and return to depot apply.
- **Endpoints:**
  - `POST v1/manifests/{id}/optimize?dry_run=1`, sending `{latitude, longitude, objective}`, returns:
    - `{revision, proposal_token, engine, fallback_reason?, before{distance_m,duration_s,finish_at}, after{…}, stops[{id, from_sequence, to_sequence, eta, window_ok}], violations[], unassignable[]}`
    - Before and after are measured on roads, using `ManifestRouteService` with an explicit stop order.
  - `POST v1/manifests/{id}/sequence`, sending `{stop_ids[], revision, source: optimise|manual, proposal_token?}`:
    - answers 409 if the revision changed;
    - recomputes legs, ETAs and totals;
    - writes a `manifest_events` row and bumps `revision`.
  - The old `optimize` without `dry_run` stays for older apps, but now locks the arrived stop and recomputes legs.
- **Settings:** `allowDriverOptimise` in NavigatorSettings, with a console toggle.
- **RestrictDriverToken:** both endpoints are limited to the driver's own manifest.
- **Postman:** entries for both endpoints.

App:
- `OptimisePreviewScreen` shows the server's proposal:
  - road distance and time before and after, and the finish time;
  - which waypoints moved;
  - time-window warnings and locked badges;
  - "Use this route" and "Keep mine".
- With no signal, the on-phone preview stays, labelled "straight-line estimate". Applying it waits for signal.

### Phase 2: drag to reorder, and pin · M

App:
- A long-press drag list on Jobs → Route, built with gesture-handler and reanimated.
- Only pending waypoints move. Done, current and locked waypoints are pinned.
- **Precedence is checked as the driver drops a waypoint.** A drop that breaks it shows "Pickup must come before drop-off" and snaps back.
- **On drop, the change is saved:**
  - It calls `sequence` with `source: 'manual'`. The response brings the new ETAs.
  - Offline, the change is queued with its revision.
  - A 409 refetches the route and shows "Dispatch changed your route".
- "Do this one next" pins a waypoint: `PATCH manifest-stops/{id} {locked}`.

Server: `allowDriverReorder` setting; `locked` accepted on the driver's stop PATCH.

### Phase 3: add and remove stops · M

Server:
- `POST v1/manifests/{id}/stops`, sending `{kind, place | latitude/longitude, label, planned_duration_s, after_stop_id?}`.
- `DELETE v1/manifest-stops/{id}`: only pending stops the driver added themselves.
- `allowDriverAddStops` setting.
- `allowDriverAddOrderWaypoints`: off by default. When it is on, an added order waypoint becomes a proposal dispatch must approve.

App:
- An "Add a stop" sheet: fuel, break, depot or other, chosen by place search or the current position. It is offered where the new stop fits best.
- Swiping removes the driver's own stops. Order waypoints keep "Can't deliver" or skip with a reason.
- Fuel and break stops link to the fuel and break features already built.

### Phase 4: dispatch sees, approves and overrides · L

Server:
- A `ManifestChanged` broadcast on `driver.{id}` and `company.{id}`: `{manifest_id, revision, reason, by, moved_count}`. A push goes out when the app is in the background.
- A dispatch notification "Driver changed route", which also lands in the notifications inbox.
- With `driverRouteChangesNeedApproval` on, the driver's sequence is stored as a proposal. Dispatch accepts or rejects it, and the driver is told.

Console (fleetops addon):
- A manifest panel listing the stops in order, with:
  - drag to reorder and lock or unlock;
  - "Re-optimise" with the organisation's engine;
  - the change history from `manifest_events`;
  - a one-click revert of a driver change.
- The empty Operations → Routes map lists the day's manifests, with their routes drawn on the map.
- Settings toggles for every flag above.

App:
- `manifest.changed` is added to `realtime/events.ts` and `applyEvent.ts`.
- The route refetches and a banner says "Dispatch reordered your route · 3 waypoints moved".
- An open preview or drag is replaced by the new order.

## Order of work and size

1. Phase 0: server first, then the app reading. This is the biggest risk, because it changes stored data. **L**
2. Phase 1: the sequencer and endpoints, then the preview screen. **L**
3. Phase 2: **M**
4. Phase 3: **M**
5. Phase 4: the console is the largest part. **L**

Phases 2 and 3 can run in parallel once Phase 1 has landed. The Phase 4 broadcast can start alongside Phase 1, because the event is small.

## Risks

- **Changing stored manifests (Phase 0):** backfill open days only, and leave the old manifest optimise path working until the app is updated.
- **Two lifecycles:** order activity and stop status must sync in one place, `ManifestStopSync`, which is called from both sides.
- **VROOM and orders with three or more points:** validate after solving, and fall back to the built-in solver for those orders.
- **Matrix cost and speed on a tap:** cap the number of stops, and cache matrices per manifest revision. Google is used only when the organisation chose it.
- **The driver and dispatch editing at once:** the revision number plus a 409, including reorders queued offline.
