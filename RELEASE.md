> v3.0.4 ~ "Licensed tracking"

---

## Highlights

- **Background location is licensed again on Android and iOS.** The app moves to react-native-background-geolocation 5.1.1, the version Fleetbase's Transistorsoft licence is issued for. Android release builds no longer show "LICENSE VALIDATION FAILURE", and tracking runs without the evaluation limits.
- **The native location SDK is pinned** to builds the licence covers: tslocationmanager 4.1.3 on Android and TSLocationManager 4.1.7 on iOS. The plugin asks for these by range, and newer builds fail the licence's build-date check.
- Tracking itself works as before: positions while the driver is online, with the app in the background or closed, and after a reboot, with the same upload to the driver's track endpoint.

---

## Upgrading

- Release builds need a version 5 licence key **on both platforms**: `TRANSISTORSOFT_LICENSE_KEY_ANDROID` and `TRANSISTORSOFT_LICENSE_KEY_IOS`. Each key is issued for one OS and the app's bundle id (Transistorsoft dashboard, "New" tab). Version 4 keys are rejected. Debug builds run without one.
- A branded build with a different bundle id needs its own pair of keys.
- iOS: run `pod install` after updating.

---

## Need help?
- [GitHub Discussions](https://github.com/fleetbase/fleetbase/discussions)
- [Discord](https://discord.gg/HnTqQ6zAVn)
