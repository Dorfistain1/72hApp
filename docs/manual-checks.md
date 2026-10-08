# Manual checks on the phone

What the automated tests cannot cover (Compose UI, installing, real on-device behaviour), checked by hand on the test phone, a Samsung A55. One section per ticket; tick each item when it passes and note the build (`versionName`) it passed on.

## #6 dev/prod flavours

Build both from `Android/src`: `./gradlew :app:assembleDevDebug :app:assembleProdDebug`. The APKs are in `app/build/outputs/apk/dev/debug/` and `app/build/outputs/apk/prod/debug/`. Install both on the A55.

All passed 2026-10-08 on the A55, builds `1.0.20-dev` and `1.0.20`. The phone cannot type diacritics over `adb`, so the engine check asked "Nejde proud, co mam delat?". In a fresh `dev` install the first question answers "Připravuji návody…" until the cards are embedded (about 8 s); ask again.

- [x] **Both install side by side.** Install the `dev` APK, then the `prod` APK. Expected: both installs succeed and neither replaces the other; Settings → Apps lists "72h Asistent dev" and "72h Asistent".
- [x] **Launcher names.** Open the app drawer. Expected: two icons, labelled "72h Asistent dev" and "72h Asistent".
- [x] **Separate data.** Download a model in `dev` only, then open `prod`. Expected: `prod` still offers to download it (each build has its own storage and settings).
- [x] **prod has no developer screen.** In `prod`, open the chat and tap the title ("AI Chat" with the chat icon, above the model chip) 10 times quickly. Expected: nothing happens.
- [x] **dev opens the developer screen.** In `dev`, tap the chat's title 7 times quickly (less than about half a second between taps). Expected: a "Developer screen" dialog opens showing "Build: cz.app72h.asistent.dev 1.0.20-dev", an "Answer engine" section and a "Model" section.
- [x] **Slow taps do not open it.** In `dev`, tap the title 7 times with about a second between taps. Expected: no dialog.
- [x] **Engine choice.** In the developer screen, the "Answer engine" section lists "Card search", selected. (The Skill engine appears here with #7.) Select it, close, ask "Nejde proud, co mám dělat?". Expected: an answer with a "Source" chip for the blackout card, as before.
- [x] **Model choice switches the chat.** With Gemma-4-E2B-it loaded, open the developer screen and select "Qwen2.5-1.5B-Instruct" (each model shows "downloaded" or "not downloaded"). Expected: the model chip under the title changes to Qwen2.5-1.5B-Instruct and the chat loads it (or offers to download it); the engine selection is unchanged.
- [x] **No switching while busy.** Ask a question and, while the answer is still being written, open the developer screen. Expected: the model rows are greyed out and cannot be selected; once the answer is finished they can.
- [x] **Model choice survives a restart.** After choosing Qwen2.5-1.5B-Instruct on the developer screen, force-stop `dev` (Settings → Apps → 72h Asistent dev → Force stop) and open it again. Expected: the chat opens with Qwen2.5-1.5B-Instruct, even if Gemma-4-E2B-it is also downloaded; reopening the developer screen shows it selected.
- [x] **The model chip still works.** In `dev`, pick the other model with the model chip. Expected: the chat switches to it, as in `prod`. (Only the developer screen's choice is remembered across restarts.)
- [x] **prod chooses as before.** In `prod`, with both models downloaded, force-stop and reopen. Expected: the chat opens with the first downloaded model in the list (Gemma-4-E2B-it), whatever was chosen in `dev`.
