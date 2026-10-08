# App name and id

The app's working name is **72h Asistent** and its id is **`cz.app72h.asistent`**. Both are placeholders until a final name is chosen. This file lists every place they appear, so a rename is mechanical.

All paths are relative to `Android/src/`.

## Application id, namespace and Kotlin package: `cz.app72h.asistent`

| Where | What |
|---|---|
| `app/build.gradle.kts` | `namespace`, `applicationId`, `manifestPlaceholders["applicationName"]`; the `dev` flavour appends `.dev` (`applicationIdSuffix`) |
| `app/src/main/AndroidManifest.xml` | `package`, `MainActivity` |
| `app/src/main/java/cz/app72h/asistent/worker/AndroidManifest.xml` | `package` (`cz.app72h.asistent.worker`) |
| `app/src/main/java/cz/app72h/asistent/` | Source directory; `package` and `import` lines of every Kotlin file, plus fully qualified references, KDoc links and commented-out imports |
| `app/src/test/java/cz/app72h/asistent/`, `app/src/dev/java/cz/app72h/asistent/`, `app/src/prod/java/cz/app72h/asistent/` | Test and per-flavour source directories |
| `app/src/testDev/java/cz/app72h/asistent/`, `app/src/testProd/java/cz/app72h/asistent/` | Per-flavour test directories; each `AppIdentityTest` asserts that flavour's application id |
| `core/src/main/kotlin/cz/app72h/asistent/core/`, `core/src/test/kotlin/cz/app72h/asistent/core/` | App core module (`cz.app72h.asistent.core`): source and test directories, `package` and `import` lines |
| `/contract/snapshot.md` (repo root) | Names the app core package |
| `app/src/main/proto/*.proto` | `package` and `option java_package` lines |
| `app/src/main/java/cz/app72h/asistent/data/ModelDownloadInfo.kt` | Doc comment with the external files path |

## Display name: "72h Asistent"

| Where | What |
|---|---|
| `app/src/main/res/values/strings.xml` | `app_name` (launcher label via the manifest's `android:label`) |
| `app/src/dev/res/values/strings.xml` | `app_name` of the `dev` build ("72h Asistent dev") |
| `settings.gradle.kts` | `rootProject.name` |
| `/NOTICE` (repo root) | Product name |
| `/Android/README.md` | Title |

Per ADR-0003, App Texts will move into the Knowledge Base. When that happens, `app_name` stays in `strings.xml` because Android needs the launcher label before any Knowledge Base loads.

## Renaming checklist

1. Change `applicationId` and `namespace` in `app/build.gradle.kts`.
2. Move `app/src/main/java/cz/app72h/asistent/`, the test and per-flavour directories above and the two `core/src/*/kotlin/cz/app72h/asistent/` directories to the new package path.
3. Replace `cz.app72h.asistent` everywhere under `Android/src` except `build/` (Kotlin, manifests, proto, Gradle), and in `/contract/snapshot.md`.
4. Change the strings listed under "Display name".
5. Update this file, then run `./gradlew clean :core:test :app:testDevDebugUnitTest :app:testProdDebugUnitTest :app:assembleDevDebug :app:assembleProdDebug`. `clean` is needed because stale Hilt output keeps the old package.
