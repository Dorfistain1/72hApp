# App Texts live in the Knowledge Base, not in Android string resources

All user-facing wording of the app is edited in the Studio as App Texts and arrives on the phone via Sync, instead of living in Android `strings.xml`. This lets the government add a language (e.g. Ukrainian) or fix wording without a developer or a new APK. The trade-off is that the app cannot rely on Android's resource localisation: the APK bundles the App Texts of the latest Release as a built-in default (so the app works offline from first launch), and missing translations fall back to the Fallback Language (English by default).

The Studio's own wording is kept the same way, as Studio Texts: App Texts whose key starts with `studio.`, with English built into the Studio. They are left out of every snapshot, so phones never receive them.
