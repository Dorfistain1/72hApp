# 72h Studio

The web tool where the team writes the Knowledge Base (see `../CONTEXT.md`,
ADR-0002). TypeScript, React, Vite; Firebase Auth (email + password) and
Firestore on the free Spark plan; no backend, so all access control lives in
`firestore.rules`.

- `src/core/` — the Studio core: all data behaviour, no UI.
- `src/ui/` — the React shell (tree + editor pane) and the access pages.
- `firestore.rules` — invite-link sign-up, Author and Publisher roles.
- `test/` — Seam C tests, run against the Firebase emulators.

A moment after every change the Studio exports the Draft to `snapshots/draft`
(see `../contract/snapshot.md`), where the `dev` app Syncs it from. The top
bar's "Dev app" button shows which Draft that is, what was left out as
unfinished, and the App Distribution link for the `dev` app
(`VITE_DEV_APP_URL`).

A Publisher's "Releases" button shows what changed since the previous Release,
cuts the next one (written to `releases/<number>` and `snapshots/release`,
where the `prod` app and the APK build get it; the rules make it immutable),
and rolls the whole Draft back to any earlier Release.

Every member's "Send feedback" button sends a suggestion or bug report about
the Studio or the app to `feedback/`; only Publishers read it, on their
"Feedback" page, and mark it done.

Images are uploaded through the Image Worker (`../Worker`). In dev, Vite
serves a local one at `/image-worker` that keeps images in memory until the
dev server stops.

Needs Node 24 and Java (for the Firestore emulator). `firebase-tools` is a
dev dependency, so use `npx firebase …`; no global install or login needed for
local work.

## Local development (the normal way to work)

Everything runs on your machine against the Firebase emulators, using the
placeholder project `demo-72h` from `.firebaserc`. No Firebase project, no
login, no internet needed.

```sh
npm install
npm run dev       # Auth + Firestore emulators, dev seed, Vite on http://localhost:5173
npm test          # rules and core tests inside the emulators
npm run typecheck
npm run build     # production bundle into dist/
```

`npm run dev` seeds the emulators each time it starts (data is discarded when
it stops):

- Publisher: `publisher@example.com` / `publisher-123`
- Active invite link: <http://localhost:5173/join/dev-invite>
- The app's sample Knowledge Base: its four Knowledge Cards (`[UKÁZKA] …`) in their topic folders, without their images, the Assistant Instructions and the App Texts

### Starting and stopping the dev server

Start it from `Studio/`:

```sh
npm run dev
```

Wait for Vite's `Local: http://localhost:5173/` line, then open that address.

To stop it, press `Ctrl+C` in the same terminal. This shuts down Vite and the emulators together.

If the terminal is gone, or a port is still taken on the next start (`Port 5173 is already in use`, or the emulators can't start on 8080 or 9099), kill whatever is still listening on the dev ports. In PowerShell on Windows:

```powershell
5173, 8080, 9099 | ForEach-Object {
  Get-NetTCPConnection -LocalPort $_ -State Listen -ErrorAction SilentlyContinue |
    ForEach-Object { Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue }
}
```

On macOS or Linux:

```sh
lsof -ti tcp:5173,8080,9099 | xargs kill
```

In dev the Studio connects to the emulators automatically
(`src/firebase.ts`). To run Vite alone against a real project instead, set
`VITE_USE_EMULATORS=false` and the `VITE_FIREBASE_*` values below.

## Access model

- **Sign-up** only through an invite link `/join/<token>`: name or nickname, email,
  password. The rules let a new account create its own Author profile
  (`members/<uid>`) only while `invites/<token>` is active.
- **Publisher** (role `publisher`) creates and deactivates invite links and
  removes Authors (Team button in the shell).
- **Removing an Author** marks `members/<uid>.removed = true`. Without a backend
  the Auth account cannot be deleted, but the rules refuse it everything and it
  cannot sign up again.
- The first Publisher is made by hand (see below); nobody can become a
  Publisher through the Studio.

## Deploying (only at a Release)

The Studio is deployed to Firebase Hosting when the team cuts a Release, not
during day-to-day work. These steps need a human with a Google account.

1. **Create the project.** In the [Firebase console](https://console.firebase.google.com)
   create a project (stay on the free **Spark** plan; no billing).
2. **Auth.** Build → Authentication → Get started → Sign-in method → enable
   **Email/Password** (not the passwordless email link).
3. **Firestore.** Build → Firestore Database → Create database (production
   mode; location e.g. `eur3`). The deploy below replaces the rules.
4. **Web app config.** Project settings → General → Your apps → add a **Web**
   app. Copy its config into `Studio/.env.production.local` (gitignored):

   ```sh
   VITE_FIREBASE_API_KEY=...
   VITE_FIREBASE_AUTH_DOMAIN=<project-id>.firebaseapp.com
   VITE_FIREBASE_PROJECT_ID=<project-id>
   VITE_FIREBASE_APP_ID=...
   VITE_IMAGE_WORKER_URL=...   # see ../Worker/README.md
   VITE_DEV_APP_URL=...        # the dev app's Firebase App Distribution invite link
   ```

5. **Point the CLI at the project** (keep `demo-72h` as the default so the
   emulators stay offline):

   ```sh
   npx firebase login
   npx firebase use --add      # pick the project, alias it "prod"
   ```

6. **Deploy** the rules and the Studio:

   ```sh
   npx firebase deploy --only firestore:rules,hosting --project prod
   ```

   (`npm run deploy` builds and deploys to the active project.)

7. **First Publisher.** Create an invite by hand: Firestore → start collection
   `invites`, document id = any long random string, field `active` (boolean)
   `true`, field `createdBy` (string) `console`. Open
   `https://<project-id>.web.app/join/<that id>`, sign up, then in Firestore
   edit `members/<your uid>` and set `role` to `publisher`. Deactivate the
   hand-made invite (`active` = `false`); from now on create invites in the
   Studio.
8. **Authorized domains.** Authentication → Settings → Authorized domains
   already lists `<project-id>.web.app`; add any custom domain you use.
