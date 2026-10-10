// The Studio's own wording, in English: what it shows until a text is written or translated in the Studio.

/** Keys of the Studio's own texts start with this; the rest of the App Texts are the app's. */
export const STUDIO_TEXT_PREFIX = 'studio.';

/**
 * `{name}` in a text is filled in where it is shown. Keys ending in `.one`, `.few`, `.many` and `.other` are the forms of
 * one text by a number, as each language counts (`Intl.PluralRules`); English needs only `.one` and `.other`, and the
 * rest repeat `.other` so translators see them.
 */
const EN = {
  'studio.common.name': '72h Studio',
  'studio.common.loading': 'Loading…',
  'studio.common.save': 'Save',
  'studio.common.cancel': 'Cancel',
  'studio.common.saving': 'Saving…',
  'studio.common.saved': 'Saved',
  'studio.common.notSaved': 'Not saved: {reason}',
  'studio.common.unsaved': 'Unsaved changes. Ctrl+S saves.',
  'studio.common.publisher': 'Publisher',
  'studio.common.author': 'Author',
  'studio.common.opening': 'Opening…',

  'studio.access.email': 'Email',
  'studio.access.password': 'Password',
  'studio.access.signIn': 'Sign in',
  'studio.access.joinTitle': 'Join the 72h Studio',
  'studio.access.name': 'Name or nickname',
  'studio.access.createAccount': 'Create account',
  'studio.access.checkingInvite': 'Checking the invite link…',
  'studio.access.inviteInactive': 'This invite link is not active. Ask a Publisher for a new one.',

  'studio.topbar.languages': 'Languages',
  'studio.publisher.topbar.releases': 'Releases',
  'studio.publisher.topbar.team': 'Team',
  'studio.topbar.signOut': 'Sign out',
  'studio.topbar.tree': 'Knowledge Base',
  'studio.topbar.closeTree': 'Close',
  'studio.topbar.nav': 'Studio',
  'studio.topbar.member': '{name} ({role})',
  'studio.topbar.studioLanguage': 'Studio language',
  'studio.topbar.devApp': 'Dev app',
  'studio.topbar.devAppSending': 'Dev app: sending the Draft…',
  'studio.topbar.devAppFailed': 'Dev app: the Draft cannot be sent',
  'studio.topbar.devAppDraft': 'Dev app: Draft {code}',

  'studio.publisher.newLanguagePrompt': 'Code of the new language, e.g. uk for Ukrainian, de for German:',
  'studio.shell.selectItem': 'Select an item in the tree.',
  'studio.shell.editing.one': '{names} is editing',
  'studio.shell.editing.other': '{names} are editing',
  'studio.shell.editingToo': '{editing} this too.',
  'studio.shell.notTranslated': 'Not translated into {languages} yet',
  'studio.shell.notTranslatedAfter': ', not translated into {languages} yet',

  'studio.tree.label': 'Knowledge Base',
  'studio.tree.add': 'Add…',
  'studio.tree.deleted': 'Deleted items',
  'studio.tree.cards': 'Knowledge Cards',
  'studio.tree.noCards': 'No cards yet. Use New card to make the first one.',
  'studio.tree.newFolder': 'New folder',
  'studio.tree.newCard': 'New card',
  'studio.tree.newFolderName': 'Name of the new folder',
  'studio.tree.newCardTitle': 'Title of the new card',
  'studio.tree.moveFailed': 'It could not be moved: {reason}',
  'studio.tree.dropHere': 'Drop here to put it directly under Knowledge Cards',
  'studio.tree.images': 'Images',
  'studio.tree.upload': 'Upload…',
  'studio.tree.noImages': 'No images yet.',
  'studio.tree.imagesOnNoCard': 'Not on any card',
  'studio.tree.instructions': 'Assistant Instructions',
  'studio.tree.appTexts': 'App Texts',
  'studio.tree.textsOfApp': 'App',
  'studio.tree.textsOfStudio': 'Studio',
  'studio.publisher.newLanguage': 'New language…',
  'studio.tree.toTranslate': '{count} to translate',
  'studio.tree.toTranslateTitle': '{missing} of {total} texts not in {language} yet',

  'studio.add.legend': 'Add',
  'studio.add.card': 'Knowledge Card',
  'studio.add.folder': 'Topic folder',
  'studio.add.appText': 'App Text',
  'studio.add.title': 'Title',
  'studio.add.name': 'Name',
  'studio.add.key': 'Key',
  'studio.add.putIn': 'Put in',
  'studio.add.create': 'Create',
  'studio.add.keyPattern': 'Letters, digits, dots, hyphens and underscores, e.g. chat.placeholder',
  'studio.add.studioKey': 'Keys starting with {prefix} are the Studio’s own texts. Choose another key for the app.',
  'studio.add.exists': 'An App Text "{key}" already exists. If it was deleted, restore it from Deleted items.',

  'studio.folder.opening': 'Opening folder…',
  'studio.folder.place': 'Topic folder',
  'studio.folder.name': 'Name',
  'studio.folder.rename': 'Rename',
  'studio.folder.inside': 'Inside',
  'studio.folder.delete': 'Delete folder',
  'studio.folder.deleteHint': 'Only an empty folder can be deleted.',
  'studio.folder.renamed': 'Renamed',
  'studio.folder.moved': 'Moved',

  'studio.card.needsTitle': 'Give the card a title in {language} before saving.',
  'studio.card.opening': 'Opening card…',
  'studio.card.in': 'In',
  'studio.card.title': 'Title',
  'studio.card.titlePlaceholder': 'Card title',
  'studio.card.tip': 'Show as a Tip',
  'studio.card.tipOn': 'Shown on its own while the Assistant loads',
  'studio.card.tipOff': 'Only used by the Assistant',
  'studio.card.save': 'Save card',
  'studio.card.delete': 'Delete card',
  'studio.card.inLanguage': 'The card in {language}',
  'studio.card.notWrittenIn': 'The card is not written in {language} yet.',
  'studio.card.keywords': 'Keywords and synonyms',
  'studio.card.removeKeyword': 'Remove keyword {word}',
  'studio.card.keywordsExample': 'e.g. blackout, power cut',
  'studio.card.keywordsAnother': 'Add another',

  'studio.body.label': 'Card body',
  'studio.body.formatting': 'Formatting',
  'studio.body.bold': 'Bold',
  'studio.body.italic': 'Italic',
  'studio.body.heading': 'Heading',
  'studio.body.bullets': 'Bullets',
  'studio.body.steps': 'Steps',

  'studio.cardImages.label': 'Images',
  'studio.cardImages.deleted': 'Deleted image',
  'studio.cardImages.up': 'Move {name} up',
  'studio.cardImages.down': 'Move {name} down',
  'studio.cardImages.remove': 'Remove {name} from this card',
  'studio.cardImages.attach': 'Attach an image',
  'studio.cardImages.noOther': 'No other images uploaded',
  'studio.cardImages.attachFrom': 'Attach an image from Images…',
  'studio.cardImages.uploadNew': 'Upload new…',
  'studio.cardImages.savedForAll': 'Saved for every card showing this image',
  'studio.cardImages.describe': 'What {name} shows',
  'studio.cardImages.describePlaceholder': 'What the image shows',

  'studio.conflict.saved': '{author} saved this after you opened it',
  'studio.conflict.deleted': '{author} deleted this after you opened it',
  'studio.conflict.when': '{when}, version {version}. Your changes are not saved yet.',
  'studio.conflict.combining': 'Edit your version above until it holds what you want from both, then save it.',
  'studio.conflict.combiningDeleted': 'Edit your version above until it holds what you want from both, then save it. Saving brings the item back.',
  'studio.conflict.choose': 'Choose which version to keep, or combine them by hand.',
  'studio.conflict.onlyTheirs': 'Only in their version',
  'studio.conflict.onlyYours': 'Only in yours',
  'studio.conflict.same': 'Your version and theirs are now the same.',
  'studio.conflict.theirs': 'theirs',
  'studio.conflict.yours': 'yours',
  'studio.conflict.keepMine': 'Keep mine',
  'studio.conflict.keepMineBack': 'Keep mine (bring it back)',
  'studio.conflict.keepTheirs': 'Keep theirs',
  'studio.conflict.keepDeleted': 'Keep it deleted',
  'studio.conflict.combine': 'Combine by hand',

  'studio.deleted.none': 'Nothing has been deleted.',
  'studio.deleted.by': 'Deleted by {name}, {when}',
  'studio.deleted.restore': 'Restore',
  'studio.deleted.image': 'Image',

  'studio.devApp.title': 'Test on a phone',
  'studio.devApp.install': 'Install the {link} (an Android phone; open the link on the phone).',
  'studio.devApp.installLink': 'dev app from Firebase App Distribution',
  'studio.devApp.installNoLink': 'Install the dev app. (No App Distribution link is set up for this Studio yet: ask the developer.)',
  'studio.devApp.sentOnSave': 'Every change you save here is sent to the dev app a moment later.',
  'studio.devApp.sync':
    'In the dev app, tap the Sync button at the top of the chat, then Sync. The phone shows the code of the Draft it has; it matches the one below once your change has arrived.',
  'studio.devApp.gets': 'The Draft the dev app gets',
  'studio.devApp.sending': 'Sending the Draft…',
  'studio.devApp.sent': 'Draft {code}, sent {when} by {author}.',
  'studio.devApp.nothingSent': 'Nothing has been sent yet.',
  'studio.devApp.failed': 'The latest changes could not be sent, so the dev app still gets the Draft above:',
  'studio.devApp.notOnPhone': 'Not on the phone yet',
  'studio.devApp.unfinished': 'These are unfinished, so the dev app does not get them until they are filled in:',

  'studio.diff.removed': 'removed',
  'studio.diff.added': 'added',

  'studio.history.title': 'History',
  'studio.history.created': 'Created',
  'studio.history.saved': 'Saved',
  'studio.history.restored': 'Restored',
  'studio.history.restoredVersion': 'Restored version {version}',
  'studio.history.deleted': 'Deleted',
  'studio.history.loading': 'Loading history…',
  'studio.history.notSaved': 'Not saved yet.',
  'studio.history.version': 'Version {version}',
  'studio.history.restore': 'Restore version {version}',
  'studio.history.first': 'First version.',
  'studio.history.noChanges': 'No changes to the content.',

  'studio.image.needsName': 'Give the image a name before saving.',
  'studio.image.opening': 'Opening image…',
  'studio.image.place': 'Image',
  'studio.image.name': 'Name in the Studio',
  'studio.image.shows': 'What the image shows, read out to Citizens who cannot see it',
  'studio.image.shownOn': 'Shown on',
  'studio.image.onNoCard': "No card shows this image yet. Attach it in a card's Images.",
  'studio.image.save': 'Save image',
  'studio.image.delete': 'Delete image',

  'studio.languageBar.label': 'Language',
  'studio.languageBar.notTranslatedInto': 'Not translated into {language} yet',
  'studio.languageBar.notTranslatedAfter': ', not translated yet',
  'studio.languageBar.beside': 'Beside it',
  'studio.languageBar.nothing': 'Nothing',
  'studio.texts.notTranslated': 'Not translated yet',

  'studio.publisher.languages.added':
    '{language} added. After the next Sync the app offers it; until it is translated, the app shows the Fallback Language.',
  'studio.publisher.languages.nowFallback': '{language} is now the Fallback Language.',
  'studio.languages.intro':
    "The languages Citizens can pick in the app, in the order the app lists them. Whatever is not translated into a Citizen's language is shown in the Fallback Language.",
  'studio.languages.fallback': 'Fallback Language',
  'studio.publisher.languages.fallBackTo': 'Fall back to',
  'studio.publisher.languages.addTitle': 'Add a language',
  'studio.publisher.languages.code': 'Code',
  'studio.publisher.languages.codeExample': 'e.g. uk',
  'studio.publisher.languages.add': 'Add language',
  'studio.publisher.languages.codeHint': 'A language code: uk for Ukrainian, de for German, vi for Vietnamese.',
  'studio.publisher.languages.thisIs': 'This is {language}.',
  'studio.languages.onlyPublisher': 'Only a Publisher adds languages and sets the Fallback Language.',

  'studio.publisher.releases.intro':
    'A Release is a numbered, frozen copy of the Draft. Citizens’ apps are offered the latest one, and every new app build contains it.',
  'studio.publisher.releases.next': 'The next Release',
  'studio.publisher.releases.release': 'Release {number}',
  'studio.publisher.releases.notReady': 'The Draft cannot be released yet:',
  'studio.publisher.releases.nothingChanged': 'Nothing changed since Release {number}.',
  'studio.publisher.releases.changesSince': 'Changes since Release {number}:',
  'studio.publisher.releases.holds': 'What it holds:',
  'studio.publisher.releases.unfinished': 'Unfinished, so not in the Release:',
  'studio.publisher.releases.cut': 'Cut Release {number}',
  'studio.publisher.releases.cutDone': "Release {number} is cut. Citizens' apps are offered it from now on.",
  'studio.publisher.releases.alreadyThere': 'The Draft was already as in Release {number}.',
  'studio.publisher.releases.rolledBack.one': 'The Draft is back to Release {number}: {count} item changed.',
  'studio.publisher.releases.rolledBack.other': 'The Draft is back to Release {number}: {count} items changed.',
  'studio.publisher.releases.earlier': 'Earlier Releases',
  'studio.publisher.releases.none': 'No Release has been cut yet.',
  'studio.publisher.releases.cutBy': 'cut {when} by {author}.',
  'studio.publisher.releases.rollBack': 'Roll the Draft back to this',

  'studio.publisher.team.invites': 'Invite links',
  'studio.publisher.team.newInvite': 'New invite link',
  'studio.publisher.team.deactivate': 'Deactivate',
  'studio.publisher.team.deactivated': 'deactivated',
  'studio.publisher.team.title': 'Team',
  'studio.publisher.team.removed': 'removed',
  'studio.publisher.team.remove': 'Remove',

  'studio.textsEditor.howAnswers': 'How the Assistant answers Citizens',
  'studio.textsEditor.wordingApp': 'Wording shown in the app',
  'studio.textsEditor.wordingStudio': 'Wording shown in the Studio',
  'studio.textsEditor.delete': 'Delete App Text',

  'studio.upload.image': 'Upload image…',
  'studio.upload.uploading': 'Uploading…',

  'studio.editor.cannotOpen': '"{id}" cannot be opened here.',
  'studio.editor.savedAfter': 'Not saved: {author} saved this after you opened it.',
  'studio.editor.openingTheirs': 'Opening their version…',
  'studio.editor.showingTheirs': "Showing {author}'s version",
  'studio.editor.savedYours': 'Saved your version',

  'studio.translate.introApp': 'Every text the app shows: buttons, menus, messages. Write each one on the right, in {language}, and save.',
  'studio.translate.introStudio':
    'Every text the Studio shows: buttons, menus, messages. Write each one on the right, in {language}, and save. Team members see it once they pick {language} as the Studio language.',
  'studio.translate.allWritten': 'All {total} are written in {language}.',
  'studio.translate.toTranslate': '{missing} of {total} are still to translate.',
  'studio.translate.onlyMissing': 'Only those still to translate',
  'studio.translate.export': 'Export {language} as file',
  'studio.translate.import': 'Import {language} from file…',
  'studio.translate.fileHelpTitle': 'Translating with a file',
  'studio.translate.fileHelp':
    'Export gives every text in {language} as a JSON file. Have it translated, e.g. by an LLM: translate the texts, keep everything before each colon and every word in braces. Import the result here, check it, and save.',
  'studio.translate.imported.one': '{file}: {count} text taken into {language}. Review it, then Save translations.',
  'studio.translate.imported.other': '{file}: {count} texts taken into {language}. Review them, then Save translations.',
  'studio.translate.placeholders': 'Check the words in braces of {keys}: they differ from {language}.',
  'studio.translate.leftOut': 'Left out (unknown key or empty): {keys}.',
  'studio.translate.opening': 'Opening the texts…',
  'studio.translate.from': 'Translate from',
  'studio.translate.fromTitle': 'The language translated from',
  'studio.translate.notWrittenIn': 'Not written in {language}',
  'studio.translate.inLanguage': '{text} in {language}',
  'studio.translate.publisherOnly': 'Only a Publisher words this text: only Publishers see it.',
  'studio.translate.save': 'Save translations',
  'studio.translate.discard': 'Discard',
  'studio.translate.unsaved': '{count} unsaved. Ctrl+S saves.',
  'studio.translate.savedCount.one': 'Saved {count} translation.',
  'studio.translate.savedCount.other': 'Saved {count} translations.',
} as const satisfies Record<string, string>;

