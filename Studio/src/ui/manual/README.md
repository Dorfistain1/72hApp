# The team manual

The Studio's Help page (`HelpPanel.tsx`): how Authors and Publishers use the
Studio and the dev app. The text is plain data, `en.ts` and `cs.ts`; a
switch at the top picks one (remembered in the browser), starting with Czech
for the Studio language `cs` and English for any other. Sections marked
`publisher` are shown only to Publishers. Keep both files saying the same.

The pictures are in `img/`, with numbered pink boxes showing where to click.
The build gives each a content hash in its file name, so a retaken picture is
never shown from a browser cache.

## Retaking the Studio screenshots

After the Studio's UI changes, on fresh emulators (the script creates and
deletes a card and sends Feedback):

```sh
npx playwright install chromium   # once
npm run dev                       # one terminal
npm run manual:screenshots        # another
```

`scripts/manual-screenshots.mjs` signs in as the seeded Publisher and writes
`studio-*.png` and `publisher-*.png`, including Sources, Needs, Test Sets,
Personas, Test Run results, Ratings and Release export. The Studio is shown in English. The
Czech text still names the Studio's buttons as the Studio shows them in Czech
(its built-in Studio Texts); `test/manual.test.ts` checks it. The dev app's
own menu (Sync the Draft, Sync) is English only, so it stays English.

## Retaking the app screenshots

`app-menu.png`, `app-sync.png` and `app-settings.png` come from a phone
running the `dev` app in Czech, on a **new conversation** (no messages, so
nothing from earlier chats shows):

The additional Sources, My needs, Studio sign-in and Test Run captures are
tracked in [issue #46](https://github.com/Dorfistain1/72hApp/issues/46) for
a machine with a connected phone and ADB. Retake the existing three at the
same time so all app images show the polished UI.

1. Hide notification icons: `adb shell settings put global sysui_demo_allowed 1`,
   then `adb shell am broadcast -a com.android.systemui.demo -e command enter`
   and `… -e command notifications -e visible false` (`… -e command exit`
   afterwards).
2. `adb exec-out screencap -p > app-….png` with the ⋮ menu open, the Sync the
   Draft dialog open, and Answer settings open.
3. Paint over the phone's real status bar (the top 100 px at 1080 px wide)
   with a neutral one: 12:00, full signal, Wi-Fi and battery. Samsung phones
   ignore demo mode's clock and battery.
4. Find what to box with `adb shell uiautomator dump` (bounds in pixels),
   draw the boxes as in the Studio ones (`#e5007d`, 3 px, numbered badge) and
   scale the picture to 540 px wide.
