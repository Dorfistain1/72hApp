# 72h Asistent (Android)

Fork of [Google AI Edge Gallery](https://github.com/google-ai-edge/gallery), renamed per `docs/naming.md`. Build from `Android/src`: `./gradlew :app:assembleDevDebug :app:assembleProdDebug`.

## Builds: `dev` and `prod`

Two product flavours from one codebase; both install side by side.

| Flavour | Id | Launcher name | For |
|---|---|---|---|
| `dev` | `cz.app72h.asistent.dev` | 72h Asistent dev | The team. Hidden developer screen (tap the chat's title 7 times quickly) to choose the answer engine and the model independently. Syncs the Studio's Draft (Sync button in the chat's top bar). |
| `prod` | `cz.app72h.asistent` | 72h Asistent | Citizens. No developer screen, never sees a Draft. At launch, when online, offers a newer Release once; "Later" leaves a badge in the top bar. |

Unit tests: `./gradlew :core:test :app:testDevDebugUnitTest :app:testProdDebugUnitTest`.

## Where the builds Sync from

The `dev` build Syncs the Draft the Studio exports to the Firestore document `snapshots/draft`; the `prod` build Syncs the latest Release from `snapshots/release`. Both are read over Firestore's REST interface without signing in. Set the Studio's Firebase project when building, in `gradle.properties` or with `-P`:

- `studio.firebaseProjectId`: the Firebase project id. Empty (the default): the Sync button says the build has no Studio address, and `prod` never offers a Release.
- `studio.firestoreUrl`: only for the local emulators, e.g. `http://127.0.0.1:8080`. Default `https://firestore.googleapis.com`.

## Signing in to run tests (`dev` only)

The `dev` build's developer screen signs in with an Author's Studio account to run Test Sets and upload the answers (ADR-0006), over Firebase Auth's and Firestore's REST interfaces. It needs the Studio's web API key besides the project id:

- `studio.firebaseApiKey`: the Firebase web API key, the Studio's `VITE_FIREBASE_API_KEY`. Empty: the developer screen says the build cannot sign in; everything else works as before.

When `studio.firebaseProjectId` or `studio.firebaseApiKey` is not set, the build takes it from the Studio's `Studio/.env.production.local` (`VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_API_KEY`), if that file is there. So on the machine that deploys the Studio, a plain `./gradlew :app:assembleDevDebug` builds an APK that Syncs and signs in; Authors install it from App Distribution as before and need nothing else.
- `studio.authEmulatorUrl`: only for the local emulators, e.g. `http://127.0.0.1:9099` (with `adb reverse tcp:9099 tcp:9099`, and `demo-key` as the API key).

The `prod` build never signs in.

## The Knowledge Base in the APK

Every build (both flavours) first runs its `bundleLatestRelease<Variant>` task, e.g. `:app:bundleLatestReleaseProdRelease`. It fetches the latest Release and its images from `snapshots/release` and puts them into the APK's assets at `knowledge_base/`, after checking them with the app core's validator. A Release that fails validation, or an image that does not match its hash, fails the build; so does a Studio that cannot be reached (offline) in a release build, while a debug build then bundles no Release. With no Firebase project set, no Release cut yet, or `-Pstudio.bundleRelease=false`, nothing is fetched.

The sample Knowledge Base (Release 0) stays in the sources at `app/src/main/assets/knowledge_base_sample/`. The app answers from it when no Release is bundled, and takes from it any App Text a Release lacks, so it must hold every App Text in cs and en (`BundledKnowledgeBaseTest`).

To Sync from the Studio's local emulators (`npm run dev` in `Studio/`), forward the emulator and the dev server to the phone and build against them:

```sh
adb reverse tcp:8080 tcp:8080   # Firestore emulator
adb reverse tcp:5173 tcp:5173   # Studio dev server, which serves the images
./gradlew :app:installDevDebug -Pstudio.firebaseProjectId=demo-72h -Pstudio.firestoreUrl=http://127.0.0.1:8080
```

Only `dev` may use plain HTTP, and only to `localhost` / `127.0.0.1` (`app/src/dev/res/xml/network_security_config.xml`).

## Testing on a phone over Wi-Fi (wireless adb)

For developers, during early development only. Later, Authors will not use adb: they download the `dev` app from a link in the Studio (Firebase App Distribution, issue #17).

No USB cable needed. Works on Android 11+ (e.g. the Samsung A55). Phone and computer must be on the same Wi-Fi.
`adb` lives in the Android SDK under `platform-tools/` (Windows: `%LOCALAPPDATA%\Android\Sdk\platform-tools\adb.exe`).

1. On the phone: Settings → Developer options → **Wireless debugging** → on.
2. First time only: tap **Pair device with pairing code**, then on the computer run
   `adb pair <ip>:<pairing-port>` and enter the 6-digit code.
3. Connect using the IP and port shown on the main Wireless debugging screen (a different port than for pairing):
   `adb connect <ip>:<port>`
4. Check that `adb devices` lists the phone, then from `Android/src` run `./gradlew :app:installDevDebug` (or `:app:installProdDebug`).

The connect port changes whenever wireless debugging restarts, so repeat step 3 each session. Pairing (step 2) is only needed once.
In Android Studio, the same flow is under the device picker → **Pair Devices Using Wi-Fi**.
