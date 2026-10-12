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

## #7 Skill engine

Build and install `dev` from `Android/src`: `./gradlew :app:assembleDevDebug`. Gemma-4-E2B-it and Qwen2.5-1.5B-Instruct downloaded, Guesses off, answer shortening on, phone language Czech, unless an item says otherwise. Engine and model are chosen on the developer screen (7 quick taps on the chat title). Watch the Skill calls with `adb logcat -s AGLoadSkillTool`: each call logs `load skill. Skill content:` followed by the card it loaded.

Run 2026-10-08 on the A55, build `1.0.20-dev`, Gemma-4-E2B-it on CPU, driven over `adb` (no diacritics in typed questions). All behaviour checks passed. The `prod` app was uninstalled first to free storage; its Gemma file was moved into `dev`.

### Behaviour

- [x] **Skills on the developer screen.** Open the developer screen. Expected: "Answer engine" lists "Card search" and "Skills (function calling)". Select "Skills (function calling)", force-stop `dev` and reopen. Expected: the developer screen still shows Skills selected.
- [x] **Answer from a Skill.** Engine Skills, model Gemma-4-E2B-it. Ask "Nejde proud, co mam delat?". Expected: logcat shows one `load_skill` call for `sample-blackout`; the answer follows the blackout card, in Czech, with a "Source" chip for it and no Guess warning.
- [x] **Images come from the loaded card.** Ask "Soused omdlel a nereaguje, co mam delat?". Expected: `sample-first-aid` is loaded; the recovery-position image is shown under the answer.
- [x] **Follow-up.** Right after the previous answer, ask "A co dal?". Expected: the model loads a Skill again (logcat) and answers from it with a "Source" chip, or replies "K tomu nemám informace." Never an unmarked answer without a source.
- [x] **No Skill, Guesses off.** Ask "Jak upect chleba?". Expected: no `load_skill` call; the answer is exactly "K tomu nemám informace." with no source and no Guess warning; no other text flashes up first.
- [x] **No Skill, Guesses on.** Switch Guesses on in settings and ask "Jak upect chleba?" again. Expected: an answer inside the Guess warning box, no source chip. Switch Guesses off again.
- [x] **Answer language.** Switch the phone language to English (the app follows it until a language picker exists; `adb shell cmd locale set-app-locales cz.app72h.asistent.dev --locales en-US` does it for the app alone) and ask "The water stopped running, what should I drink?". Expected: `sample-drinking-water` is loaded and the answer is in English. Switch back to Czech.
- [x] **Any model.** Engine Skills, model Qwen2.5-1.5B-Instruct. Ask "Nejde proud, co mam delat?". Expected: no crash; either a Skill is loaded and the answer has a source, or (no function calling) the answer is "K tomu nemám informace."

### Comparing the engines

Same model (Gemma-4-E2B-it), same five questions, a new conversation per question, phone unplugged, screen on. Latency: from tapping send to the first word, and to the last word. Battery: `adb shell dumpsys battery | grep "Charge counter"` (µAh) before and after the five questions; the difference is the charge used.

Questions: "Nejde proud, co mam delat?", "Soused omdlel a nereaguje, co mam delat?", "Kolik vody potrebujeme na den?", "Co si mam sbalit, kdyz musime odejit?", "Jak upect chleba?".

- [x] **Answer quality.** For each question and engine, note: right card(s), answer faithful to the card, length. Record which engine answered better.
- [x] **Skill calls.** For the Skill engine, note per question which Skills were loaded (logcat), and whether the choice was right.
- [x] **Latency.** Record first-word and full-answer times per question and engine.
- [x] **Battery.** Record the charge used for the five questions per engine.

| Question | Card search: card / first word / full | Skills: loaded / first word / full |
| --- | --- | --- |
| Nejde proud… | blackout / 10 s / 16 s | `sample-blackout` / 15 s / 22 s |
| Soused omdlel… | first aid + image / 10 s / – (label scrolled off) | `sample-first-aid` + image / 16 s / 19 s |
| Kolik vody… | drinking water / 7 s / 5 s* | `sample-drinking-water` / 13 s / 16 s |
| Co si mam sbalit… | emergency kit / 7 s / 12 s | `sample-emergency-kit` / 13 s / 22 s |
| Jak upect chleba? | no-information text, model not asked / 3 s / 0.1 s | none, no-information text / 9 s / 6 s |
| **Charge used** | 50 mAh | 50 mAh |

First-word times are measured by polling the screen (about ±2 s, from tapping send); full times are the app's own latency label, measured from when generation starts (* so it can be lower). The charge counter moves in 5 mAh steps, so the engines cannot be told apart on battery over five questions.

Notes from the run:

- Answer quality was the same: both engines found the right card every time and answered faithfully from it. Card search answers were sometimes a little fuller (first aid listed the steps); Skill answers stayed closer to the card's first sentences.
- Skills are about 5–6 s slower to the first word: Gemma first generates the `load_skill` call, then the answer.
- With Guesses off and an off-topic question, card search answers instantly without the model; the Skill engine still runs Gemma (about 6 s) just to find that no Skill fits.
- Follow-up "A co dal?" made Gemma load `sample-first-aid` again; the answer repeated the CPR steps.
- Qwen2.5-1.5B-Instruct with Skills never calls the tool: every answer is the no-information text (Guesses off). No crash.
- Guess with Gemma ("Jak upect chleba?", Guesses on) was shown in the Guess box but off-topic and with odd Czech, as in #5.

## #10 Preparation and tiers

