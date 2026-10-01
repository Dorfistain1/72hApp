# App name and id

The app's working name is **72h Asistent** and its id is **`cz.app72h.asistent`**. Both are placeholders until a final name is chosen. This file lists every place they appear, so a rename is mechanical.

All paths are relative to `Android/src/`.

## Application id, namespace and Kotlin package: `cz.app72h.asistent`

| Where | What |
|---|---|
| `app/build.gradle.kts` | `namespace`, `applicationId`, `manifestPlaceholders["applicationName"]` |
| `app/src/main/AndroidManifest.xml` | `package`, `MainActivity`, `NotificationReceiver`, `BootReceiver`, deep-link `android:scheme` |
| `app/src/main/java/cz/app72h/asistent/worker/AndroidManifest.xml` | `package` (`cz.app72h.asistent.worker`) |
| `app/src/main/java/cz/app72h/asistent/` | Source directory; `package` and `import` lines of every Kotlin file, plus fully qualified references, KDoc links and commented-out imports |
| `app/src/test/java/cz/app72h/asistent/` | Test directory; `AppIdentityTest` asserts the application id |
| `app/src/main/proto/*.proto` | `package` and `option java_package` lines; `inference_metrics.proto` also references `cz.app72h.asistent.proto.LlmConfig` |
| `app/src/main/java/cz/app72h/asistent/data/DownloadRepository.kt`, `app/src/main/java/cz/app72h/asistent/intents/IntentHandler.kt`, `app/src/main/java/cz/app72h/asistent/ui/navigation/GalleryNavGraph.kt` | Deep-link URIs `cz.app72h.asistent://…` (must match the manifest scheme) |
| `app/src/main/java/cz/app72h/asistent/notifications/NotificationPendingIntentHelper.kt`, `app/src/main/java/cz/app72h/asistent/worker/DownloadWorker.kt` | `Class.forName("cz.app72h.asistent.…")` strings, which the compiler does not check |
| `app/src/main/java/cz/app72h/asistent/ui/common/Utils.kt` | FileProvider authority `cz.app72h.asistent.provider` (must equal `${applicationId}.provider`) |
| `app/src/main/java/cz/app72h/asistent/data/ModelDownloadInfo.kt` | Doc comment with the external files path |

`app/src/main/java/cz/app72h/asistent/runtime/aicore/AICoreModelHelper.kt` intentionally keeps `com.google.ai.edge.gallery*`. Those are Google's own package names, which AICore allowlists. They are not ours.

## Display name: "72h Asistent"

| Where | What |
|---|---|
| `app/src/main/res/values/strings.xml` | `app_name` (launcher label via the manifest's `android:label`), `app_name_first_part` ("72h") and `app_name_second_part` ("Asistent"), used by the home screen title |
| `settings.gradle.kts` | `rootProject.name` |
| `/NOTICE` (repo root) | Product name |
| `/Android/README.md` | Title |

Per ADR-0003, App Texts will move into the Knowledge Base. When that happens, `app_name` stays in `strings.xml` because Android needs the launcher label before any Knowledge Base loads.

## Renaming checklist

1. Change `applicationId` and `namespace` in `app/build.gradle.kts`.
2. Move `app/src/main/java/cz/app72h/asistent/` and `app/src/test/java/cz/app72h/asistent/` to the new package path.
3. Replace `cz.app72h.asistent` everywhere under `Android/src` except `build/` (Kotlin, manifests, proto, Gradle), and leave `AICoreModelHelper.kt` as it is.
4. Change the strings listed under "Display name".
5. Update this file, then run `./gradlew clean :app:testDebugUnitTest :app:assembleDebug`. `clean` is needed because stale Hilt output keeps the old package.
