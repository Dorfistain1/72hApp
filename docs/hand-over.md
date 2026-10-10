# Hand-over guide

How a new team takes the 72h Asistent from this repository to running everything on its own accounts or servers: the Studio, the image upload, the `dev` app and the `prod` app. The words used here (Knowledge Base, Draft, Release, Author, Publisher, Sync) are defined in `../CONTEXT.md`.

This guide says what each part needs, where it can run, and in which order to set it up. The commands and details live in the READMEs it links to; read the linked section when you reach each step.

## The parts and where they can run

There is no backend server of our own. The system is a static website, a database with sign-in, a small image upload service, file hosting and two Android builds. The table shows what each part needs and what it runs on today.

| Part | What it needs | Today | Can move without code changes to |
|---|---|---|---|
| **Studio** (web tool for writing guidance) | Any static web host with HTTPS | Firebase Hosting | Any web server or static host (step 2) |
| **Database and sign-in** (Knowledge Base, Releases, accounts, access rules) | Firebase Auth and Firestore | Firebase project `happ-7b628` | A Firebase project of your own, in any region. Nothing else: see "What is tied to Firebase" below |
| **Image upload** | A service that checks the Studio sign-in and stores the file | Cloudflare Worker | Any server that runs JavaScript, after a small port (step 3) |
| **Image files** | Public HTTPS file hosting | Cloudflare R2 | Any web server, S3-compatible storage or CDN (step 3) |
| **AI model files** | Public HTTPS file hosting | Hugging Face | Any web server (step 4) |
| **`dev` app** (for the team) | A way to get an APK onto the team's phones | Firebase App Distribution | Any channel: MDM, an intranet download page, a test track in a store (step 5) |
| **`prod` app** (for Citizens) | An app store or a download page | Not published yet | Google Play, another store, or direct download (step 6) |

### What is tied to Firebase

The Studio and the apps talk to **Firebase Auth** and **Firestore** directly. All access control (invite links, Author and Publisher roles) is in Firestore security rules (`../Studio/firestore.rules`), because there is no server to enforce it. ADR-0002 (`adr/0002-knowledge-base-in-firestore-no-backend.md`) explains why. These two services cannot be replaced by configuration. Your choices:

- **Use your own Firebase project** (the rest of this guide). It runs on Google's servers; you pick the Firestore region (e.g. `eur3` for the EU) and own the project.
- **Move off Firebase**, which is development work, not configuration. These are the places that use Firebase:
  - Studio: `Studio/src/core/` (every Firestore and Auth call) and `Studio/src/firebase.ts`; the access rules in `firestore.rules` would become a server.
  - Image upload: the sign-in check in `Worker/src/worker.ts` (`googleSigningKey`, `firestoreMember`).
  - Apps: how they read a snapshot. `KnowledgeBaseSource` in `Android/src/core/src/main/kotlin/cz/app72h/asistent/core/Sync.kt` is the seam; today's `FirestoreKnowledgeBaseSource` reads Firestore's REST interface. A source that reads a plain JSON file would let the apps Sync from any web server. The build task that bundles the latest Release into the APK (`Android/src/app/build.gradle.kts`) reads the same document.

  The snapshot format the apps load is plain JSON and does not depend on Firebase (`../contract/snapshot.md`).

### Load from Citizens

Every `prod` app reads the latest Release (`snapshots/release`) from Firestore when it starts online, and downloads the Release's images and the model files. On Firebase's free Spark plan Firestore allows 50,000 reads a day, which is fine for the team but not for national distribution. Before publishing the `prod` app, either move the project to the paid Blaze plan, or let the apps read Releases from your own web server (the `KnowledgeBaseSource` change above). Image and model hosting should also be sized for that load.

## What you need

- Node 24 and Java (Studio and its Firestore emulator), the Android SDK (Android Studio installs it).
- A Google account for the Firebase project.
- Somewhere to host the Studio, the images, the image upload service and the model files: your own servers, or the accounts the current setup uses (Firebase, Cloudflare).
- A Google Play developer account if you publish there.

Try the local setup first: `npm run dev` in `Studio/` ("Local development" in `../Studio/README.md`) and a debug build of the app (`../Android/README.md`). It runs entirely on your machine, with nothing live.

## 1. Firebase project (database and sign-in)

You can either take over the existing project `happ-7b628`, or create a fresh one. A fresh project starts with an empty Knowledge Base; taking over keeps all the written guidance and its Releases.

**Taking over `happ-7b628`.** The current owner adds your Google account as **Owner** (Firebase console → Project settings → Users and permissions). After you accept, make yourself a Publisher ("Your own first Publisher" in step 7), then go on to step 2. Remove the original team's access only at the end (step 7), once your own Publishers work.

**Fresh project.** Follow "Deploying (only at a Release)" in `../Studio/README.md`, steps 1 to 5:

