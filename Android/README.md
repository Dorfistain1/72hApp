# 72h Asistent (Android)

Fork of [Google AI Edge Gallery](https://github.com/google-ai-edge/gallery), renamed per `docs/naming.md`. Build from `Android/src`: `./gradlew :app:assembleDevDebug :app:assembleProdDebug`.

## Builds: `dev` and `prod`

Two product flavours from one codebase; both install side by side.

| Flavour | Id | Launcher name | For |
|---|---|---|---|
| `dev` | `cz.app72h.asistent.dev` | 72h Asistent dev | The team. Hidden developer screen (tap the chat's title 7 times quickly) to choose the answer engine and the model independently. Syncs the Studio's Draft (Sync button in the chat's top bar). |
| `prod` | `cz.app72h.asistent` | 72h Asistent | Citizens. No developer screen, never sees a Draft. |

Unit tests: `./gradlew :core:test :app:testDevDebugUnitTest :app:testProdDebugUnitTest`.

## Where the dev build Syncs from

The `dev` build Syncs the Draft the Studio exports to the Firestore document `snapshots/draft`, read over Firestore's REST interface without signing in. Set the Studio's Firebase project when building, in `gradle.properties` or with `-P`:

- `studio.firebaseProjectId`: the Firebase project id. Empty (the default): the Sync button says the build has no Studio address.
- `studio.firestoreUrl`: only for the local emulators, e.g. `http://127.0.0.1:8080`. Default `https://firestore.googleapis.com`.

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