/** A text the Studio shows. */
export type StudioTextKey = keyof typeof EN;

/**
 * What the Studio asks before something hard to undo, always in this built-in English: a Studio Text could be
 * reworded by anyone on the team to make a confirmation say something other than what it does.
 */
const CONFIRMS = {
  'confirm.restorable': '{question} It can be restored from Deleted items.',
  'confirm.leaveUnsaved': 'This item has unsaved changes. Leave without saving?',
  'confirm.signOutUnsaved': 'This item has unsaved changes. Sign out without saving?',
  'confirm.deleteFolder': 'Delete the folder "{name}"?',
  'confirm.deleteCard': 'Delete the card "{title}"?',
  'confirm.deleteImage': 'Delete the image "{name}"?',
  'confirm.deleteAppText': 'Delete the App Text "{key}"?',
  'confirm.restoreVersion': 'Restoring version {version} replaces your unsaved changes. Restore anyway?',
  'confirm.cutRelease': "Cut Release {number}? Citizens' apps will be offered it, and it can never be changed.",
  'confirm.rollBack':
    'Roll the whole Draft back to Release {number}? Every item becomes as it was then; items added since are deleted. Each change is kept in the item’s history.',
} as const satisfies Record<string, string>;

/** A confirmation the Studio asks. */
export type ConfirmKey = keyof typeof CONFIRMS;

export const CONFIRM_TEXTS: Record<ConfirmKey, string> = CONFIRMS;

/** Studio Texts with this prefix only Publishers see, so only Publishers may word them (`firestore.rules`). */
export const PUBLISHER_TEXT_PREFIX = 'studio.publisher.';

/** A text the Studio shows in forms by a number: the key without its `.one` or `.other`. */
export type StudioCountKey = StudioTextKey extends infer K ? (K extends `${infer Base}.one` ? Base : never) : never;

/** The forms a language may need besides `.one` and `.other`. */
const OTHER_FORMS = ['few', 'many'];

/** The Studio's built-in wording, by key and language. */
export const BUILT_IN_STUDIO_TEXTS: Record<string, Record<string, string>> = Object.fromEntries(
  Object.entries(EN).flatMap(([key, en]) =>
    key.endsWith('.other') ? [[key, { en }], ...OTHER_FORMS.map((form) => [key.replace(/other$/, form), { en }])] : [[key, { en }]],
  ),
);
