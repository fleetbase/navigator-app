> v3.0.10 ~ "Maps that frame the work"

---

## Fixed

- **Android maps frame the route.** Home, Jobs, order screens, order cards and routes now place the waypoints in the part of the map the sheet and buttons leave clear. Before, they could land zoomed out over a whole region, with the waypoints off the edge. A fit asked for before Google's map was ready, which Android ignored, now waits for it.
- **A driver far from the work no longer shrinks the map.** When the phone is more than 150 km from every waypoint in view (another city, or abroad), the map frames the waypoints. The line towards the driver still runs off the edge.
- **Light mode shadows are soft, on iPhone and Android.** Shadows were tuned for the dark page and used as they were on light, and the floating chips, map badges and cards were also given a shadow at full strength whatever the design asked for. On light they are now about a third as strong, and the page and raised greys are lighter.
- **Sunlight looks finished.** Edges are slate rather than black, so a card inside a sheet no longer shows two black lines side by side. The page is a faint grey, so white cards stand out, and nothing casts a shadow. Contrast is still well above what direct sun needs.
- **The Android tab bar is solid.** Text scrolling under it no longer shows through.

## Security

- **Release builds no longer write the driver's sign-in token to the phone's log.** The location service's start-up state, which included the request headers, was logged, and so was the token when a driver switched organisation. Both logs are gone, and release builds no longer print routine log lines at all. Warnings and errors still print.

---

## Need help?
- [GitHub Discussions](https://github.com/fleetbase/fleetbase/discussions)
- [Discord](https://discord.gg/HnTqQ6zAVn)
