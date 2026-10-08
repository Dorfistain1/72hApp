# 72h Image Worker

A Cloudflare Worker through which the Studio uploads Knowledge Base images
into an R2 bucket that anyone can read (see `../CONTEXT.md`, ADR-0002). The
Worker accepts an upload only with a valid Studio sign-in (a Firebase ID
token), so the R2 credentials never reach the browser.

- `src/worker.ts`: the Worker. `POST /images` with the image file as the body
  and `Authorization: Bearer <Firebase ID token>` answers `201 { url, sha256 }`;
  `401` without a valid sign-in, `403` if the account is not a team member
  (or was removed), `413` over 5 MB, `415` if the file is not a
  PNG, JPEG, WebP or GIF image (decided from the file's bytes).
- `src/node.ts`: the same Worker as a Node request listener with images in
  memory. The Studio's `npm run dev` serves it at `/image-worker`, and the
  Studio's tests use it. It accepts only the Auth emulator's tokens and reads
  membership from the Firestore emulator.
- `test/`: Seam D tests, through the Worker's HTTP interface.

Images are stored under their SHA-256 (`<sha256>.png`), so the same picture is
stored once and a stored file never changes.

```sh
npm install
npm test
npm run typecheck
```

## Token check

A token must be RS256-signed by one of Google's current Firebase Auth keys,
issued for `PROJECT_ID` (`aud`, `iss`), to a user (`sub`), and not expired.
The Auth emulator's unsigned tokens are accepted only when `PROJECT_ID` starts
with `demo-`, which only emulator projects do.

A valid token is not enough: anyone can create an account in a Firebase
project. The Worker then reads `members/<uid>` from Firestore with the
caller's own token (the security rules let an account read only its own
profile) and accepts only a profile with `removed: false`.

## Deploying

Needs a Cloudflare account with R2. These steps need a human.

1. **Bucket.** Cloudflare dashboard → R2 → Create bucket `72h-images`.
   Settings → Public access: enable the r2.dev URL (or connect a custom
   domain). Copy that public address.
2. **Config.** In `wrangler.toml`, set `PROJECT_ID` to the Studio's Firebase
   project id and `PUBLIC_URL` to the bucket's public address.
3. **Deploy.**

   ```sh
   npx wrangler@4 login
   npm run deploy
   ```

   Wrangler prints the Worker's address, e.g.
   `https://72h-images.<account>.workers.dev`.
4. **Studio.** Add the Worker's address to `Studio/.env.production.local`:

   ```sh
   VITE_IMAGE_WORKER_URL=https://72h-images.<account>.workers.dev
   ```

   and rebuild the Studio.
