# The team manual

The Studio's Help page (`HelpPanel.tsx`): how Authors and Publishers use the
Studio and the dev app. The text is plain data, `en.ts` and `cs.ts`; a
switch at the top picks one (remembered in the browser), starting with Czech
for the Studio language `cs` and English for any other. Sections marked
`publisher` are shown only to Publishers. Keep both files saying the same.

The pictures are in `public/manual/`, numbered pink boxes showing where to
click.

## Retaking the Studio screenshots

After the Studio's UI changes, on fresh emulators (the script creates and
deletes a card and sends Feedback):

```sh
npx playwright install chromium   # once
npm run dev                       # one terminal
npm run manual:screenshots        # another
```

`scripts/manual-screenshots.mjs` signs in as the seeded Publisher and writes
`studio-*.png` and `publisher-*.png`. The Studio is shown in English, so the
Czech text names its buttons in English too.

## Retaking the app screenshots

`app-menu.png`, `app-sync.png` and `app-settings.png` come from a phone
running the `dev` app (Czech, the chat open):

1. `adb exec-out screencap -p > app-….png` with the ⋮ menu open, the Sync the
   Draft dialog open, and Answer settings open.
2. Find what to box with `adb shell uiautomator dump` (bounds in pixels).
3. Draw the boxes as in the Studio ones (`#e5007d`, 3 px, numbered badge) and
   scale the picture to 540 px wide.