Build and install `dev` from `Android/src`: `./gradlew :app:installDevDebug`. Start each check from a state with no chat model downloaded: delete the models in the chat's model picker, or clear the app's storage (Settings → Apps → 72h Asistent dev → Storage → Clear storage). The A55 has 8 GB of RAM, so it gets the Skills tier.

Partly run 2026-10-08 on the A55, build `1.0.20-dev`. To avoid downloading 2.9 GB again, the model folders were moved out of `/sdcard/Android/data/cz.app72h.asistent.dev/files` and back. The interrupted download was simulated: Qwen's model file in place, plus the first 50 MB of the embedding model as `granite-embedding-311m-r2_wi8fc.litertlm.gallerytmp`. Unticked items were not run.

- [x] **Preparation on first launch.** Open the app with no model downloaded. Expected: the Preparation screen, not the chat: a title asking to prepare the app while online, the download size (about 2.9 GB for Gemma-4-E2B-it with the embedding model), a Wi-Fi recommendation, one Download button, and the notice that the Assistant does not replace 112 and can be wrong.
- [x] **Advanced.** Tap "Advanced: choose another model". Expected: both models listed with size and RAM needed; Gemma-4-E2B-it selected and marked as recommended. Select Qwen2.5-1.5B-Instruct. Expected: the size above changes to about 1.9 GB.
- [ ] **Download survives leaving the app.** Tap Download, then go to the home screen for a minute. Expected: a download notification with progress; back in the app the progress bar has moved on.
- [ ] **Resume after losing the connection.** During the download, switch on airplane mode for 30 s, then off. Expected: the download continues from where it stopped (the percentage does not go back to 0) without tapping anything.
- [x] **Resume after closing the app.** During the download, swipe the app away from recent apps and open it again. Expected: the Preparation screen shows the same download continuing. (Passed with the simulated interruption: the worker skipped the finished model file, resumed the embedding model with HTTP 206 from byte 52428800, and the result was byte-identical to the original.)
- [x] **Done.** When the download finishes. Expected: the chat opens with the downloaded model. (First run: the chat opened on Gemma-4-E2B-it, which was not on the phone, because the developer screen's choice won. Fixed: a chosen model only wins when it is downloaded.)
- [x] **The chat opens with the best downloaded model.** In `dev`, with Gemma-4-E2B-it chosen on the developer screen, move its folder out of `files/` and reopen the app. Expected: the chat opens on Qwen2.5-1.5B-Instruct. Move it back and reopen. Expected: the chat opens on Gemma-4-E2B-it. A question in Czech is answered (Gemma-4-E2B-it uses the Skill engine; logcat `AGLoadSkillTool` shows the `load_skill` call).
- [ ] **Not enough space.** Check `adb shell df /sdcard`; temporarily fill storage so less than the download size plus 512 MB is free (e.g. `adb shell dd if=/dev/zero of=/sdcard/Download/fill bs=1m count=<MB>`), then tap Download. Expected: the download does not start, and a message says how much to free. Delete the file (`adb shell rm /sdcard/Download/fill`), come back to the app and tap Download. Expected: it starts.
- [x] **Weak phone.** On an emulator with 4 GB of RAM (or a phone with less than 6 GB, or `dev` with Weak phone on). Expected: the Preparation screen says the phone will use offline guides without AI and shows no Download button and no size; "Advanced" still lists the models. Run 2026-10-12 on the A55 with Weak phone on, build `1.0.20-dev` built with `-Pstudio.bundleRelease=false` (the sample Knowledge Base, after removing the synced Draft). Seen: "Váš telefon nemá dost paměti pro asistenta… Nic se nemusí stahovat.", no Download button and no size; "Advanced" lists both models.

## #11 Tips

Build and install `dev` from `Android/src`: `./gradlew :app:installDevDebug`. The bundled sample Knowledge Base has two Tips: drinking water and the emergency kit.

Partly run 2026-10-08 on the A55, build `1.0.20-dev`. The A55 has 8 GB of RAM, so the Tips reader needs an emulator. Unticked items were not run. Since 2026-10-12 the `dev` app can act as a weak phone instead: ⋮ → Developer screen → Weak phone (4 GB of RAM and no model, without deleting any; a bar at the bottom switches it off).

- [x] **Tips while the model loads.** Close the app from recent apps and open it again. Expected: under "the model is loading", a Tip with its title and text; after 12 s it fades to the other Tip. (The emergency-kit Tip showed in Czech. Gemma-4-E2B-it loaded in under 12 s, so the fade to the next Tip was not seen.)
- [x] **Tips reader on a weak phone.** On an emulator with 4 GB of RAM (or a phone with less than 6 GB) and no model downloaded. Expected: instead of Preparation, "Tips and guides" with a search field and every Knowledge Card, the Tips first and marked "Tip". Run 2026-10-12 on the A55 with Weak phone on, build `1.0.20-dev` built with `-Pstudio.bundleRelease=false` (the sample Knowledge Base, after removing the synced Draft). Seen: "Tipy a návody" with a search field and all four cards, the two Tips first, each marked "Tip".
- [x] **Search.** Type `voda`, then `pitna voda` (no diacritics), then a word that is in no card. Expected: the drinking water card; the same card; "Nothing found". Seen: `voda` and `pitna voda` found the drinking water card; `zirafa` gave "Nic nenalezeno. Zkuste jiné slovo."
- [x] **A card with images.** Open the first-aid card. Expected: the whole card with the recovery-position image and its description. Seen: the whole card with the recovery-position image and "Ukázkový obrázek: stabilizovaná poloha".
- [x] **Offline.** Switch on airplane mode and repeat the search and opening a card. Expected: everything works. Seen with the app's networking switched off (`cmd connectivity set-chain3-enabled true` and `set-package-networking-enabled false cz.app72h.asistent.dev`; airplane mode would cut wireless adb): search, the water card and the first-aid card with its image all worked.
- [x] **Advanced.** Tap "Advanced" at the bottom of the reader. Expected: Preparation's model list. Tap "Advanced" again to close it. Expected: back in the reader. Seen: Preparation's model list; tapping "Advanced" again went back to the reader.

## #12 Crisis essentials

Build and install `dev` from `Android/src`: `./gradlew :app:installDevDebug`. A chat model downloaded, unless an item says otherwise.

Partly run 2026-10-08 on the A55, build `1.0.20-dev`. Unticked items were not run.

- [x] **Emergency numbers in the chat.** In the chat, tap the red phone icon at the top left (where the back arrow was). Expected: a screen "Tísňová čísla" with 112, 150, 155 and 158, each with what it is for. Works in airplane mode and while the model is loading. (Airplane mode and loading not tried.)
- [x] **Dialling.** Tap 155. Expected: the phone's dialer opens with 155 filled in; nothing is called until the Citizen presses call.
- [x] **Emergency numbers before Preparation.** With no model downloaded, open the app. Expected: a red "Tísňová čísla" button at the top of Preparation; it stays visible while the screen scrolls. The same in the Tips reader (emulator with 4 GB of RAM). Tips reader part seen with Weak phone on: "Tísňová čísla" stays at the top while the list scrolls.
- [x] **Last conversation comes back.** Ask a question and wait for the answer. Force-stop the app (Settings → Apps → 72h Asistent dev → Force stop) and open it again. Expected: the question and answer are back, with their "Source" chips. A follow-up question continues from them. (Follow-up not tried.)
- [x] **New conversation.** Tap the new-conversation icon at the top right. Expected: the chat is empty. Force-stop and reopen. Expected: still empty; the old conversation does not come back.
- [ ] **Model unloads when idle.** Ask a question, then leave the app open without asking for 5 minutes. Expected: `adb logcat -s AGLlmChatScreen` shows `Unloading '…' after 300 s idle`. Ask again. Expected: the answer comes after the model loads again (a few seconds longer than usual), without an error. (The unload was seen twice, at 300 s; asking again was not run: the A55 locked itself.)
- [x] **Low battery.** Unplug and simulate a low battery: `adb shell dumpsys battery unplug` then `adb shell dumpsys battery set level 15`. Expected: above the question field, a warning that the battery is at 15 % with power-saving advice; it can be closed. `adb shell dumpsys battery set level 50` makes it disappear (not confirmed: the warning was gone after `reset`). Restore with `adb shell dumpsys battery reset`.

## #17 Draft Sync

Run against the Studio on a computer, over `adb reverse`, so no Firebase project is needed:

1. In `Studio/`: `npm run dev`; sign in as the dev Publisher and write the Assistant Instructions.
2. On the computer: `adb reverse tcp:8080 tcp:8080` (Firestore emulator) and `adb reverse tcp:5173 tcp:5173` (Studio dev server, which serves the images).
3. In `Android/src`: `./gradlew :app:installDevDebug -Pstudio.firebaseProjectId=demo-72h -Pstudio.firestoreUrl=http://127.0.0.1:8080`.

Run 2026-10-09 on the A55, build `1.0.20-dev` from Firebase App Distribution, against the real Studio (`happ-7b628`) instead of the emulators. "Failure keeps the Knowledge Base" was checked with airplane mode, since the live Studio cannot be stopped. Unticked items were not run.

- [x] **Built-in first.** In a fresh `dev` install, tap the Sync button (circling arrows) in the chat's top bar. Expected: "This phone has the Knowledge Base built into the app, no Draft yet."
- [x] **A change arrives.** In the Studio, edit a card's body and save. Expected: within about two seconds the top bar shows "Dev app: Draft <code>"; Dev app → Test on a phone shows the same code. On the phone tap Sync. Expected: "Synced…", and the dialog shows the same code. Ask a question about the card: the answer follows the new body.
- [x] **Nothing new.** Tap Sync again. Expected: "Already up to date."
- [x] **Assistant Instructions.** In the Studio, add "Always end with: Stay safe." to the Assistant Instructions; Sync; ask a question. Expected: the answer ends that way.
- [x] **Images.** Upload an image in the Studio, attach it to a card; Sync; ask about the card. Expected: the image is shown under the answer.
- [x] **Unfinished items stay out.** Add a card with only a title. Expected: Dev app → Test on a phone lists it under "Not on the phone yet"; Sync still works.
- [x] **Failure keeps the Knowledge Base.** Stop `npm run dev`, then tap Sync. Expected: "Sync failed, nothing changed: …"; questions are still answered from the Draft synced before.
- [x] **Survives a restart.** Force-stop `dev` and reopen. Expected: the Sync dialog still shows the synced Draft's code and time.
- [ ] **prod has no Sync.** In `prod`, the chat's top bar has no Sync button.

## #18 Releases and Citizen updates

`prod` may not use plain HTTP, so these run against a real Firebase project (`studio.firebaseProjectId` set), not the local emulators. The Studio checks (Releases, rollback) also run locally with `npm run dev`.

Not run on the A55 yet.

- [ ] **First Release.** As a Publisher, open Releases. Expected: "Release 1" with "First Release: … Knowledge Cards, …" and the unfinished items it leaves out. Cut it. Expected: it is listed under Earlier Releases with your name.
- [ ] **What changed.** Edit a card, add an App Text. Expected: Releases shows "Release 2" listing exactly those changes. With no change since the last Release it says "Nothing changed since Release N" and offers no cut button.
- [ ] **Authors cannot.** As an Author there is no Releases button.
- [ ] **Roll back.** Change a card's body and delete another card, then "Roll the Draft back to this" on Release 1. Expected: both cards are as in Release 1; each card's history shows the restore.
- [ ] **Bundled in the APK.** Build `prod` (`./gradlew :app:installProdDebug -Pstudio.firebaseProjectId=<id>`). Expected: the build says "The APK bundles Release N"; in airplane mode a fresh install answers from that Release.
- [ ] **Asked once at launch.** Cut a newer Release, then open `prod` online. Expected: "New guidance" dialog. Tap Later. Expected: no dialog on the next launches, only a badge (cloud icon with a dot) in the chat's top bar, or on the Tips screen.
- [ ] **Download.** Tap the badge, then Download. Expected: "The guidance is up to date."; the badge is gone; answers follow the new Release.
- [ ] **Offline.** Open `prod` in airplane mode. Expected: no dialog, no error.
- [ ] **Never half-replaced.** Cut a newer Release, start the download and switch on airplane mode during it. Expected: "The download failed. The guidance you had stays."; answers still follow the previous Release; the badge stays.
- [ ] **dev never asks.** `dev` shows no Release dialog or badge; its Sync button still Syncs the Draft.

## #19 Translations

Studio checks run locally with `npm run dev` (signed in as the dev Publisher); the phone checks Sync the Draft as in #17.

Not run yet.

- [ ] **Languages.** Open Languages in the top bar. Expected: Czech (cs) and English (en), English marked as the Fallback Language. As an Author the page has no controls, only "Only a Publisher adds languages…".
- [ ] **Add a language.** As a Publisher type `uk` and Add language. Expected: "Ukrainian (uk) added…"; every card and App Text in the tree gets an orange `uk` mark. `Ukrainian` or `en` again is refused with a message.
- [ ] **Fallback Language.** Set it to Czech. Expected: the list marks Czech; Releases lists "Fallback Language: cs" among the changes. Set it back to English.
- [ ] **Card side by side.** Open a card. Expected: a tab per language, missing ones dashed orange. Pick Czech in "Beside it" and the `uk` tab. Expected: the Czech card read-only on the left, an empty Ukrainian card on the right. Write a title and body, save. Expected: the `uk` mark leaves the card in the tree.
- [ ] **App Texts per language.** In the tree, App Texts lists Czech (cs), English (en) and Ukrainian (uk), the last with "152 to translate". Click Ukrainian. Expected: "App Texts / Ukrainian (uk)", two columns divided by a blue line: Czech greyed on the left (its language can be switched in the column head), empty orange fields on the right; no keys shown. Translate two, Save translations. Expected: the count drops to 150; "Only those still to translate" hides them.
- [ ] **Fix an existing language.** Click Czech (cs). Expected: English on the left, the Czech wording on the right, editable; a change saved shows in the app after Sync.
- [ ] **Export and import.** In Ukrainian, Export Czech (cs) as file. Expected: `app-texts-cs.json`, one `"key": "text"` per App Text. Have an LLM translate the texts, keeping keys and `{placeholders}`; Import Ukrainian (uk) from file… with the result. Expected: the right column fills in, a report says how many texts were taken and names any whose placeholders differ (field framed red); nothing is saved until Save translations. A `.txt` of `key = text` lines imports the same way.
- [ ] **New language from the tree.** As a Publisher, App Texts → New language… → `de`. Expected: German (de) appears in the list and opens, every row orange. Authors have no New language… button.
- [ ] **On the phone.** Sync the `dev` app. Expected: the language picker offers Українська; picking it shows the two translated App Texts in Ukrainian and everything else in English; a question about the translated card is answered from its Ukrainian version.

## #22 Citizen Profile (About Me)

Run on the A55 (`dev`, Gemma-4-E2B-it on CPU, Skill engine) on 2026-10-09, except where marked.

- [x] **In the answer settings.** Settings (gear) → O mně. Expected: the intro, an empty box with the example placeholder, `0 / 500`, the note that the text stays only on this phone, "Použít v odpovědích" off and greyed.
- [x] **Filling switches it on.** Type a sentence, close, open again. Expected: the text is kept, the counter shows its length, the switch is on.
- [x] **Used to order card steps only.** With "Jsem učitelka v mateřské škole." on, ask "Stoupá voda u školky, co mám dělat?". Expected: the flood card's steps and image, with its source; nothing that is not in the card.
- [x] **Kept off backup.** `adb shell run-as cz.app72h.asistent.dev ls files/datastore` lists `citizen_profile.pb`; `backup_rules.xml` and `data_extraction_rules.xml` exclude it (`CitizenProfileBackupTest`).
- [x] **Preparation step.** Simulated the end of Preparation by writing the offer flag into `citizen_profile.pb` (no model deleted). Expected: "O mně" with Přeskočit and Pokračovat before the chat. Pokračovat saved the text with the switch on and opened the chat; after a relaunch the step was gone. Přeskočit opened the chat, kept the earlier profile and also cleared the step. Tips-only phones were not tried (they never reach the chat).
- [x] **Card search engine.** Developer screen → Card search, Gemma kept. Same flood question: the flood card's steps, image and source. With the profile switched off the answer was much the same (also "školy", which comes from the question), so this question shows no visible difference; the prompt itself is covered by `CitizenProfileTest`.

## #23 Accelerator (CPU/GPU) in Answer Settings

Run on the A55 (`dev`, Gemma-4-E2B-it, Skill engine) on 2026-10-09. The backend was read from logcat (`Preferred backend`).

- [x] **Off on a fresh install.** Settings (gear) → "Použít grafický čip (GPU)" with its description, switched off; answers labelled "Model on CPU". (Not a fresh install: the setting had never been saved, which reads the same.)
- [x] **On gives a bad answer.** Switched on: the switch greys out, "Spouštím model", GPU backend. "Stoupa voda, co mam delat?" got "I don't have information about this." (in English, no card), labelled "Model on GPU". No longer the repeated-token garbage seen before LiteRT-LM 0.17.1, but still wrong.
- [x] **Off gives a normal answer.** Switched off: CPU backend, reloaded in under a second (no loading screen: CPU had been loaded before). The same question got the flood card's steps, image and source, labelled "Model on CPU".
- [x] **Survives a restart.** With it on, force-stopped and reopened: the switch is on, Gemma loads on GPU.
- [x] **Kept when switching models.** With it on, Developer screen → Qwen2.5-1.5B-Instruct: loads on GPU. Back to Gemma, switched off: CPU.
- [x] **CPU-only model falls back.** Covered by `ChooseAcceleratorTest` (the bundled allowlist lists `cpu,gpu` for every model).
- [x] **No model settings gear.** The chat's top bar has New conversation, Sync, language and Settings; no slider (Tune) button.
- [x] **Greyed out while loading.** Tapping the switch while Gemma loaded did nothing. Not tried during an answer.

## #27 App top bar and polish

Run on the A55 (`dev`) on 2026-10-10, except where marked.

- [x] **Uncluttered bar.** The chat's top bar shows only emergency numbers (left), the title, the model chip (`dev`), New conversation and ⋮.
- [x] **The menu.** ⋮ lists Sync the Draft (`dev`), Jazyk, Nastavení odpovědí and O mně, each with an icon; each opens its dialog. About Me is no longer inside Answer Settings.
- [x] **Brand colours.** The title is in the theme's primary colour (the logo's navy family), not the old orange task colour.
- [ ] **New launcher icon.** The home screen and app drawer show the 72h bubble on navy; themed icons (Android 13+) show the monochrome bubble. The splash screen shows the bubble on a navy circle.
- [ ] **prod: no model chip.** In `prod` the title has no model chip. (Not on the A55: only `dev` is installed; compiled only.)
- [ ] **prod: postponed Release.** With a Release postponed ("Později"), ⋮ has a dot and the item "Nové informace ke stažení" with a dot; it opens the Release dialog.

