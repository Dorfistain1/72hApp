# Knowledge Base lives in Firestore, edited in the Studio, with no backend

Non-technical Authors must edit the Knowledge Base together, see history and roll back, and test their changes on a phone immediately, so the Knowledge Base lives in Firestore and is edited in the Studio rather than as files in git. The project stays on Firebase's free Spark plan for the course: there are no Cloud Functions, so all access control is enforced by Firestore security rules (invite-link sign-up, Author/Publisher roles), and since Spark has no Cloud Storage, images go to Cloudflare R2 through a small Cloudflare Worker that checks the Studio sign-in.

## Considered Options

- **git as source of truth, Studio commits via a backend**: rejected; needs a server holding a GitHub token, and Functions require the paid Blaze plan.
- **Live co-editing (Google Docs style)** and **branches**: rejected permanently, not deferred; optimistic saves with conflict diff, per-item history and whole-Knowledge-Base rollback to any Release cover the need.

## Consequences

- The Studio is never a runtime dependency: Sync copies the whole Knowledge Base (images included) onto the phone, and every APK bundles the latest Release.
- Spark's quotas (50K Firestore reads/day) are fine for the team and a demo but not for national distribution; the government is expected to host its own project or server. The Studio code should not assume Firebase-specific hosting beyond Auth and Firestore.
- APKs cannot be served from Firebase Hosting on Spark, so the `dev` build reaches the team via Firebase App Distribution.
