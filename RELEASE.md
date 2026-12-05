> v3.0.6 ~ "Maps framed above the sheet"

---

## Fixed

- **Maps frame the route in the part you can see.** On iPhone, the Home map could zoom out to a whole region with the route squashed into a cluster of pins: Apple's map fitted the route inside layout margins that left only a thin band above the sheet, and it fits any region inside the phone's safe area rather than the whole map. The maps behind a sheet or card (Home, an order, offers, the Jobs map and re-optimising) now work out the region themselves on iOS, measured against where the map actually draws it, so the route fills the band between the top chips and the sheet. Apple's Legal label stays above the sheet. Android, where Google's map handles this itself, is unchanged.
- **On the web, maps no longer put the route behind the sheet.** The web map now takes `mapPadding` as Google's map does, so fits and centres land in the visible part. This is what AppHelm's preview and store screenshots show.

---

## Need help?
- [GitHub Discussions](https://github.com/fleetbase/fleetbase/discussions)
- [Discord](https://discord.gg/HnTqQ6zAVn)
