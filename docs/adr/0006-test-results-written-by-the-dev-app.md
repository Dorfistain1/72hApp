# Test Runs happen in the dev app, which signs in to write their results

The Assistant only runs on a phone, but Test Sets are written, and their answers rated, by the whole team in the Studio. So Test Sets and Personas are kept in Firestore beside the Knowledge Base, and the `dev` app runs them and writes every answer back to Firestore as soon as it is done, where the Studio shows them for Rating.

Until now the `dev` app read the Draft without signing in, and nothing on a phone wrote to Firestore (ADR-0002: the only access control is the security rules). Writing results needs a member, so an Author signs in to the `dev` app once with their Studio account, on the developer screen. Signing in is optional: without it the `dev` app works as before, it just cannot run tests. The rules let a signed-in member read Test Sets and write results, as they already let members edit the Draft.

## Considered Options

- **Write and run tests on the phone, results stay there**: rejected; typing tests on a phone is slow, and Ratings need the answers where the team and the city can see them.
- **The app exports a results file the Author uploads in the Studio**: rejected; a manual step per run that gets forgotten, and a crash mid-run loses everything.
- **A one-time upload code shown in the Studio**: rejected; it needs its own rules and expiry, and is no simpler for the Author than signing in once.
- **Test Sets inside the Draft snapshot**: rejected; the snapshot is what Citizens receive in a Release, and tests must never reach them. Test Sets are a separate collection, readable only by members.

## Consequences

- The `dev` app gains Firebase Auth sign-in (Email/Password, as the Studio). The `prod` app never signs in and never reads Test Sets.
- Every result records the Knowledge Base hash and Release number, the app version, the configuration (model, engine, Accelerator, Guesses), the phone model and the time per answer, so a Rating always belongs to an exact state.
- A Test Run is started in the `dev` app, not from the Studio; the screen stays on while it runs, it can be cancelled, and each answer is uploaded on its own, so a crash loses one answer.
- The Studio's manual explains that tests need signing in to the `dev` app.
