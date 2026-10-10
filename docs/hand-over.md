# Hand-over guide

How a new team takes the 72h Asistent from this repository to running everything on its own accounts: the Studio, the Image Worker, the `dev` app and the `prod` app. The words used here (Knowledge Base, Draft, Release, Author, Publisher, Sync) are defined in `../CONTEXT.md`.

This guide says what to do and in which order. The commands and details live in the READMEs it links to; read the linked section when you reach each step.

## What runs where

| Part | Where it runs | Cost | Set up in |
|---|---|---|---|
| Studio (web tool for writing guidance) | Firebase Hosting | Free (Spark plan) | `../Studio/README.md` |
| Knowledge Base, accounts, Releases | Firestore and Firebase Auth, same project | Free (Spark plan) | `../Studio/README.md` |
| Images in the Knowledge Base | Cloudflare R2 bucket, uploaded through the Image Worker | Free tier | `../Worker/README.md` |
| AI model files | Hugging Face today, or your own server | Free | `models.md` |
| `dev` app (for the team) | Firebase App Distribution | Free | this guide, step 4 |
| `prod` app (for Citizens) | Google Play or another store | Play: one-off developer fee | this guide, step 5 |

There is no backend server. Every access rule is in `../Studio/firestore.rules`. ADR-0002 (`adr/0002-knowledge-base-in-firestore-no-backend.md`) explains why.

## What you need

- A Google account for Firebase, and a Google Play developer account if you publish there.
- A Cloudflare account with R2 enabled.
- Node 24 and Java (Studio and its Firestore emulator), the Android SDK (Android Studio installs it).
- Try the local setup first: `npm run dev` in `Studio/` ("Local development" in `../Studio/README.md`) and a debug build of the app (`../Android/README.md`). Nothing below needs to be live for that.

## 1. Firebase

You can either take over the existing project `happ-7b628`, or create a fresh one. A fresh project starts with an empty Knowledge Base; taking over keeps all the written guidance and its Releases.

**Taking over `happ-7b628`.** The current owner adds your Google account as **Owner** (Firebase console → Project settings → Users and permissions). After you accept, make yourself a Publisher ("Your own first Publisher" in step 6), then go on to step 2. Remove the original team's access only at the end (step 6), once your own Publishers work.

**Fresh project.** Follow "Deploying (only at a Release)" in `../Studio/README.md`, steps 1 to 8:

- Project on the free **Spark** plan, no billing.
- Auth with **Email/Password**.
- Firestore in production mode; the deploy installs `firestore.rules`.
- A Web app, whose config goes into `Studio/.env.production.local`. `VITE_IMAGE_WORKER_URL` comes from step 2 and `VITE_DEV_APP_URL` from step 4; deploy again once you have them.
- `npx firebase use --add`, alias `prod`. Then in `Studio/.firebaserc`, `prod` points to your project id; commit that.
- Deploy the rules and Hosting.
- **First Publisher**, made by hand in the Firestore console (step 7 of that list).

Write your project id down. The Worker (`PROJECT_ID`) and the Android builds (`studio.firebaseProjectId`) need it.

## 2. Cloudflare: images

Follow "Deploying" in `../Worker/README.md`:

1. Create the R2 bucket `72h-images`.
2. **Public access through a custom domain**, e.g. `images.<your-domain>` (bucket → Settings → Custom Domains). Do not use the `r2.dev` URL for production: Cloudflare rate-limits it and does not support it for production traffic. The domain has to be on your Cloudflare account.
3. In `Worker/wrangler.toml`, set `PROJECT_ID` to your Firebase project id and `PUBLIC_URL` to the custom domain (`https://images.<your-domain>`, no trailing slash).
4. `npx wrangler@4 login`, then `npm run deploy` in `Worker/`.
5. Put the Worker's address into `VITE_IMAGE_WORKER_URL` in `Studio/.env.production.local`, then rebuild and deploy the Studio (`npm run deploy` in `Studio/`).

Check: sign in to the Studio, add an image to a Knowledge Card, open the image's address in a new browser tab.

**If you took over `happ-7b628`:** images already in the Knowledge Base point to the old bucket's address. Copy every object of the old bucket into yours (the file names are their SHA-256, so they stay valid), and ask the original team to keep the old bucket until you have cut a Release whose images all use your domain. Re-uploading an image in the Studio gives it your address.

## 3. Model files

The app downloads its AI model from Hugging Face. To serve it from your own server, follow "Changing or self-hosting a model" in `models.md`: download the pinned file, put it on your server over HTTPS, set `"url"` in `model_allowlist.json`, and keep `sizeInBytes` exact. The list ships inside the APK, so a model change needs a new app build (steps 4 and 5).

## 4. The `dev` app (for the team)

The team installs the `dev` app from Firebase App Distribution. It Syncs the Studio's Draft (`snapshots/draft`), so Authors see their unpublished work on a phone.

1. Firebase console → Project settings → Your apps → add an **Android** app with package name `cz.app72h.asistent.dev` (or your renamed id, see step 8). The app itself does not use `google-services.json`; the registration is only for App Distribution.
2. App Distribution → Get started. Create a testers group, e.g. `Team`, and add the Authors' emails. Under Invite links, create a link for that group.
3. Put the invite link into `VITE_DEV_APP_URL` in `Studio/.env.production.local`, then rebuild and deploy the Studio. Authors find it under the Studio's "Dev app" button.
4. Build the APK in `Android/src` with your project id, signed with your release key (step 5):

   ```sh
   ./gradlew :app:assembleDevRelease -Pstudio.firebaseProjectId=<project-id>
   ```

   In PowerShell, quote the property: `"-Pstudio.firebaseProjectId=<project-id>"`. The APK is in `app/build/outputs/apk/dev/release/`.