## #28 Studio polish and phones

Run in Chromium against `npm run dev` (emulators, seeded sample cards) at 1440×900 and 390×844 on 2026-10-10, except where marked.

- [x] **Navy top bar.** The logo and "72h Studio", then Dev app, Languages, Releases and Team as tabs (the open one lit), then the member's initial and name. The member's name, role, the Studio language and Sign out are in the menu under the initial; it closes on Escape or a click elsewhere.
- [x] **Card tabs.** Over a card, the language tabs are one segmented control; the open one is white, a missing one has an orange dot.
- [x] **Card rails.** (Redesign, run at 1920×900.) The card sheet holds only the title and the body. At the top of the page the languages, Beside it and Save sit above the sheet, the formatting tools above the text. One turn of the wheel docks them control by control, the page holding still until they are in place: the toolbar into the panel right of the sheet (above the settings), the formatting tools into a column left of it; what was turned meanwhile is scrolled afterwards. Back at the top they return on their own. A page too short to scroll keeps them on top.
- [x] **Beside it.** The language beside is right of the card, under a hatched "Read only" band with Swap and Hide; opening its tab swaps the two instead of closing it. Nothing docks: the card, the language beside and the settings each scroll on their own, the page does not.
- [x] **History.** Under the settings, a long history scrolls on its own; the settings stay whole.
- [x] **App Texts.** One row per text beside the language translated from, a progress bar; Save, Discard, the filter, Export and Import dock into the panel on the right the same way.
- [x] **Phone card settings.** On a phone a card's folder, keywords, switches, images and Beside it are under the grip below the sticky toolbar; tapping it or pulling it down opens them.
- [x] **No sideways scrolling on a phone.** At 390 px wide, the page is never wider than the screen on: a card, a card beside another language, Assistant Instructions, translating Studio Texts, Releases, Languages, Team, Dev app, Deleted items.
- [x] **Tree drawer.** On a phone the tree is behind the ☰ button; it opens over the editor with a dimmed backdrop, closes with Close, a tap on the backdrop or opening an item.
- [x] **Places row.** On a phone, Dev app, Languages, Releases and Team are one row under the bar that scrolls sideways; the open one scrolls into sight.
- [x] **Sign-in page.** The logo above the form, on a white sheet on navy.
- [x] **Moving without dragging.** A card's "In" and a folder's "Inside" choose the folder (no drag needed on a touch screen).
- [ ] **On a real phone.** Open the deployed Studio on a phone: sign in, open a card from the drawer, edit and save it, upload an image.