- Project on the free **Spark** plan, or Blaze (see "Load from Citizens").
- Auth with **Email/Password**.
- Firestore in production mode, in the region you want.
- A Web app, whose config goes into `Studio/.env.production.local`. `VITE_IMAGE_WORKER_URL` comes from step 3 and `VITE_DEV_APP_URL` from step 5; build and deploy the Studio again once you have them.
- `npx firebase use --add`, alias `prod`, so that in `Studio/.firebaserc` `prod` points to your project id; commit that.

Then install the access rules, wherever you host the Studio:

```sh
npx firebase deploy --only firestore:rules --project prod
```

Run that again whenever `firestore.rules` changes. Write your project id down: the image upload service (`PROJECT_ID`) and the Android builds (`studio.firebaseProjectId`) need it.

## 2. Studio (static website)

`npm run build` in `Studio/` produces a static site in `Studio/dist/`. The Firebase and image upload settings from `.env.production.local` are baked in at build time, so rebuild after changing them.

Host `dist/` on any of these:

- **Firebase Hosting:** `npm run deploy` in `Studio/` builds and deploys the site and the access rules together (step 6 of "Deploying" in `../Studio/README.md`). The site is at `https://<project-id>.web.app`.
- **Your own web server or static host** (nginx, Apache, IIS, S3 with a CDN, …): copy `dist/` there. Every path that is not a file must answer with `index.html`, because the Studio handles its own addresses (e.g. `/join/<token>` invite links). For nginx:

  ```nginx
  location / {
    try_files $uri /index.html;
  }
  ```

  HTTPS is required.

Wherever it runs, add the Studio's domain in the Firebase console → Authentication → Settings → **Authorized domains**, or sign-in fails.

**First Publisher.** Make it by hand, as in step 7 of "Deploying" in `../Studio/README.md`, using your Studio's address in the invite link.

## 3. Images

The Studio uploads each image to the image upload service (`VITE_IMAGE_WORKER_URL`), which checks that the caller is a signed-in team member and stores the file under its SHA-256. The images are then public files that the apps download during Sync and the APK build. The interface is in `../Worker/README.md`: `POST /images` answers `201 { url, sha256 }`.

**Option A: Cloudflare (as built).** Follow "Deploying" in `../Worker/README.md`:

1. Create the R2 bucket `72h-images`.
2. Give it **public access through a custom domain**, e.g. `images.<your-domain>` (bucket → Settings → Custom Domains). Do not use the `r2.dev` address for production: Cloudflare rate-limits it and does not support it for production traffic.
3. In `Worker/wrangler.toml`, set `PROJECT_ID` to your Firebase project id and `PUBLIC_URL` to the public address (`https://images.<your-domain>`, no trailing slash).
4. `npx wrangler@4 login`, then `npm run deploy` in `Worker/`.

**Option B: your own server.** The upload logic, `handle(request, env, team)` in `Worker/src/worker.ts`, uses only standard web `Request` and `Response`, so it runs under Node, Deno or Bun. It stores files through a one-method interface, `ImageBucket.put`. To host it yourself:

1. Write an `ImageBucket` that saves the file to a folder your web server publishes, or to S3-compatible storage.
2. Wrap `handle` in an HTTP server with your bucket, `PROJECT_ID` and `PUBLIC_URL`. `Worker/src/node.ts` shows how for the local dev version (which keeps images in memory and accepts only emulator sign-ins, so it is not for production).
3. Serve the stored files publicly over HTTPS at `PUBLIC_URL`, with `Access-Control-Allow-Origin: *`.

Run `npm test` in `Worker/` after the change.

**Either way,** put the upload service's address into `VITE_IMAGE_WORKER_URL` in `Studio/.env.production.local`, then rebuild and redeploy the Studio. Check: sign in to the Studio, add an image to a Knowledge Card, open the image's address in a new browser tab.

**If you took over `happ-7b628`:** images already in the Knowledge Base point to the old bucket's address. Copy every file of the old bucket into your storage (the file names are their SHA-256, so they stay valid), and ask the original team to keep the old bucket until you have cut a Release whose images all use your address. Re-uploading an image in the Studio gives it your address.

## 4. Model files

The app downloads its AI model from Hugging Face. To serve it from your own server, follow "Changing or self-hosting a model" in `models.md`: download the pinned file, put it on any web server over HTTPS, set `"url"` in `model_allowlist.json`, and keep `sizeInBytes` exact. The list ships inside the APK, so a model change needs a new app build (steps 5 and 6).

## 5. The `dev` app (for the team)

The `dev` app Syncs the Studio's Draft (`snapshots/draft`), so Authors see their unpublished work on a phone.

**Build** in `Android/src` with your project id, signed with your release key (step 6):

```sh
./gradlew :app:assembleDevRelease -Pstudio.firebaseProjectId=<project-id>
```

In PowerShell, quote the property: `"-Pstudio.firebaseProjectId=<project-id>"`. The APK is in `app/build/outputs/apk/dev/release/`. Raise `versionCode` and `versionName` in `Android/src/app/build.gradle.kts` before each new build you hand out, or phones will not update.