5. Upload it in the console (App Distribution → Releases → drag the APK) and distribute it to the group. Alternatively, from `Studio/`: `npx firebase appdistribution:distribute <apk> --app <Android app id from step 1> --groups Team`.

Raise `versionCode` and `versionName` in `Android/src/app/build.gradle.kts` before each new upload, or phones will not update.

## 5. The `prod` app (for Citizens)

### Release signing key

The `release` build type in `Android/src/app/build.gradle.kts` is signed with the **debug** key (`signingConfig = signingConfigs.getByName("debug")`). That is only a stand-in. Make your own key before the first public build, and keep it safe: an app in the store can only be updated with the same key (or, on Google Play with Play App Signing, the same upload key).

1. Make the key once:

   ```sh
   keytool -genkeypair -v -keystore 72h-release.jks -alias 72h -keyalg RSA -keysize 4096 -validity 10000
   ```

   Keep `72h-release.jks` and its passwords outside the repository (the `.gitignore` already refuses `*.jks`), in your organisation's password manager or secret store.
2. Replace the debug signing in `app/build.gradle.kts`, reading the secrets from Gradle properties (e.g. in `~/.gradle/gradle.properties`, never committed):

   ```kotlin
   signingConfigs {
     create("release") {
       storeFile = file(providers.gradleProperty("release.storeFile").get())
       storePassword = providers.gradleProperty("release.storePassword").get()
       keyAlias = providers.gradleProperty("release.keyAlias").get()
       keyPassword = providers.gradleProperty("release.keyPassword").get()
     }
   }

   buildTypes {
     release {
       // ...
       signingConfig = signingConfigs.getByName("release")
     }
   }
   ```

### Building and publishing

1. Cut a Release in the Studio first (step 7). The build puts the latest Release into the APK ("The Knowledge Base in the APK" in `../Android/README.md`), so the app works offline from the first start. A release build fails if the Studio cannot be reached.
2. Build in `Android/src`:

   ```sh
   ./gradlew :app:bundleProdRelease -Pstudio.firebaseProjectId=<project-id>     # .aab for Google Play
   ./gradlew :app:assembleProdRelease -Pstudio.firebaseProjectId=<project-id>   # .apk for other stores or direct download
   ```

   You can instead set `studio.firebaseProjectId=<project-id>` once in `Android/src/gradle.properties` and commit it.
3. **Google Play:** create the app in the Play Console with package name `cz.app72h.asistent` (or your renamed id), enrol in Play App Signing, upload the `.aab` from `app/build/outputs/bundle/prodRelease/`. Play asks for a privacy policy, a data safety form and a content rating; the app has no login and sends nothing about the Citizen, apart from model downloads and reading Releases from Firestore.
4. **Other stores or direct download:** publish the `.apk` from `app/build/outputs/apk/prod/release/`.

Before each upload, run the unit tests (`../Android/README.md`) and the phone checks in `manual-checks.md`.

## 6. Access

Once your team runs everything:

- **Your own first Publisher.** If you took over the project, do this first: have a current Publisher send you an invite and then set your `role` to `publisher` in Firestore (`members/<your uid>`), as in step 7 of "Deploying" in `../Studio/README.md`.
- **Accounts.** Make sure every account is in your organisation's hands: the Firebase project (Owner role), the Cloudflare account or at least the R2 bucket and Worker, the Google Play developer account, the model server, the release key, and this repository (GitHub → Settings → Transfer, or fork it).
- **Publisher invites.** In the Studio's Team page, deactivate every invite link the original team created, and create new ones for your Authors.
- **Original team's members.** Remove them in the Team page. A removed account can no longer do anything in the Studio and cannot sign up again. If one of them is a Publisher, a Publisher of yours removes them the same way; then in the Firebase console → Authentication → Users, delete their accounts.
- **Firebase App Distribution and Google Play.** Remove the original team from the testers group and from the Play Console users.

## 7. Day-to-day work

- **Writing guidance.** Authors write in the Studio; each change lands in the Draft. The "Dev app" button shows what the `dev` app will Sync. The Studio's built-in manual ("Help" in the top bar) explains Knowledge Cards, Tips, Assistant Instructions and App Texts.
- **Cutting a Release.** A Publisher opens "Releases", checks what changed since the previous Release, and cuts the next one. A Release cannot be changed later; to undo, roll back to an earlier Release and cut again.
- **Citizens get new guidance without a new app.** The `prod` app checks for a newer Release when it starts online and offers it to the Citizen. Cutting a Release is enough: no new APK, no store review.
- **A new APK is needed only when the app changes:** new code, a different model (step 3), a rename, or to bundle a newer Release for first-time installs that start offline. Raise `versionCode` and `versionName`, then build as in steps 4 and 5.
- **Studio deploys.** Rebuild and deploy the Studio (`npm run deploy` in `Studio/`) when its code or `.env.production.local` changes, not for guidance.
- **Feedback.** The Studio's "Feedback" page lists the team's suggestions and bug reports, for Publishers only.

## 8. Renaming

The app's name and id (`72h Asistent`, `cz.app72h.asistent`) are placeholders. `naming.md` lists every place they appear and gives a checklist. Rename **before** the first store upload: a store treats a new application id as a different app, and the Firebase Android app (step 4) is registered under the id.