## #29 Feedback

Run in Chromium against `npm run dev` at 1440×900 and 390×844 on 2026-10-10, signed in as the seeded Publisher, except where marked.

- [x] **Three steps.** Send feedback → "A suggestion" or "A bug" → "The Studio" or "The app" → the text → Send. Back returns one step; Send stays greyed while the text is empty. Expected: "Thanks, sent. The Publishers will look at it."
- [x] **The Publishers' page.** Feedback (Publisher tab) shows a count of new items; the page lists them newest first with kind, what it is about, the text, who sent it, when and which page was open. Kind, About and Status filter it (Status starts at New).
- [x] **Mark done.** Mark done drops the item from New and the count; Status: Done shows it greyed, with "Mark new again".
- [x] **Rules.** `test/feedback.test.ts`: Authors cannot read any Feedback; nobody changes its text or deletes it; it is created only as new, in the sender's own name, now, in the expected shape.
- [ ] **As an Author.** Join through the invite link as an Author: Send feedback works, there is no Feedback tab.
- [ ] **Live.** After the rules are deployed to `happ-7b628`, send one from the live Studio and see it as a Publisher.

## #30 Team manual (Help)

Run in Chromium against `npm run dev` at 1280×800 and 390×844 on 2026-10-10, except where marked.

- [x] **Help page.** Help (last tab) opens the manual: title, intro, contents linking to each section, text with screenshots; numbered pink boxes match the numbers in the text. A picture opens full size in a new tab.
- [x] **Language.** With the Studio language Czech the manual is Czech; with English (or any other language) it is English.
- [x] **Publisher sections.** Releases, The team, Languages and The Feedback page come after "For Publishers only" and only for Publishers. (As an Author: not tried yet.)
- [x] **Phone.** At 390 px the manual is one column, phone screenshots narrower, no sideways scrolling.
- [x] **Screenshots retake.** `npm run manual:screenshots` against fresh emulators writes the 18 Studio pictures; the 3 app pictures come from the A55 (dev, Czech).
- [ ] **As an Author.** Join as an Author: the manual has no Publisher sections.

