# 72h Asistent (Android)

Fork of [Google AI Edge Gallery](https://github.com/google-ai-edge/gallery), renamed per `docs/naming.md`. Build from `Android/src`: `./gradlew :app:assembleDevDebug :app:assembleProdDebug`.

## Builds: `dev` and `prod`

Two product flavours from one codebase; both install side by side.

| Flavour | Id | Launcher name | For |
|---|---|---|---|
| `dev` | `cz.app72h.asistent.dev` | 72h Asistent dev | The team. Hidden developer screen (tap the chat's title 7 times quickly) to choose the answer engine and the model independently. Will Sync the Draft (#17). |
| `prod` | `cz.app72h.asistent` | 72h Asistent | Citizens. No developer screen, never sees a Draft. |

Unit tests: `./gradlew :core:test :app:testDevDebugUnitTest :app:testProdDebugUnitTest`.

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
