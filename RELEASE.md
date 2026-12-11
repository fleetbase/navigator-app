> v3.0.9 ~ "Navigate on Android"

---

## Fixed

- **Navigate to a waypoint finds Google Maps, Waze and Uber on Android.** The app looked for Google Maps with an address only the iPhone app answers to, so on Android it was never found and the browser opened instead; it now opens Google Maps' own driving navigation. Android 11 and later are also told about Google Maps, Waze and Uber by name, so an installed app is always seen.
- **Android no longer offers Apple Maps.** It was listed (as not installed) and was the default navigation app; Google Maps is now the default on Android, and phones that had saved Apple Maps move to Google Maps.

## For operators building Navigator

- **Android maps need a working Google Maps key.** iPhones draw Apple's map; Android draws Google's, which needs `GOOGLE_MAPS_API_KEY` in the build's env file. A key that is invalid, on a project without billing, without the Maps SDK for Android enabled, or restricted to Android apps that do not list the app's package and the **Play App Signing** SHA-1 (as well as the upload key's), shows the Google logo and the route over a blank map. If `adb logcat` shows `Authorization failure`, it prints the package and SHA-1 the key needs to allow.

---

## Need help?
- [GitHub Discussions](https://github.com/fleetbase/fleetbase/discussions)
- [Discord](https://discord.gg/HnTqQ6zAVn)
