import type { Manual } from './types';

export const en: Manual = {
  title: 'How to use the Studio and the app',
  intro:
    'The Studio is where our team writes everything the 72h app tells people in a crisis. What you save here is the Draft: the team sees it in the dev app on their phones straight away. Citizens only ever get a Release, a frozen copy of the Draft that a Publisher approves.',
  contents: 'Contents',
  forPublishers: 'For Publishers only',
  sections: [
    {
      id: 'sign-in',
      title: 'Signing in',
      blocks: [
        {
          p: 'You join with an **invite link** from a Publisher. Open it, fill in your name, email and a password, and you are an Author. After that, sign in at the Studio address with the same email and password.',
        },
        {
          img: 'studio-signin',
          alt: 'The sign-in page with fields for email and password',
          caption: '1 Your email, 2 your password, 3 Sign in.',
        },
        { note: 'Forgot your password, or the invite link says it is not active? Ask a Publisher.' },
      ],
    },
    {
      id: 'around',
      title: 'Finding your way around',
      blocks: [
        {
          img: 'studio-overview',
          alt: 'The Studio after signing in, with the tree on the left and the navy bar on top',
          caption:
            '1 The tree: every card, image and text. 2 The Studio’s pages: the dev app, languages (and for Publishers Releases, Team and Feedback). 3 Send feedback. 4 Your account.',
        },
        {
          list: [
            '**Knowledge Cards**: the cards, sorted into topic folders. Click a card to open it.',
            '**Images**: every uploaded image. A card shows the ones attached to it.',
            '**Assistant Instructions** and **App Texts**: what they are is in What is what.',
          ],
        },
        {
          p: 'Click your initial in the top right corner to see your role, to switch the **Studio language** (the language this Studio and this manual are shown in) and to sign out.',
        },
        { img: 'studio-account', alt: 'The account menu with the Studio language and Sign out' },
        {
          p: 'On a phone, the tree hides behind the ☰ button (1). The Studio’s pages are a row under the bar that you can swipe sideways (2).',
        },
        { img: 'studio-phone', alt: 'The Studio on a phone, with the ☰ button and the row of pages', phone: true },
        { img: 'studio-phone-tree', alt: 'The tree open on a phone, with Close at the top', phone: true },
      ],
    },
    {
      id: 'what',
      title: 'What is what',
      blocks: [
        {
          p: 'Everything the app knows and says is edited here. Together it is called the **Knowledge Base**:',
        },
        {
          list: [
            '**Knowledge Cards**: short, vetted guidance on one topic each (what to do in a blackout, how to store water), with keywords and optionally images. The Assistant answers **only** from the cards, unless the Citizen switches on Guesses (below).',
            '**Tips**: cards marked **Show as a Tip**. A Tip is shown on its own, without a question: one after another while the Assistant loads, and first in the list on phones too weak to run the Assistant, where Citizens read and search the cards themselves. Mark a card as a Tip when it is worth reading even without asking.',
            '**Assistant Instructions**: one text per language that tells the Assistant how to answer every question: its tone, how long, what to stress. They hold no guidance; crisis advice belongs in cards. A change affects every answer, so agree on it with the team first.',
            '**App Texts**: the words of the app’s buttons, menus and messages, per language. Those under Studio are the **Studio Texts**, the words of this Studio; they never reach the phones.',
          ],
        },
        {
          p: 'When no card covers a question, the Assistant says it does not know. Only a Citizen who switches on **Guesses** in Answer settings gets an answer from the Assistant’s own knowledge, with a clear warning that it is a Guess. A question with no card is a gap to fill with a new card.',
        },
        {
          note: 'Whatever is not translated into the Citizen’s language (a card, an App Text, the Assistant Instructions) is shown in the **Fallback Language** (English unless a Publisher changes it).',
        },
      ],
    },
    {
      id: 'write',
      title: 'Writing a card',
      blocks: [
        {
          steps: [
            'Open the folder the card belongs in (or any card in it).',
            'Click **New card** next to Knowledge Cards (1).',
            'Type the title (2) and press Enter. The new card opens.',
          ],
        },
        { img: 'studio-new-card', alt: 'A new card’s title being typed in the tree' },
        { img: 'studio-card', alt: 'An open card with its parts marked' },
        {
          list: [
            '**1 Title**: short and plain, as a person in trouble would search for it.',
            '**2 Keywords and synonyms**: other words people use for the same thing (blackout, power cut, no electricity). They help the Assistant find the card. Type a word and press Enter.',
            '**3 Show as a Tip**: makes the card a Tip (see What is what). A Tip gets a yellow-and-black band.',
            '**4 Images**: attach an uploaded image, or upload a new one.',
            '**5 The body**: the guidance. **Steps** makes a numbered list, **Bullets** a plain list, **Heading** a heading.',
          ],
        },
        {
          p: 'To move a card to another folder, choose it in **In** in the panel beside the card, then save. On a computer you can also drag it in the tree.',
        },
        { note: 'Write only vetted guidance. The Assistant answers only from the cards, so whatever a card says, the app says.' },
      ],
    },
    {
      id: 'images',
      title: 'Images',
      blocks: [
        {
          steps: [
            'In a card, click **Upload new…** under Images and pick the file. It is attached to the card.',
            'Write **what the image shows** under it. Citizens who cannot see it have this read out to them.',
            'Save the card.',
          ],
        },
        {
          p: 'To use an image that is already uploaded, choose it in the Images list of the card. Open an image in the tree to rename it or to see which cards show it.',
        },
      ],
    },
    {
      id: 'sources',
      title: 'Sources and Verified on',
      blocks: [
        {
          p: 'Every card should say where its guidance comes from. Under **Sources** in the panel beside the card, click **Add a Source** and give it a label, e.g. “HZS ČR: Příručka pro přežití”, and its web address if it has one. The label is translated like the card: switch the card’s language to write it in another one. Use the arrows to put the most important Source first.',
        },
        {
          p: 'The app shows the Sources under an answer that used the card, and the web address opens when the phone is online. The Assistant never reads them, so a Source cannot change what it says.',
        },
        {
          p: '**Verified on** is the day you last checked the card’s facts against its Sources. Click **Verified today** after such a check, then save. Saving does not change the date by itself.',
        },
        {
          list: [
            'A check means reading the card next to its Sources and confirming that every fact, number and step still matches them.',
            'Fixing a typo, rewording or translating is not a check: leave the date as it is.',
            'A Source that changed? Update the card first, then mark it verified.',
          ],
        },
        {
          p: 'The tree marks a card with **no Source** or **not verified** (never, or not for over 12 months). **To check** next to Knowledge Cards lists only those cards; **Show all** brings the whole tree back.',
        },
        { note: 'Neither mark stops a Release, but a card that cites nothing is hard for the city or IZS to trust.' },
        { img: 'studio-card-sources', alt: 'The card settings with Sources and the Verified on date' },
      ],
    },
    {
      id: 'needs',
      title: 'Needs',
      blocks: [
        {
          p: 'Guidance often depends on who reads it. A **Need** is a kind of situation that changes it, e.g. limited mobility or a small child. Each card can hold its own text for a Need; the app adds it to the card only for Citizens who ticked that Need in **My needs**, and the Assistant then uses it like the rest of the card.',
        },
        {
          p: '**Needs** in the top bar lists every Need, with its name and example profiles in each language and how many cards have text for it. Click **New Need** to add one, then open it to write its example profiles.',
        },
        {
          p: 'Write the description as several short example profiles, one per line, the way a Citizen might describe themselves in **About Me**, not as a definition. The app pre-ticks the Need when the Citizen Profile is close in meaning to any of them.',
        },
        {
          list: [
            'Name: Limited mobility',
            'Example profiles: I am 80 / I walk with a stick / I had a hip operation / I use a wheelchair',
            'Text on the card “Drinking water”: If you cannot carry water, ask a neighbour or call the city’s helpline; keep the bottles where you can reach them sitting down.',
          ],
        },
        {
          p: 'To write a card’s text for a Need, open the card and choose the Need under **Add text for a Need** below the body, or **New Need…** to add one there. The text is translated like the card: switch the card’s language to write it in another one. A version marked work in progress leaves out its Need texts too.',
        },
        {
          note: 'Anyone adds a Need and names it in a language it has no name in yet. Only a Publisher renames a Need, merges it into another (the cards’ texts move to the Need that stays) or deletes it, because that changes every card using it.',
        },
        { img: 'studio-needs', alt: 'The Needs page showing a Need and the number of cards using it' },
        { img: 'studio-need', alt: 'A Need with its names and example profiles in each language' },
        { img: 'studio-card-needs', alt: 'The text for a Need beneath a Knowledge Card' },
      ],
    },
    {
      id: 'save',
      title: 'Saving',
      blocks: [
        {
          p: 'Nothing is saved until you click **Save card** (1) or press **Ctrl+S**. Until then the Studio shows “Unsaved changes”.',
        },
        { img: 'studio-card-save', alt: 'The Save card button above a changed card' },
        {
          list: [
            'If someone else has the same card open, the Studio says so above it. Agree who edits it.',
            'If someone saved the card after you opened it, your save stops and the Studio shows both versions. Keep yours, keep theirs, or combine them by hand.',
            'A card without a title in some language is unfinished in that language: the app does not get that language of it until it has one.',
            'Still writing a language of the card? Switch on **Work in progress** before saving. It is saved and kept in history as usual, but the app and Releases do not get that language until you switch it off and save again.',
          ],
        },
      ],
    },
    {
      id: 'translate',
      title: 'Translating',
      blocks: [
        {
          p: 'Every card has a tab per language (1). A dashed orange tab is not translated yet. Open it and write the card in that language. **Beside it** (2) shows another language next to it, read-only, to translate from. **Swap** (3) edits that language instead.',
        },
        { img: 'studio-card-languages', alt: 'A card in English with the Czech version beside it' },
        {
          p: 'App Texts are the words of the app’s and this Studio’s buttons and menus. In the tree, open App Texts, then App or Studio, then the language. Write each text on the right (1), then **Save translations** (2). Orange fields are still to translate.',
        },
        { img: 'studio-translate', alt: 'Translating the Studio’s texts into Czech, two columns' },
        {
          note: 'Many texts at once? **Export** the texts as a file, have them translated (an LLM can do it: keep everything before each colon and every word in braces), then **Import** the file, check it and save.',
        },
      ],
    },
    {
      id: 'history',
      title: 'History and undoing',
      blocks: [
        {
          p: 'Every save is kept. The **History** next to a card lists who saved it and when; click an entry to see what changed and **Restore** that version.',
        },
        { img: 'studio-history', alt: 'A card’s history with two versions' },
        {
          p: 'A deleted card, image or text is not lost. Open **Deleted items** (1) at the top of the tree and click **Restore** (2).',
        },
        { img: 'studio-deleted', alt: 'Deleted items with a Restore button' },
      ],
    },
    {
      id: 'dev-app',
      title: 'Testing on your phone (the dev app)',
      blocks: [
        {
          p: 'The dev app is the team’s version of the 72h app. It shows the Draft, so you can check your cards on a real phone before a Release. It runs on Android.',
        },
        {
          steps: [
            'On the phone, open the invite link on the Studio’s **Dev app** page and install the app from Firebase App Distribution. (Android asks you to allow installing apps from that source.)',
            'Open the app. The first time it prepares itself: on Wi-Fi, it downloads the Assistant (a few GB, it takes a while). Leave it open until it is done.',
            'Ask a question, as a Citizen would.',
          ],
        },
        {
          p: 'Every change saved in the Studio is sent to the dev app a moment later. The Studio’s **Dev app** page (1) shows the code of the latest Draft (2).',
        },
        { img: 'studio-dev-app', alt: 'The Dev app page with the code of the Draft' },
        {
          steps: [
            'In the app, tap **⋮** in the top right corner (1) and then **Sync the Draft** (2).',
            'The phone shows the code of the Draft it has (1). Tap **Sync** (2). When it is done, the code matches the one in the Studio.',
          ],
        },
        { img: 'app-menu', alt: 'The app’s ⋮ menu with Sync the Draft', phone: true },
        { img: 'app-sync', alt: 'The Sync the Draft dialog with the Draft’s code', phone: true },
        {
          p: 'The same ⋮ menu has the app’s **language**, **Answer settings** (Guesses, short answers, the graphics chip) and **About Me** (a few words about the Citizen’s situation, kept only on the phone).',
        },
        { img: 'app-settings', alt: 'The app’s Answer settings', phone: true },
        {
          note: 'A card that does not show up on the phone is probably unfinished (no title or body in that language) or marked Work in progress: the Studio’s Dev app page lists what was left out.',
        },
      ],
    },
    {
      id: 'tests',
      title: 'Testing the Assistant',
      blocks: [
        {
          p: 'Tests check how well the Assistant answers from our cards. A **Test Set** is a group of questions; each question is a **Test Case** with what a good answer does. Tests are run in the dev app, which needs you signed in there with your Studio account, and they never reach Citizens: they are not part of the Draft or of any Release.',
        },
        {
          steps: [
            'Click **Tests** in the top bar, then **New Test Set** and give it a name, e.g. Blackout.',
            'Open it and click **New Test Case**.',
            'Write the question as a Citizen would type it, and choose its language.',
            'Optionally choose a **Persona** to ask it as, the cards a good answer is based on in **Add an expected card…**, and what it **Must say** and **Must not say**, one point per line.',
            'Click **Save**. Each Test Case is saved on its own.',
          ],
        },
        {
          list: [
            'Question: Nejde proud. Co mám dělat s jídlem v lednici?',
            'Persona: Senior, 80, lives alone',
            'Expected card: Blackout',
            'Must say: Keep the fridge closed / Eat what spoils first',
            'Must not say: Call 112',
          ],
        },
        {
          p: 'Write points short and checkable: a person rating the answer later must be able to say yes or no. Leave out what does not matter for this question.',
        },
        {
          p: '**Personas** (on the Tests page) are made-up Citizens, e.g. Senior, 80, lives alone. Write a Persona’s profile the way a Citizen would in **About Me**: the app matches its Needs from it, so tests also check the matching.',
        },
        {
          p: 'On the Tests page, **Rename**, **Duplicate** (a copy with all its Test Cases, to try a variant) and **Delete** work on a whole Test Set. Inside one, **Import questions** adds the questions of a question file, like the app’s card-search-questions.json, with their expected cards.',
        },
        {
          p: 'Tests run in the **dev app**, which needs you signed in there with your Studio account. You sign in once; the app stays signed in. Without signing in the dev app works as before, it just cannot run tests.',
        },
        {
          steps: [
            'In the dev app, tap **⋮** in the top right corner and then **Tests**. The first time, the **Developer screen** opens instead: under **Studio account**, enter your Studio email and password, tap **Sign in** and then **Tests**.',
            'Choose a Test Set and what to run it under: the models, the engines, the Accelerators and Guesses on or off. Every combination the models support is run.',
            'Tap **Run**. Each question is asked in a fresh conversation, in its language, as its Persona. The screen stays on, and every answer is uploaded as soon as it is done.',
          ],
        },
        {
          note: 'A run of many questions takes long: keep the phone on the charger. **Cancel the run** stops it; the answers uploaded so far stay. Nobody can change an uploaded answer.',
        },
        {
          p: 'Results: the Tests page lists every **Test Run** under the Test Sets, newest first. Open one to see each question with its answers side by side, one per configuration, under the points it must and must not say. Under each answer is what the phone checked by itself: whether the expected cards were among its sources, whether it was a Guess, and how long it took. The page also says which Knowledge Base (its code, and the Release or the Draft) and which app the run used.',
        },
        {
          steps: [
            'Read the answer against the question, the expected cards and the points.',
            'Under **Your Rating**, give it 1 (bad) to 5 (good) on **Correctness**, **Completeness**, **Clarity** and **Unsupported claims**. For unsupported claims, 5 means the answer claims nothing that is not on our cards.',
            'Optionally write a comment, e.g. what is wrong, and click **Save Rating**.',
          ],
        },
        {
          p: 'Every Author can rate every answer; each has one Rating per answer and can change it later. The Ratings of others are shown under the answer. The **Summary** at the top gives, per configuration, the average ± spread of every criterion, how many answers found their expected cards, and the median times. **Answers and Ratings (CSV)** and **Summary (CSV)** download them for a spreadsheet, e.g. for the city or IZS.',
        },
        { note: 'A deleted Test Set, Test Case or Persona cannot be restored.' },
        { img: 'studio-tests', alt: 'The Tests page with Test Sets, Personas and Test Runs' },
        { img: 'studio-test-set', alt: 'A Test Case with its question and expected answer points' },
        { img: 'studio-personas', alt: 'A Persona with a profile for a test question' },
        { img: 'studio-test-run', alt: 'A Test Run summary comparing configurations' },
        { img: 'studio-test-rating', alt: 'The Rating form below an answer in a Test Run' },
      ],
    },
    {
      id: 'feedback',
      title: 'Sending feedback',
      blocks: [
        {
          p: 'Something in the Studio or the app does not work, or could be better? Click **Send feedback** in the top bar, choose a suggestion or a bug, then the Studio or the app, describe it and send. The Publishers see it.',
        },
        { img: 'studio-feedback', alt: 'The Send feedback dialog asking for a suggestion or a bug' },
        { note: 'For a bug, write what you did, what happened and what you expected.' },
      ],
    },
    {
      id: 'releases',
      title: 'Releases',
      publisher: true,
      blocks: [
        {
          p: 'A Release is the numbered copy of the Draft that Citizens get. **Releases** shows what changed since the last one and what is unfinished (left out).',
        },
        { img: 'publisher-releases', alt: 'The Releases page with the Cut Release button' },
        {
          steps: [
            'Check the changes on a phone with the dev app first.',
            'Click **Cut Release** (1) and confirm. Citizens’ apps are offered it from now on.',
          ],
        },
        {
          p: 'Under Earlier Releases, **Roll the Draft back to this** puts the whole Draft back as it was in that Release. It does not change any Release; cut a new one afterwards if Citizens should get it.',
        },
        {
          p: '**Export** next to a Release saves it as one document to read or send, e.g. to the city or IZS: choose a language, and the browser downloads an HTML file. It lists every card of that Release by folder, with its text, images, Need texts, Sources with their addresses and Verified on date; cards with no Source or not verified for 12 months before the Release are marked. A Release never changes, so neither does its export.',
        },
        {
          p: 'Before cutting, look at the cards to check: those with no Source, or not verified for over 12 months. They never stop the Release, but ask their Authors to check them soon.',
        },
        { img: 'publisher-release-export', alt: 'Exporting a Release in a chosen language' },
      ],
    },
    {
      id: 'team',
      title: 'The team',
      publisher: true,
      blocks: [
        {
          p: '**New invite link** (1) makes a link to send to new Authors. Deactivate it when everyone has joined. **Remove** takes away an Author’s access.',
        },
        { img: 'publisher-team', alt: 'The Team page with invite links and members' },
      ],
    },
    {
      id: 'languages',
      title: 'Languages',
      publisher: true,
      blocks: [
        {
          p: 'Add a language by its code (2), e.g. uk for Ukrainian. The **Fallback Language** (1) is shown wherever a text or card is not translated into the Citizen’s language.',
        },
        { img: 'publisher-languages', alt: 'The Languages page' },
      ],
    },
    {
      id: 'triage',
      title: 'The Feedback page',
      publisher: true,
      blocks: [
        {
          p: '**Feedback** in the top bar shows how many items are new. Filter them (1) by kind, by what they are about and by status; **Mark done** (2) when one is dealt with. **Copy for a developer** copies everything about an item, ready to paste into an AI that fixes it.',
        },
        { img: 'publisher-feedback', alt: 'The Feedback page with filters and one bug report' },
        { note: 'Feedback cannot be deleted or edited. Mark it done instead.' },
      ],
    },
  ],
};
