# App Texts live in the Knowledge Base, not in Android string resources

All user-facing wording of the app is edited in the Studio as App Texts and arrives on the phone via Sync, instead of living in Android `strings.xml`. This lets the government add a language (e.g. Ukrainian) or fix wording without a developer or a new APK. The trade-off is that the app cannot rely on Android's resource localisation: the APK bundles the App Texts of the latest Release as a built-in default (so the app works offline from first launch), and missing translations fall back to the Fallback Language (English by default).

The Studio's own wording is kept the same way, as Studio Texts: App Texts whose key starts with `studio.`, with English and Czech built into the Studio. They are left out of every snapshot, so phones never receive them.

Since any Author may word Studio Texts, wording could make the Studio tell someone something other than what it does. So the Studio's confirmations are not Studio Texts and always show in built-in English, and Studio Texts only Publishers see (keys starting with `studio.publisher.`) are saved only by Publishers, enforced in `firestore.rules`.

Only developers add a text, in code, next to the code that shows it: the app's in its `AppText` enum and the bundled sample snapshot (`Android/src/app/src/main/assets/knowledge_base_sample/snapshot.json`), the Studio's in `Studio/src/core/builtInStudioTexts.ts`, each in Czech and English (tests check both). A text built in this way is listed for translation in the Studio on its own, with its built-in wording. Authors only translate and reword; the Studio has no way to create a key, since a key no code reads would show nowhere.