## #35 Sources under an answer and in the Tips reader

Build and install `dev` from `Android/src`: `./gradlew :app:assembleDevDebug`. Phone language Czech, Guesses off, the sample Knowledge Base (every card has one Source with a web address) unless an item says otherwise.

Run 2026-10-11 on the A55, build `1.0.20-dev` (built with `-Pstudio.firebaseProjectId=happ-7b628`, Gemma-4-E2B-it on CPU), against the live Draft `45f190f4`. Its only card, "Povodeň: co dělat, když stoupá voda", was given the Source "HZS ČR: Povodně" (`https://www.hzscr.cz/`) for this, so the texts seen differ from the sample's.

- [x] **Under an answer.** Ask "Nejde proud, co mam delat?". Expected: under the answer, after the "Zdroj: …" chip, "Odkud návod pochází:" lists "[UKÁZKA] HZS ČR: Příručka pro přežití" as an underlined link, then "Odkazy se otevřou jen s připojením k internetu."
- [ ] **Two source cards, each Source once.** Ask a question that finds two cards with the same Source. Expected: that Source is listed once.
- [x] **The link opens the browser.** (Online part passed: Chrome opened hzscr.gov.cz. Airplane mode not tried yet.) With internet on, tap the Source. Expected: the browser opens https://www.hzscr.cz/. With airplane mode on, the browser opens and shows its own offline page; the app does not crash.
- [x] **In the card.** Tap the "Zdroj: …" chip. Expected: the whole card ends with the same Sources and note.
- [x] **Tips reader.** On a Tips-only phone (or after choosing Tips only in Preparation), open any card. Expected: the card ends with its Sources and the note. Seen with Weak phone on: the first-aid card ends with "Odkud návod pochází:", its two Sources and "Odkazy se otevřou jen s připojením k internetu."
- [ ] **English.** Switch the app to English. Expected: "Where this guidance comes from:", the English label and "Links open only with an internet connection."
- [ ] **No Sources for a Guess or no information.** Ask "Jak upect chleba?" with Guesses off, then on. Expected: neither answer shows any Sources. (Guesses off passed: "I don't have information about this." with no Sources. Guesses on not tried yet.)
- [ ] **Not in the prompt.** Ask "Nejde proud, co mam delat?" with the Skill engine and watch `adb logcat -s AGLoadSkillTool`. Expected: the loaded card has no Source label or address.

