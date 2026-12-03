> v3.0.1 ~ "Straight to testers"

---

## Highlights

- **Every version tag goes to testers.** A new Store Release workflow builds the release app on each `v*` tag and sends iOS to TestFlight (Internal Testers) and Android to the Google Play internal track. Run it by hand to rebuild a tag, or to choose the platform, the TestFlight group or the Play track.
- **Build numbers come from the stores**: one past the highest build App Store Connect has for the version, and one past the highest version code on Google Play, so the project never needs editing for a release.
- **Signing looks after itself**: the workflow registers the Live Activity extension's bundle id if needed and reuses, or creates, App Store profiles for the distribution certificate it is given.
- **Android Studio's Generate Signed Bundle works again** with the release signing check.

---

## Upgrading

- The workflow needs these repository secrets: `NAVIGATOR_ENV_PROD` (the whole `.env.prod`), `ASC_KEY_ID`, `ASC_ISSUER_ID`, `ASC_KEY_P8`, `IOS_DISTRIBUTION_P12_BASE64`, `IOS_DISTRIBUTION_P12_PASSWORD`, `ANDROID_UPLOAD_KEYSTORE_BASE64`, `ANDROID_UPLOAD_STORE_PASSWORD`, `ANDROID_UPLOAD_KEY_ALIAS`, `ANDROID_UPLOAD_KEY_PASSWORD`, `PLAY_SERVICE_ACCOUNT_JSON` and `GOOGLE_SERVICES_JSON`. `SENTRY_AUTH_TOKEN` and `SENTRY_ORG` are optional.
- Needs a Fleetbase server with **fleetbase/fleetops v0.7.4** and **fleetbase/core-api v2.0.6** (Fleetbase v0.9.0), as v3.0.0 does.

---

## Need help?
- [GitHub Discussions](https://github.com/fleetbase/fleetbase/discussions)
- [Discord](https://discord.gg/HnTqQ6zAVn)
