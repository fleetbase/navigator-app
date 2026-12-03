> v3.0.2 ~ "Ready for branded builds"

---

## Highlights

- **A build's own push app.** A build that sets `FLEETBASE_PUSH_APP` (a push app's key from Fleet-Ops) registers its devices with it, so its pushes go out with that app's own APNs and Firebase settings instead of the server's. This is what a customer's own branded Navigator needs on Fleetbase Cloud. Without it, nothing changes.
- **Permission prompts in the build's own name.** The camera, location, microphone, motion and photo prompts on iPhone say the app's name rather than "Navigator", and explain plainly that location is shared with dispatch while the driver is online.

---

## Upgrading

- Optional: set `FLEETBASE_PUSH_APP` in a branded build's env to send its pushes through its own push app (Fleet-Ops → Settings → Push Apps).
- Google Play asks every app that uses background location for a declaration in Play Console (App content → Sensitive permissions), with a short video of the feature. A branded build needs its own.

---

## Need help?
- [GitHub Discussions](https://github.com/fleetbase/fleetbase/discussions)
- [Discord](https://discord.gg/HnTqQ6zAVn)
