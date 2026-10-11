# 72hApp

An offline, on-device personal assistant that helps ordinary people get through a crisis when the state cannot help each of them individually. Built for the Czech government's "72 hodin" preparedness initiative.

## Language

**Citizen**:
An ordinary member of the public who installs and uses the app; assumed to have no technical knowledge.
_Avoid_: User (too generic), customer

**Crisis**:
An emergency situation in which the Citizen must cope alone for a time, possibly without electricity or internet (e.g. a blackout).
_Avoid_: Disaster, incident

**Assistant**:
The on-device AI the Citizen converses with during a Crisis. Text only.
_Avoid_: Bot, chatbot, AI

**Knowledge Card**:
A short piece of vetted crisis guidance on one topic, written in plain text by non-technical authors, optionally with images. The only source of truth the Assistant answers from.
_Avoid_: Skill (that word belongs to the model runtime), article, document

**Source**:
Where a Knowledge Card's guidance comes from, e.g. a HZS ČR handbook: a label per language and an optional web address. A card may list several. The app shows them under an answer from the card's data; the Assistant never sees them. The address opens only with an internet connection.
_Avoid_: Reference, citation, link

**Verified on**:
The date an Author last checked a Knowledge Card's facts against its Sources. Set by hand, not by saving: a typo fix is not a check. The Studio flags cards not verified for over 12 months.
_Avoid_: Last updated, last edited, freshness

**Tip**:
A Knowledge Card marked as suitable to show on its own, e.g. while the model loads or on phones too weak to run the Assistant.
_Avoid_: Hint, FAQ

**Guess**:
An Assistant answer not backed by any Knowledge Card, shown with a clear warning. Guesses are off unless the Citizen switches them on; while off, the Assistant admits it does not know.
_Avoid_: Hallucination, unsure answer

**Knowledge Base**:
Everything the app's content is made of and that is edited in the Studio: Knowledge Cards, their images, the Assistant's instructions, and App Texts.
_Avoid_: Content pack, data, skills

**App Texts**:
All user-facing wording of the app itself (buttons, menus, messages), per language. Part of the Knowledge Base, so a new language can be added without a developer.
_Avoid_: Strings, translations, localization

**Studio Texts**:
The Studio's own wording, per language, translated in the Studio beside the App Texts (their keys start with `studio.`). Never sent to phones. Each team member picks the language the Studio is shown in. Those only Publishers see are worded only by Publishers, and the Studio's confirmations ("Delete…?", "Cut Release…?") are never Studio Texts: they stay in built-in English.
_Avoid_: Studio strings, admin translations

**Fallback Language**:
The language used when a Knowledge Card or App Text has no version in the Citizen's chosen language. Set in the Studio; English by default.
_Avoid_: Default language, base language

**Draft**:
The current, in-progress state of the Knowledge Base in the Studio. Seen only by the team's development app.
_Avoid_: Dev version, in-progress version

**Work in progress**:
A mark an Author puts on one language of a Knowledge Card while still writing it. That language is saved and kept in history like any other, but left out of the Draft the dev app Syncs and of Releases, the same as an unfinished one (no title or no body), until the mark is taken off.
_Avoid_: Draft (that is the whole Knowledge Base), hidden, unpublished

**Release**:
A numbered, frozen snapshot of the Knowledge Base, approved by a Publisher. The only thing Citizens ever receive.
_Avoid_: Publish, production version, build

**Sync**:
Bringing the Knowledge Base on a phone up to date: the latest Draft for the team, the latest Release for a Citizen (who is asked first). Afterwards the whole Knowledge Base, images included, lives on the phone; nothing is ever read from the cloud during use.
_Avoid_: Reload, refresh, update

### Team

**Studio**:
The web tool where the team writes and organises the Knowledge Base together, with history of every change. A workshop for producing Releases, never a runtime dependency of the app.
_Avoid_: Editor, CMS, admin, dev web

**Author**:
A team member who edits the Draft in the Studio; typically a non-technical student.
_Avoid_: Editor, writer, user

**Publisher**:
An Author who may also cut a Release.
_Avoid_: Admin, maintainer

**Feedback**:
A suggestion or bug report an Author sends from the Studio about the Studio or the app; triaged by Publishers, who mark it done.
_Avoid_: Ticket, issue, bug report

### Citizen-facing

**Preparation**:
The one-time setup the Citizen does while still online and before any Crisis: installing the app and downloading the model to the phone.
_Avoid_: Onboarding, setup, installation

**Tier**:
What the Citizen's phone can run, decided by its RAM during Preparation: the Assistant with Skills, the Assistant with card search, or Tips only (no Assistant, nothing downloaded).
_Avoid_: Level, mode, device class

**Citizen Profile**:
A short free-text description the Citizen writes about their own situation (e.g. job, household, health), shown in the app as "About Me", together with the Citizen's confirmed Needs. Kept only on the phone and given to the Assistant, which gives the Knowledge Card steps as written and then repeats the one that matters most for that person; it never adds guidance of its own. One switch turns the text and the Needs off together.
_Avoid_: Memory, user profile, personal data

**Need**:
A kind of special situation that changes how guidance applies, e.g. limited mobility, small children, impaired vision. Authors create Needs in the Studio and write, per Knowledge Card, what that card means for someone with the Need; this text is hidden unless the Citizen has the Need. The Citizen confirms their Needs in About Me ("My needs"), where the app pre-ticks the ones their Citizen Profile suggests; the app never unticks one the Citizen confirmed. Needs never change which cards are found, only what a found card says.
_Avoid_: Mark, tag, hidden mark, category

**Accelerator**:
The chip in the Citizen's phone that runs the Assistant: the CPU (default, works on every phone) or the GPU (faster on some phones, but on others it makes the Assistant answer nonsense). The Citizen can switch it in Answer Settings; the choice applies to the phone, not to one model.
_Avoid_: Backend, hardware, processor

### Testing

**Test Set**:
A named group of Test Cases, written in the Studio and run in the `dev` app. Never part of the Knowledge Base, a Draft or a Release.
_Avoid_: Test suite, benchmark

**Test Case**:
One question to the Assistant, in one language, optionally asked as a Persona, with what a good answer should do: the Knowledge Cards it should be based on, and points it must and must not say.
_Avoid_: Test, scenario, reference question

**Persona**:
A named, made-up Citizen Profile text used in Test Cases, e.g. "Senior, 80, lives alone". Its Needs are matched the same way as a Citizen's, so tests also check the matching.
_Avoid_: Scenario, user type, fake user

**Test Run**:
One Test Set run in the `dev` app under one or more configurations (model, engine, Accelerator, Guesses on or off), against the Knowledge Base on that phone. Needs the Author to be signed in to the `dev` app. Every answer is recorded with the Knowledge Base hash, the app version, the configuration, the phone and the time it took.
_Avoid_: Eval, benchmark run

**Rating**:
An Author's score of one Test Run answer, 1 to 5, on correctness, completeness, clarity and unsupported claims, with an optional comment. An answer may have several. Ratings are what the city or IZS validates.
_Avoid_: Grade, review, evaluation