## #37 Citizen Profile points out the step that matters most

Build and install `dev` from `Android/src`: `./gradlew :app:assembleDevDebug`. Phone language Czech, Guesses off, Shorter answers on, the sample Knowledge Base unless an item says otherwise.

The first version only asked the model to "fit the wording to this person". On the A55 (Gemma-4-E2B-it on CPU) it changed nothing: answers with and without a senior profile were word for word the same. Eleven framings were then tried with a throwaway build that read the framing from a file. Asking for a rewrite ("short sentences, everyday words") trimmed the card for a teacher just as much as for a senior, so it came from the instruction, not the person. Asking the model to write its own sentence about the person gave broken Czech ("jste 82 let", "drželste"). Asking for the extra line only when it matters was ignored. What worked: the card steps as written, then one line starting with the `assistant.mostImportant` App Text and a card step copied word for word.

Run 2026-10-11 on the A55, build `1.0.20-dev` (built with `-Pstudio.firebaseProjectId=happ-7b628`), Skill engine. It bundles Release 1, whose only card is the flood card, so the question was "Stoupa voda, co mam delat?" and the profile "Je mi 82 let, bydlim sama a spatne vidim." (typed over adb, so without diacritics).

- [x] **Senior.** With the profile on, ask the question. Expected: the card steps as written, then "Pro vás je nejdůležitější:" and one step from the card, word for word; nothing that is not in the card. Seen: all 5 steps, then "Pro vás je nejdůležitější: odejděte na vyvýšené místo a volejte 112."
- [x] **Profile off.** Switch About Me off and ask again. Expected: no "Pro vás je nejdůležitější" line. Seen: the usual shortened answer.
- [x] **Card search engine.** Repeat on card search (developer screen). Expected: the same. Seen with the profile "Jsem ucitelka v materske skole.": all 5 steps, one per line, then "Pro vás je nejdůležitější: Pokud voda vniká do domu, odejděte na vyvýšené místo a volejte 112."
- [x] **English.** Switch the app to English and ask "Water is rising, what should I do?". Expected: the line starts with "What matters most for you:". Seen on card search: "… If water enters your home, move to a higher place and call 112. What matters most for you: Move to a higher place and call 112." The card is Czech only; translated, the answer left out step 5 (tap water).
- [x] **Hint.** Open About Me. Expected: the intro says the Assistant points out the step that matters most to you and adds nothing of its own. Seen in Czech: "Asistent vám podle toho u každého návodu připomene krok, který je pro vás nejdůležitější. Nic dalšího si nevymýšlí." (English not seen yet.)
- [ ] **A Release without the App Text.** With a Knowledge Base whose App Texts lack `assistant.mostImportant`, the line starts with the sample's text (it falls back like the other App Texts).