**Distribute** through any channel that gets an APK to the team. Put the link Authors should open into `VITE_DEV_APP_URL` in `Studio/.env.production.local` and rebuild the Studio; the Studio's "Dev app" button shows it.

- **Firebase App Distribution (as built):**
  1. Firebase console → Project settings → Your apps → add an **Android** app with package name `cz.app72h.asistent.dev` (or your renamed id, see step 9). The app does not use `google-services.json`; the registration is only for App Distribution.
  2. App Distribution → Get started. Create a testers group, e.g. `Team`, add the Authors' emails, and create an invite link for the group. That link is `VITE_DEV_APP_URL`.
  3. Upload each APK in the console (App Distribution → Releases), or from `Studio/`: `npx firebase appdistribution:distribute <apk> --app <Android app id> --groups Team`.
- **Your organisation's MDM**, if Authors' phones are managed.
- **A download page** on your intranet with the APK. Android asks the Author to allow installing apps from that source.
- **A closed test track** in Google Play, separate from the `prod` listing.

## 6. The `prod` app (for Citizens)

### Release signing key

The `release` build type in `Android/src/app/build.gradle.kts` is signed with the **debug** key (`signingConfig = signingConfigs.getByName("debug")`). That is only a stand-in. Make your own key before the first public build, and keep it safe: an app can only be updated with the same key (or, on Google Play with Play App Signing, the same upload key).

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

1. Cut a Release in the Studio first (step 8). The build puts the latest Release into the APK ("The Knowledge Base in the APK" in `../Android/README.md`), so the app works offline from the first start. A release build fails if Firestore cannot be reached.
2. Build in `Android/src`:

   ```sh
   ./gradlew :app:bundleProdRelease -Pstudio.firebaseProjectId=<project-id>     # .aab for Google Play
   ./gradlew :app:assembleProdRelease -Pstudio.firebaseProjectId=<project-id>   # .apk for other stores or direct download
   ```

   You can instead set `studio.firebaseProjectId=<project-id>` once in `Android/src/gradle.properties` and commit it.
3. Publish:
   - **Google Play:** create the app in the Play Console with package name `cz.app72h.asistent` (or your renamed id), enrol in Play App Signing, upload the `.aab` from `app/build/outputs/bundle/prodRelease/`. Play asks for a privacy policy, a data safety form and a content rating; the app has no login and sends nothing about the Citizen, apart from downloading models, Releases and images.
   - **Another store, or a download page on a government website:** publish the `.apk` from `app/build/outputs/apk/prod/release/`.

Before each upload, run the unit tests (`../Android/README.md`) and the phone checks in `manual-checks.md`.

## 7. Access

Once your team runs everything:

- **Your own first Publisher.** If you took over the project, do this first: have a current Publisher send you an invite and then set your `role` to `publisher` in Firestore (`members/<your uid>`), as in step 7 of "Deploying" in `../Studio/README.md`.
- **Accounts.** Make sure every account and server is in your organisation's hands: the Firebase project (Owner role), wherever the Studio, the images, the image upload service and the model files are hosted (e.g. the Cloudflare account), the store accounts, the release key, and this repository (GitHub → Settings → Transfer, or fork it).
- **Publisher invites.** In the Studio's Team page, deactivate every invite link the original team created, and create new ones for your Authors.
- **Original team's members.** Remove them in the Team page. A removed account can no longer do anything in the Studio and cannot sign up again. If one of them is a Publisher, a Publisher of yours removes them the same way; then in the Firebase console → Authentication → Users, delete their accounts.
- **App distribution.** Remove the original team from the `dev` app's testers group (or your distribution channel) and from the store accounts.

## 8. Day-to-day work

- **Writing guidance.** Authors write in the Studio; each change lands in the Draft. The "Dev app" button shows what the `dev` app will Sync. The Studio's built-in manual ("Help" in the top bar) explains Knowledge Cards, Tips, Assistant Instructions and App Texts.
- **Cutting a Release.** A Publisher opens "Releases", checks what changed since the previous Release, and cuts the next one. A Release cannot be changed later; to undo, roll back to an earlier Release and cut again.
- **Citizens get new guidance without a new app.** The `prod` app checks for a newer Release when it starts online and offers it to the Citizen. Cutting a Release is enough: no new APK, no store review.
- **A new APK is needed only when the app changes:** new code, a different model (step 4), a rename, or to bundle a newer Release for first-time installs that start offline. Raise `versionCode` and `versionName`, then build as in steps 5 and 6.
- **Studio deploys.** Rebuild and redeploy the Studio (step 2) when its code or `.env.production.local` changes, not for guidance. Redeploy the access rules (step 1) when `firestore.rules` changes.
- **Feedback.** The Studio's "Feedback" page lists the team's suggestions and bug reports, for Publishers only.

## 9. Renaming

The app's name and id (`72h Asistent`, `cz.app72h.asistent`) are placeholders. `naming.md` lists every place they appear and gives a checklist. Rename **before** the first store upload: a store treats a new application id as a different app, and a Firebase App Distribution registration (step 5) is tied to the id.
