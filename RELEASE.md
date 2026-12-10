> v3.0.8 ~ "Sign in from anywhere"

---

## Fixed

- **Choosing a country for a phone number works, wherever the driver is.** The country code list would not scroll, had no search, and in dark mode its country names were black on dark grey, so drivers outside the default country could not sign in. It is now its own screen (a sheet that swipes down on iPhone, full screen on Android): search sits at the top and finds a country by its name in English, in its own language or in the app's, by the names people use ("UK", "USA", "UAE"), by its two-letter code, or by its calling code with or without the `+`, ignoring accents. The phone's own country and the current choice come first, every row shows the flag, name, local name and code in the theme's colours, and the chosen country is ticked.
- **A pasted number picks the country its code usually means.** `+44` is the United Kingdom, not Guernsey, and `+1` the United States, not Canada; a country chosen by hand is still kept.

---

## Need help?
- [GitHub Discussions](https://github.com/fleetbase/fleetbase/discussions)
- [Discord](https://discord.gg/HnTqQ6zAVn)