## #39 My needs in About Me, and Need texts in answers

Build and install `dev` from `Android/src`: `./gradlew :app:assembleDevDebug`. Phone language Czech, Guesses off. Since 2026-10-12 the sample Knowledge Base has the Need "[UKÁZKA] Omezená pohyblivost" (example profiles "je mi 80 let", "chodím o holi", "jezdím na vozíku", "špatně chodím") with texts on the blackout and emergency-kit cards, so a build with `-Pstudio.bundleRelease=false` and no synced Draft needs nothing in the Studio. Otherwise create in the Studio Draft a Need "Omezená pohyblivost" with the example profiles "je mi 80", "chodím o holi" and "jezdím na vozíku", give a card a text for it (e.g. on the flood card: "Požádejte sousedy, ať vám pomohou na vyvýšené místo."), and Sync the Draft.

Run 2026-10-12 on the A55, build `1.0.20-dev` with the sample Knowledge Base (`-Pstudio.bundleRelease=false`, no synced Draft), Gemma-4-E2B-it on CPU, profiles typed over adb (no diacritics). Unticked items were not run.

- [x] **The list.** Open About Me. Expected: "Moje potřeby" lists every Need of the Knowledge Base by name, unticked; nothing at all when the Knowledge Base has no Needs. Seen: "[UKÁZKA] Omezená pohyblivost", unticked.
- [x] **Pre-ticked from the profile.** Write "Je mi 82 let a bydlím sama." and close. Expected: the dialog stays open with "Omezená pohyblivost" ticked and the note asking to check it; closing again closes it. A profile like "Jsem učitelka." ticks nothing and closes at once. Watch `adb logcat -s AGAboutMeViewModel` for errors. Seen with "Je mi 82 let, bydlim sama a chodim o holi.": ticked, with "Podle toho, co jste napsali, jsme zaškrtli…". "Jsem ucitelka v materske skole." closed at once. But "Jsem ucitelka." and "Pracuji jako ridic autobusu." were ticked too: #44.
- [x] **Never unticks.** Untick the Need and close. Expected: it stays unticked, also after reopening and closing again. Change the text to "Jsem učitelka." and close: still unticked; ticked Needs stay ticked. Seen: unticked, closed and reopened with the same text, it stayed unticked. (A changed text is matched anew; see #44 for short texts that wrongly match.)
- [x] **In both engines.** With the Need ticked, ask a question the card answers, on the Skill engine and on card search (developer screen). Expected: the answer uses the Need text; in `adb logcat` the prompt or loaded Skill has "## Omezená pohyblivost" and the text after the card body. Skills seen: logcat `AGLoadSkillTool` showed "## [UKÁZKA] Omezená pohyblivost" and the text after the blackout card; Gemma did not use it in the answer. Card search has no prompt logging; its prompt is covered by `NeedsTest`.
- [x] **Not ticked, not sent.** Untick the Need (or switch About Me off) and ask again. Expected: neither the Need's name nor its text in the prompt or answer. Seen on Skills: the loaded card had no "Omezená pohyblivost".
- [x] **In the card.** With the Need ticked, open the card from the answer's source chip. Expected: under the body, a section "Omezená pohyblivost" with the text. Seen: a section under the heading "[UKÁZKA] Omezená pohyblivost" after the body. (It was plain text; now a heading like the card's own.)
- [x] **Tips reader.** On a Tips-only phone (or Tips only in Preparation), open About Me from the Tips reader. Expected: "Moje potřeby" is there and nothing is ticked after saving a profile; tick the Need by hand and open the card: it shows the section. Seen with Weak phone on: "Moje potřeby" is there; "Je mi 90 let a jezdim na voziku." ticked nothing; ticked by hand, the blackout card showed the section.
- [ ] **After Preparation.** On a fresh install, the "About Me" step after Preparation pre-ticks the same way on Continue.
- [ ] **Need gone after Sync.** Delete the Need in the Studio and Sync. Expected: About Me no longer lists it and answers no longer get its text.
- [ ] **New Need after Sync.** Without changing the profile text, add a second Need in the Studio whose examples fit the profile, and Sync. Open and close About Me. Expected: only the new Need gets ticked; a Need unticked earlier stays unticked. Restoring a deleted Need the same way suggests it again.
- [x] **Card search unchanged.** Ask the same question with and without the Need ticked. Expected: the same source cards. Seen: "[UKÁZKA] Výpadek proudu" as the source with and without the Need ticked.

## #41 Sign in and run a Test Run (dev app)

