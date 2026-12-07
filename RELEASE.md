> v3.0.7 ~ "No more crashes mid-shift"

---

## Fixed

- **The app no longer crashes on iPhone while it animates.** TestFlight testers saw Navigator close by itself, sometimes after a few seconds and sometimes after an hour. The cause was a race in React Native 0.86.0: Reanimated updates an animated view on the main thread while the JavaScript thread updates the same view's props, and the main thread could read props that had just been freed (`EXC_BAD_ACCESS` in `folly::dynamic::hash` under `ShadowNode::clone`, software-mansion/react-native-reanimated#7666). React Native 0.86.2 put a lock around those props. Navigator now uses React Native 0.86.3, which also fixes a use-after-free in event dispatch, along with Hermes 250829098.0.17.
- **The app no longer closes when the map frames waypoints far apart.** v3.0.6 works out the Home and order maps' view itself; for a driver far from their waypoints (in one city, the day's orders in another country) that view could come to more than the whole globe, and Apple's map closes the app when asked to show it (`-[MKMapView setRegion:animated:]`, "Invalid Region"). A view the map would refuse is no longer asked for; the map frames those points its own way instead.
- **The app no longer freezes and is closed by iOS as it starts tracking.** Opening (or being woken in the background) with no position saved yet, the app started location tracking and asked for the current position at the same moment. The location SDK sets itself up on the main thread for one and on another thread for the other, and each waited for the other until iOS ended the app (`0x8BADF00D`). The location SDK is now asked one thing at a time.
- **The welcome screen shows the new app icon.** Before sign-in it still drew the earlier mark (a flat blue tile); it now draws the "Moonlit" icon the app has on the home screen, its lane in the build's own colour.

---

## Need help?
- [GitHub Discussions](https://github.com/fleetbase/fleetbase/discussions)
- [Discord](https://discord.gg/HnTqQ6zAVn)