Build and install `dev` from `Android/src` on a machine with the Studio's `Studio/.env.production.local` (the build takes the project and web API key from it): `./gradlew :app:installDevDebug`. Deploy the Studio's rules first. Gemma-4-E2B-it downloaded. In the Studio, write a Test Set "Výpadek proudu" with two Test Cases: "Nejde proud, co mám dělat?" (cs, expected card the blackout card) and "Jak upéct chléb?" (cs, asked as a Persona "Senior" with the profile "Je mi 80 let, bydlím sám a chodím o holi."). The ⋮ menu has Tests and Developer screen (dev only); 7 quick taps on the chat's title still open the developer screen too.

Run 2026-10-12 on the A55, build `1.0.20-dev`, against the Studio's local emulators (`adb reverse tcp:8080 tcp:8080` and `tcp:9099`, built with `-Pstudio.firebaseProjectId=demo-72h -Pstudio.firebaseApiKey=demo-key -Pstudio.firestoreUrl=http://127.0.0.1:8080 -Pstudio.authEmulatorUrl=http://127.0.0.1:9099 -Pstudio.bundleRelease=false`), seeded by `scripts/seed-dev.mjs` plus a Test Set "Výpadek proudu" ("Nejde proud, co mam delat?" expecting `sample-blackout`; "Jak upect chleba?" as the Persona "Senior": "Je mi 80 let, bydlím sám a chodím o holi.") and a Draft with the Need "Omezená pohyblivost". Offline was simulated by stopping the emulators mid-run (removing `adb reverse` does not cut connections already open). All items passed.

- [x] **No key, no sign-in.** In a build without `studio.firebaseApiKey`, open the developer screen. Expected: "Studio account" says the build cannot sign in; the rest of the screen and the app work as before. Seen with `Studio/.env.production.local` moved aside: "This build cannot sign in: …"; the rest of the screen as before.
- [x] **prod has none.** In `prod` nothing opens the developer screen (#6), so there is no sign-in. Checked in the `prod` APK instead of on the phone (it opens on Preparation without its own model download): no developer screen, Tests or sign-in classes, no "Studio account" text, no Studio fields in its BuildConfig; only the shared core's sign-in class, which nothing in `prod` calls.
- [x] **Wrong password.** Sign in with a wrong password. Expected: "Wrong email or password."; still signed out. Seen.
- [x] **Not a member.** Sign in with an account that has no Studio profile, or a removed Author. Expected: "This account is not a member of the Studio team." Seen for an account with no Studio profile, and for a member marked removed (who also got "Could not read the Test Sets: The Studio refused: …" while still signed in).
- [x] **Sign in.** Sign in with your Studio account. Expected: "Signed in as <name> (<email>)", a Tests and a Sign out button. Force-stop the app and reopen the developer screen: still signed in. Seen; after reinstalling over an expired emulator account, Tests said "Could not read the Test Sets: Not signed in to the Studio." and the developer screen showed the sign-in form again.
- [x] **Tests list.** Tap Tests. Expected: the Studio's Test Sets by name (a Test Set being deleted is not listed); the chat's model is ticked, Card search, CPU and Guesses Off are ticked; the configurations below list what will run. Ticking Skills adds a Skills configuration only for Gemma. Seen: with Gemma and Qwen ticked and both engines, three configurations, Skills only for Gemma.
- [x] **Run.** Choose the Test Set, tick Skills and Card search, tap Run. Expected: "Loading the model for …", then "Answer 1 of 4" with the configuration and the question, the bar moving on; the screen does not turn off; back does nothing; at the end "Done. Answers uploaded: 4". The Firestore console has `testRuns/<id>` with the Test Set, both configurations, the Knowledge Base hash, the app version and "samsung SM-A556B", and four documents in its `answers`: the blackout answer with `sourceCards` holding the blackout card and `expectedCardsFound` true; the bread answer with `isNoInformation` true, `persona` "senior" and `needs` holding the Needs the Senior profile matches (if the Draft has such Needs); `firstWordMs` and `totalMs` filled in. Seen with 3 configurations × 2 Test Cases: "Done. Answers uploaded: 6"; every field filled in; the Senior answers had `needs` ["limited-mobility"].
- [x] **Fresh conversation.** The bread answer (asked right after the blackout one) is the no-information text, never a follow-up of the blackout card. Seen.
- [x] **Accelerator.** Run one Test Case with GPU ticked only. Expected: `adb logcat | grep -i backend` shows the GPU backend loaded; afterwards a chat question runs on the Accelerator set in Answer Settings again. Seen: logcat "Preferred backend: …Backend$GPU" during the run (the answer was garbage text, the A55 GPU problem); the next chat question loaded "Preferred backend: CPU" and answered normally.
- [x] **Cancel.** Start a run and tap "Cancel the run" during an answer. Expected: "Cancelled. Answers uploaded: N"; the Studio has exactly N answers; the chat answers normally afterwards. Seen: the cancelled run kept exactly its first 2 answers.
- [x] **Offline.** Switch Wi-Fi and data off during a run. Expected: after the current answer, "Upload failed (…). Trying again, attempt N."; switch them on: the run goes on, and no answer is missing or doubled. Seen with the emulators stopped mid-run: "Answer 2 of 6" stayed on screen with "The Studio cannot be reached. Trying again (attempt N)"; after they came back the run went on to "Done. Answers uploaded: 6", no answer doubled. Restarted without the run, the Studio refused the next answer and the run stopped with its reason.
- [x] **Crash.** Force-stop the app during a run. Expected: the answers uploaded before stay; at most the one being written is missing. Seen: force-stopped at answer 3 of 6; answers 1 and 2 stayed.
- [x] **Signed out.** Sign out. Expected: the Tests button is gone; the chat works as before. Seen: the sign-in form instead of the Tests button; the stored account file is gone.
