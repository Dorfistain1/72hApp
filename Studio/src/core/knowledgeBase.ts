import {
  collection,
  doc,
  getDoc,
  getDocs,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  type DocumentData,
  type DocumentReference,
  type DocumentSnapshot,
  type Timestamp,
  type Transaction,
} from 'firebase/firestore';
import { listMembers, memberName, requirePublisher } from './access';
import { appTextRowsOf, studioTextsOf, type TextScope } from './builtInAppTexts';
import { cardChecks, todayIso, type CardCheck } from './cardChecks';
import { byCodePoint, type SnapshotCard, type SnapshotImage } from './snapshot';
import type { Studio } from './studio';

/** A language code from the Knowledge Base's language list, e.g. `cs`. */
export type Language = string;

/** One language's version of a Knowledge Card; the fields of the snapshot contract's Card Version. */
export interface CardVersion {
  title: string;
  /** Markdown. */
  body: string;
  keywords: string[];
  /** Saved and kept in history, but left out of the Draft the dev app Syncs and of Releases. */
  workInProgress?: boolean;
  /** Need id: what this card means for someone with that Need, in this version's language. Absent on versions saved before the Studio had Needs. */
  needTexts?: Record<string, string>;
}

/** A topic folder under Knowledge Cards. `parent` null: directly under Knowledge Cards. */
export interface FolderContent {
  type: 'folder';
  name: string;
  parent: string | null;
}

export interface CardContent {
  type: 'card';
  /** The topic folder holding the card; null: directly under Knowledge Cards. */
  folder: string | null;
  isTip: boolean;
  /** Image ids, in display order. */
  images: string[];
  versions: Record<Language, CardVersion>;
  /** Where the card's guidance comes from, in display order. Absent on cards saved before the Studio had Sources. */
  sources?: CardSource[];
  /** `YYYY-MM-DD`: when an Author last checked the card's facts against its Sources. Set by hand, never by saving. */
  verifiedOn?: string | null;
}

/** One Source of a card: a label per language, translated like the card, and a web address ('' for none). */
export interface CardSource {
  label: Record<Language, string>;
  url: string;
}

/** The Assistant's instructions, per language: one fixed item. */
export interface AssistantInstructionsContent {
  type: 'assistantInstructions';
  texts: Record<Language, string>;
}

/** One App Text: a key and its wording per language. */
export interface AppTextContent {
  type: 'appText';
  key: string;
  texts: Record<Language, string>;
}

/** An image in the Images section, stored by the Image Worker; any number of cards may show it. */
export interface ImageContent {
  type: 'image';
  /** How the Studio names it, e.g. the uploaded file's name. */
  name: string;
  /** Where the image is publicly readable. */
  url: string;
  /** SHA-256 of the image file, lowercase hex. */
  sha256: string;
  /** What the image shows, per language; the same on every card that shows it. */
  description: Record<Language, string>;
}

/**
 * A Need: a kind of special situation, e.g. limited mobility (ADR-0005). Its name and description per language;
 * the description is example profiles, one per line. Cards hold their own text for it in each version's `needTexts`.
 */
export interface NeedContent {
  type: 'need';
  name: Record<Language, string>;
  description: Record<Language, string>;
}

/** Which languages the Knowledge Base offers, in the language picker's order, and its Fallback Language. */
export interface LanguageSettings {
  languages: Language[];
  /** One of `languages`. */
  fallback: Language;
}

/** The language settings: one fixed item, changed only by Publishers. */
export interface LanguagesContent extends LanguageSettings {
  type: 'languages';
}

export type ItemContent = FolderContent | CardContent | AssistantInstructionsContent | AppTextContent | ImageContent | NeedContent | LanguagesContent;

/** The id of the one Assistant Instructions item. Ids with `:` never clash with card ids. */
export const ASSISTANT_INSTRUCTIONS = 'assistant:instructions';

/** The id of the one language settings item. */
export const LANGUAGE_SETTINGS = 'settings:languages';

/** The language settings until a Publisher first changes them. */
export const DEFAULT_LANGUAGES: LanguageSettings = { languages: ['cs', 'en'], fallback: 'en' };

/** What the Add action creates; each type lands in its own section. */
export type NewItem =
  | { type: 'folder'; name: string; parent: string | null }
  | { type: 'card'; folder: string | null; language: Language; title: string }
  | { type: 'appText'; key: string; texts?: Record<Language, string> }
  | { type: 'need'; language: Language; name: string };

/** Why a version of an item was saved. */
export type HistoryAction = 'create' | 'save' | 'restore' | 'delete';

export type TreeNode =
  | { kind: 'folder'; id: string; name: string; children: TreeNode[] }
  | {
      kind: 'card';
      id: string;
      title: string;
      /** The languages the card has no finished version in (a title and a body), in the languages' order. */
      missing: Language[];
      /** What is left to check: a Source, a recent Verified on date. */
      checks: CardCheck[];
    };

/** An image as the Images section lists it. */
export interface ImageNode {
  kind: 'image';
  /** The item's id in the Draft. */
  id: string;
  /** The image's id in the snapshot, which cards refer to. */
  imageId: string;
  name: string;
  url: string;
  description: Record<Language, string>;
}

/** The Images section as a tree: each image in the topic folders of the cards showing it. */
export type ImageTreeNode =
  | {
      kind: 'folder';
      /** The topic folder's id, or [IMAGES_ON_NO_CARD]. */
      id: string;
      /** The topic folder's name; empty for [IMAGES_ON_NO_CARD], which the Studio names in its own language. */
      name: string;
      children: ImageTreeNode[];
    }
  | ImageNode;

/** A Need as the Needs page lists it. */
export interface NeedNode {
  kind: 'need';
  /** The item's id in the Draft. */
  id: string;
  /** The Need's id in the snapshot, which Need texts refer to. */
  needId: string;
  /** Its name in the Studio language, else as a card's title is chosen (see `cardTitle`); its id when it has none. */
  title: string;
  name: Record<Language, string>;
  description: Record<Language, string>;
  /** The version the Needs page edits from. */
  version: number;
  /** How many cards have text for it, in any language. */
  cards: number;
}

/** The id of the Images folder holding the images no card shows. */
export const IMAGES_ON_NO_CARD = 'images:on-no-card';

/** How far the texts of one scope are translated into one language. */
export interface TranslationProgress {
  language: Language;
  total: number;
  missing: number;
}

/** The Draft as the tree shows it, one entry per fixed section. */
export interface KnowledgeBaseTree {
  cards: TreeNode[];
  /** Every image once, by name. */
  images: ImageNode[];
  /** The images arranged as the cards showing them; an image may be in several folders. */
  imageTree: ImageTreeNode[];
  /** Every Need, by name in the Studio language. */
  needs: NeedNode[];
  assistantInstructions: { kind: 'assistantInstructions'; id: typeof ASSISTANT_INSTRUCTIONS };
  /** `missing`: the languages the App Text has no wording in. */
  appTexts: { kind: 'appText'; id: string; key: string; missing: Language[] }[];
  /** Per language, of every text the app (or the Studio) shows, built in or in the Studio: how many there are, how many not in it yet. */
  translations: Record<TextScope, TranslationProgress[]>;
  /** The Studio's own wording, by key and language. */
  studioTexts: Record<string, Record<Language, string>>;
  languages: LanguageSettings;
}

/** An item of the Draft as last saved. */
export interface Item<C extends ItemContent = ItemContent> {
  id: string;
  content: C;
  /** Counts the item's saves; 1 is its creation. */
  version: number;
  deleted: boolean;
}

/** An item with this id or App Text key already exists. */
export class ItemExistsError extends Error {
  constructor(id: string) {
    super(`An item "${id}" already exists.`);
    this.name = 'ItemExistsError';
  }
}

/** The item as someone else saved it after it was opened. */
export interface TheirVersion {
  content: ItemContent;
  version: number;
  /** Their save deleted the item. */
  deleted: boolean;
  /** Name or nickname of the team member who saved it. */
  author: string;
  authorUid: string;
  savedAt: Date;
}

/** A save refused because someone else saved the same item first: both versions, for the Author to choose from. */
export interface SaveConflict {
  id: string;
  /** What the Author tried to save. */
  mine: ItemContent;
  /** The item as it is saved now. */
  theirs: TheirVersion;
}

/** The item was saved by someone else after it was opened; saving now would overwrite their changes. */
export class ItemChangedError extends Error {
  constructor(readonly conflict: SaveConflict) {
    super(`${conflict.theirs.author} saved this item in the meantime. Nothing was saved.`);
    this.name = 'ItemChangedError';
  }
}

/** No item with this id in the Draft. */
export class ItemNotFoundError extends Error {
  constructor(id: string) {
    super(`No item "${id}" in the Draft.`);
    this.name = 'ItemNotFoundError';
  }
}

function items(studio: Studio) {
  return collection(studio.db, 'draft', 'kb', 'items');
}

/** Adds an item to the Draft and returns its id. */
export async function addItem(studio: Studio, item: NewItem): Promise<string> {
  if (item.type === 'folder') {
    const id = `folder:${randomId()}`;
    await save(studio, id, { type: 'folder', name: item.name, parent: item.parent }, 'create');
    return id;
  }
  if (item.type === 'need') {
    const need: NeedContent = { type: 'need', name: { [item.language]: item.name }, description: {} };
    // Like a card's, a Need's id is made from its name once and never reused.
    return needItemId(await createWithFreshId(studio, slug(item.name, 'need'), needItemId, need));
  }
  if (item.type === 'appText') {
    const id = `text:${item.key}`;
    await save(studio, id, { type: 'appText', key: item.key, texts: item.texts ?? {} }, 'create');
    return id;
  }
  const card: CardContent = {
    type: 'card',
    folder: item.folder,
    isTip: false,
    images: [],
    versions: { [item.language]: { title: item.title, body: '', keywords: [] } },
  };
  // A card's id is its snapshot id: made from the title once, never reused, even after deletion.
  return createWithFreshId(studio, slug(item.title), (id) => id, card);
}

/** Creates an item under the first free id `base`, `base-2`, `base-3`… (`itemId` maps it to the item's id) and returns that id. */
async function createWithFreshId(studio: Studio, base: string, itemId: (id: string) => string, content: ItemContent): Promise<string> {
  for (let n = 1; ; n++) {
    const id = n === 1 ? base : `${base}-${n}`;
    try {
      await save(studio, itemId(id), content, 'create');
      return id;
    } catch (error) {
      if (!(error instanceof ItemExistsError)) throw error;
    }
  }
}

/** One recorded save of an item. */
export interface HistoryEntry {
  version: number;
  action: HistoryAction;
  /** Name or nickname of the team member who saved it. */
  author: string;
  authorUid: string;
  savedAt: Date;
  content: ItemContent;
  /** Whether this save deleted the item. */
  deleted: boolean;
  /** For a restore: the version brought back. */
  restoredFrom?: number;
}

/** Every recorded save of an item, newest first. */
export async function itemHistory(studio: Studio, id: string): Promise<HistoryEntry[]> {
  const [snapshot, names] = await Promise.all([
    getDocs(query(collection(items(studio), id, 'history'), orderBy('version', 'desc'))),
    memberNames(studio),
  ]);
  return snapshot.docs.map((d) => {
    const data = d.data();
    return {
      version: data.version,
      action: data.action,
      author: names.get(data.savedBy) ?? 'Unknown author',
      authorUid: data.savedBy,
      savedAt: (data.savedAt as Timestamp).toDate(),
      content: data.content,
      deleted: data.deleted === true,
      ...(typeof data.restoredFrom === 'number' ? { restoredFrom: data.restoredFrom } : {}),
    };
  });
}

/** Opens an item of the Draft. */
export async function loadItem(studio: Studio, id: string): Promise<Item> {
  const snapshot = await getDoc(doc(items(studio), id));
  if (!snapshot.exists()) {
    // The Assistant Instructions always exist, empty until first saved.
    if (id === ASSISTANT_INSTRUCTIONS) return { id, content: { type: 'assistantInstructions', texts: {} }, version: 0, deleted: false };
    if (id === LANGUAGE_SETTINGS) return { id, content: { type: 'languages', ...DEFAULT_LANGUAGES }, version: 0, deleted: false };
    throw new ItemNotFoundError(id);
  }
  return toItem(id, snapshot.data());
}

/**
 * Saves an item's new content; the save is recorded in its history.
 * `openedVersion`: the version the content was edited from; if the item has moved on since, nothing is saved.
 */
export async function saveItem(studio: Studio, id: string, content: ItemContent, openedVersion?: number): Promise<void> {
  await save(studio, id, content, 'save', { openedVersion });
}

/** How the Author settles a save conflict: keep their own version, keep the other one, or a version combined by hand. */
export type Resolution = { keep: 'mine' } | { keep: 'theirs' } | { combined: ItemContent };

/**
 * Settles a save conflict and returns the item as it now stands. Keeping theirs saves nothing;
 * otherwise the chosen content is saved over theirs, which stays in history.
 * If yet another save came in meanwhile, this conflicts again.
 */
export async function resolveConflict(studio: Studio, conflict: SaveConflict, resolution: Resolution): Promise<Item> {
  const { id, theirs } = conflict;
  if ('keep' in resolution && resolution.keep === 'theirs') {
    return { id, content: theirs.content, version: theirs.version, deleted: theirs.deleted };
  }
  const content = 'combined' in resolution ? resolution.combined : conflict.mine;
  await saveItem(studio, id, content, theirs.version);
  return { id, content, version: theirs.version + 1, deleted: false };
}

/** A topic folder cannot be moved into itself or into one of its own folders. */
export class FolderIntoItselfError extends Error {
  constructor() {
    super('A folder cannot be moved into itself or into one of its own folders.');
    this.name = 'FolderIntoItselfError';
  }
}

export async function renameFolder(studio: Studio, id: string, name: string): Promise<void> {
  const { content, version } = await loadItem(studio, id);
  if (content.type !== 'folder') throw new Error(`"${id}" is not a topic folder.`);
  await save(studio, id, { ...content, name }, 'save', { openedVersion: version });
}

/** Moves a card or a topic folder into a topic folder; `folder` null: directly under Knowledge Cards. */
export async function moveItem(studio: Studio, id: string, folder: string | null): Promise<void> {
  const { content, version } = await loadItem(studio, id);
  // A save landing between loading and saving is not overwritten: the move is refused instead.
  if (content.type === 'card') {
    await save(studio, id, { ...content, folder }, 'save', { openedVersion: version });
  } else if (content.type === 'folder') {
    if (withinFolder(await liveItems(studio), folder, id)) throw new FolderIntoItselfError();
    await save(studio, id, { ...content, parent: folder }, 'save', { openedVersion: version });
  } else {
    throw new Error(`"${id}" cannot be moved.`);
  }
}

/** Brings back an older version of an item as its newest version. */
export async function restoreVersion(studio: Studio, id: string, version: number): Promise<void> {
  const snapshot = await getDoc(doc(items(studio), id, 'history', String(version)));
  if (!snapshot.exists()) throw new ItemNotFoundError(`${id}@${version}`);
  let content = snapshot.data().content as ItemContent;
  // The item's topic folder may have been deleted since; it then lands directly under Knowledge Cards.
  // A folder's old place may also sit inside the folder by now.
  const liveList = await liveItems(studio);
  const live = new Set(liveList.map((i) => i.id));
  if (content.type === 'card' && content.folder !== null && !live.has(content.folder)) content = { ...content, folder: null };
  if (content.type === 'folder' && content.parent !== null && (!live.has(content.parent) || withinFolder(liveList, content.parent, id))) {
    content = { ...content, parent: null };
  }
  await save(studio, id, content, 'restore', { restoredFrom: version });
}

/** A topic folder must be emptied before it is deleted. */
export class FolderNotEmptyError extends Error {
  constructor() {
    super('This folder still holds cards or folders. Move or delete them first.');
    this.name = 'FolderNotEmptyError';
  }
}

/** Deletes an item: it leaves the tree, and the deletion is recorded in its history so it can be restored. */
export async function deleteItem(studio: Studio, id: string): Promise<void> {
  if (id === ASSISTANT_INSTRUCTIONS) throw new Error('The Assistant Instructions cannot be deleted.');
  if (id === LANGUAGE_SETTINGS) throw new Error('The language settings cannot be deleted.');
  const { content } = await loadItem(studio, id);
  if (content.type === 'folder') {
    const inside = (await liveItems(studio)).some(
      (i) => (i.content.type === 'card' && i.content.folder === id) || (i.content.type === 'folder' && i.content.parent === id),
    );
    if (inside) throw new FolderNotEmptyError();
  }
  // Deleting a Need takes its text off every card using it.
  if (content.type === 'need') await requirePublisher(studio);
  if (content.type === 'image') {
    const usedBy = await imageUsage(studio, imageIdOf(id));
    if (usedBy.length > 0) throw new ImageInUseError(usedBy.map((c) => c.title));
  }
  await save(studio, id, content, 'delete', { deleted: true });
}

/**
 * How many cards one merge transaction moves texts on: each is two writes (item and history), and Firestore takes
 * at most 500 writes per transaction.
 */
export const MERGE_CARDS_AT_ONCE = 200;

/**
 * Merges the Need `from` into the Need `into` (item ids), Publishers only: every card's text for `from` moves to
 * `into`, after the text it already has for it, `from`'s example profiles are added to `into`'s, and `from` is deleted.
 * Cards are saved `cardsAtOnce` at a time, then the two Needs together, each change recorded in its item's
 * history. Interrupted, nothing is lost: `from` still exists with the cards not reached yet, and merging again finishes.
 */
export async function mergeNeed(studio: Studio, from: string, into: string, cardsAtOnce = MERGE_CARDS_AT_ONCE): Promise<void> {
  await requirePublisher(studio);
  if (from === into) throw new Error('A Need cannot be merged into itself.');
  const gone = needIdOf(from);
  const kept = needIdOf(into);
  const holdsText = (content: ItemContent) =>
    content.type === 'card' && Object.values(content.versions).some((v) => v.needTexts !== undefined && gone in v.needTexts);
  const ref = (id: string) => doc(items(studio), id);
  const need = (d: DocumentSnapshot) => {
    const data = d.data();
    if (!data || data.deleted === true || data.content.type !== 'need') throw new ItemNotFoundError(d.id);
    return { version: data.version as number, content: data.content as NeedContent };
  };
  // Deleted cards too, so one restored later brings no text for a Need that is gone. Only these cards and the two
  // Needs are read in the transactions, so saves of anything else meanwhile do not hold them up.
  const cards = (await getDocs(items(studio))).docs.filter((d) => holdsText(d.data().content as ItemContent)).map((d) => d.id);
  for (let i = 0; i < cards.length; i += cardsAtOnce) {
    const chunk = cards.slice(i, i + cardsAtOnce);
    await runTransaction(studio.db, async (tx) => {
      const [source, target, ...current] = await Promise.all([from, into, ...chunk].map((id) => tx.get(ref(id))));
      need(source);
      need(target);
      for (const d of current) {
        const data = d.data();
        // Read again: a card may have changed since it was found.
        if (!data || !holdsText(data.content as ItemContent)) continue;
        const card = data.content as CardContent;
        const versions = Object.fromEntries(
          Object.entries(card.versions).map(([language, v]) => {
            if (!v.needTexts || !(gone in v.needTexts)) return [language, v];
            const { [gone]: moved, ...others } = v.needTexts;
            const text = [others[kept], moved].filter((t) => t?.trim()).join('\n\n');
            return [language, { ...v, needTexts: { ...others, ...(text ? { [kept]: text } : {}) } }];
          }),
        );
        recordSave(studio, tx, d.ref, data.version, { ...card, versions }, 'save', { deleted: data.deleted === true });
      }
    });
  }
  await runTransaction(studio.db, async (tx) => {
    const [sourceDoc, targetDoc] = await Promise.all([tx.get(ref(from)), tx.get(ref(into))]);
    const source = need(sourceDoc);
    const target = need(targetDoc);
    const description = { ...target.content.description };
    for (const [language, text] of Object.entries(source.content.description)) {
      const have = (description[language] ?? '').split('\n').map((l) => l.trim()).filter(Boolean);
      const added = [...new Set(text.split('\n').map((l) => l.trim()))].filter((l) => l && !have.includes(l));
      if (added.length > 0) description[language] = [...have, ...added].join('\n');
    }
    recordSave(studio, tx, targetDoc.ref, target.version, { ...target.content, description }, 'save');
    recordSave(studio, tx, sourceDoc.ref, source.version, source.content, 'delete', { deleted: true });
  });
}

/** A deleted item, as the recovery list shows it. Restore its newest version to bring it back. */
export interface DeletedItem {
  id: string;
  type: ItemContent['type'];
  label: string;
  /** The deletion's version: restoring it brings the item back as it was. */
  version: number;
  deletedBy: string;
  deletedAt: Date;
}

/** Deleted items, most recently deleted first. */
export async function deletedItems(studio: Studio, studioLanguage: Language | null = null): Promise<DeletedItem[]> {
  const [snapshot, names] = await Promise.all([getDocs(items(studio)), memberNames(studio)]);
  const cardNames = { studioLanguage, languages: languagesOf(snapshot.docs.map((d) => toItem(d.id, d.data()))) };
  return snapshot.docs
    .filter((d) => d.data().deleted === true)
    .map((d) => {
      const data = d.data();
      const content = data.content as ItemContent;
      return {
        id: d.id,
        type: content.type,
        label: itemLabel(d.id, content, cardNames),
        version: data.version as number,
        deletedBy: names.get(data.savedBy) ?? 'Unknown author',
        deletedAt: (data.savedAt as Timestamp).toDate(),
      };
    })
    .sort((a, b) => b.deletedAt.getTime() - a.deletedAt.getTime());
}

/** How an item is named in lists: a folder's name, a card's title (see `cardTitle`), an App Text's key. */
export function itemLabel(id: string, content: ItemContent, names: CardNames): string {
  switch (content.type) {
    case 'folder':
      return content.name;
    case 'card':
      return cardTitle(content, names) ?? id;
    case 'appText':
      return content.key;
    case 'assistantInstructions':
      return 'Assistant Instructions';
    case 'image':
      return content.name;
    case 'need':
      return needName(content, names) ?? id;
    case 'languages':
      return 'Languages';
  }
}

/** Every save writes the item and its history entry together. */
async function save(
  studio: Studio,
  id: string,
  content: ItemContent,
  action: HistoryAction,
  options: { deleted?: boolean; restoredFrom?: number; openedVersion?: number } = {},
): Promise<void> {
  const ref = doc(items(studio), id);
  const theirs = await runTransaction(studio.db, async (tx) => {
    const current = await tx.get(ref);
    if (action === 'create' && current.exists()) throw new ItemExistsError(id);
    const stored = current.exists() ? (current.data().version as number) : 0;
    // Saved over since it was opened: nothing is written; the caller gets their version.
    if (options.openedVersion !== undefined && options.openedVersion !== stored) return current.data() ?? null;
    recordSave(studio, tx, ref, stored, content, action, options);
    return undefined;
  });
  if (theirs === undefined) return;
  if (theirs === null) throw new ItemNotFoundError(id);
  const names = await memberNames(studio);
  throw new ItemChangedError({
    id,
    mine: content,
    theirs: {
      content: theirs.content,
      version: theirs.version,
      deleted: theirs.deleted === true,
      author: names.get(theirs.savedBy) ?? 'Unknown author',
      authorUid: theirs.savedBy,
      savedAt: (theirs.savedAt as Timestamp).toDate(),
    },
  });
}

/** Writes, in `tx`, the item saved at version `stored` + 1 and its history entry. */
function recordSave(
  studio: Studio,
  tx: Transaction,
  ref: DocumentReference,
  stored: number,
  content: ItemContent,
  action: HistoryAction,
  options: { deleted?: boolean; restoredFrom?: number } = {},
): void {
  const version = stored + 1;
  const saved = {
    content,
    deleted: options.deleted ?? false,
    version,
    savedBy: studio.auth.currentUser?.uid ?? '',
    savedAt: serverTimestamp(),
  };
  tx.set(ref, saved);
  const restored = options.restoredFrom === undefined ? {} : { restoredFrom: options.restoredFrom };
  tx.set(doc(ref, 'history', String(version)), { ...saved, action, ...restored });
}

/** Each team member's name or nickname, by uid. */
async function memberNames(studio: Studio): Promise<Map<string, string>> {
  return new Map((await listMembers(studio)).map((m) => [m.uid, memberName(m)]));
}

/** The current Draft, arranged as the tree's sections. Deleted items are left out. */
export async function loadKnowledgeBase(studio: Studio, studioLanguage: Language | null = null, today = todayIso()): Promise<KnowledgeBaseTree> {
  const live = await liveItems(studio);
  const languages = languagesOf(live);
  const appTexts = live
    .flatMap((i) =>
      i.content.type === 'appText'
        ? [{ kind: 'appText' as const, id: i.id, key: i.content.key, missing: missingTexts(i.content.texts, languages.languages) }]
        : [],
    )
    .sort((a, b) => a.key.localeCompare(b.key));
  return {
    cards: children(live, null, { studioLanguage, languages }, today),
    images: imageNodes(live),
    imageTree: imageTreeOf(live),
    needs: needNodes(live, { studioLanguage, languages }),
    assistantInstructions: { kind: 'assistantInstructions', id: ASSISTANT_INSTRUCTIONS },
    appTexts,
    translations: { app: translationsOf(live, languages.languages, 'app'), studio: translationsOf(live, languages.languages, 'studio') },
    studioTexts: studioTextsOf(live),
    languages,
  };
}

/** The Needs among the Draft's `live` items, by name. */
function needNodes(live: Item[], names: CardNames): NeedNode[] {
  /** Cards with text, by Need id. */
  const counts = new Map<string, number>();
  for (const c of live) {
    if (c.content.type !== 'card') continue;
    const written = Object.values(c.content.versions).flatMap((v) => Object.entries(v.needTexts ?? {}).filter(([, text]) => text.trim()));
    for (const needId of new Set(written.map(([needId]) => needId))) counts.set(needId, (counts.get(needId) ?? 0) + 1);
  }
  return live
    .flatMap((i) => {
      if (i.content.type !== 'need') return [];
      const needId = needIdOf(i.id);
      const cards = counts.get(needId) ?? 0;
      const { name, description } = i.content;
      return [{ kind: 'need' as const, id: i.id, needId, title: needName(i.content, names) ?? needId, name, description, version: i.version, cards }];
    })
    .sort((a, b) => byName(a.title, b.title));
}

/** A Need's name, chosen like a card's title (see `cardTitle`). */
function needName(need: NeedContent, { studioLanguage, languages }: CardNames): string | undefined {
  const order = allLanguages([...(studioLanguage ? [studioLanguage] : []), languages.fallback, ...languages.languages], Object.keys(need.name));
  const named = order.find((l) => need.name[l]?.trim());
  return named && need.name[named];
}

/** The images among the Draft's `live` items, by name. */
function imageNodes(live: Item[]): ImageNode[] {
  return live
    .flatMap((i) =>
      i.content.type === 'image'
        ? [{ kind: 'image' as const, id: i.id, imageId: imageIdOf(i.id), name: i.content.name, url: i.content.url, description: i.content.description }]
        : [],
    )
    .sort((a, b) => byName(a.name, b.name));
}

/**
 * The Images section among the Draft's `live` items: each image in the topic folder of every card showing it
 * (once per folder), images of cards outside any folder at the top, images no card shows in a folder of their own.
 * Only folders holding images are listed. Nothing of this is stored: an image is still one image.
 */
export function imageTreeOf(live: Item[]): ImageTreeNode[] {
  const images = new Map(imageNodes(live).map((i) => [i.imageId, i]));
  const folders = new Map(live.flatMap((i) => (i.content.type === 'folder' ? [[i.id, i.content] as const] : [])));
  /** Whether a topic folder is in the tree: it and every folder above it exist. A card in one that is not shows its images at the top. */
  const reachable = (id: string): boolean => {
    const seen = new Set<string>();
    for (let f: string | null = id; f !== null; f = folders.get(f)!.parent) {
      if (!folders.has(f) || seen.has(f)) return false;
      seen.add(f);
    }
    return true;
  };
  /** Image ids per topic folder; '' for the top. */
  const inFolder = new Map<string, Set<string>>();
  const shown = new Set<string>();
  for (const i of live) {
    if (i.content.type !== 'card') continue;
    const folder = i.content.folder !== null && reachable(i.content.folder) ? i.content.folder : '';
    for (const imageId of i.content.images) {
      if (!images.has(imageId)) continue;
      shown.add(imageId);
      inFolder.set(folder, (inFolder.get(folder) ?? new Set()).add(imageId));
    }
  }
  const imagesIn = (folder: string) => [...(inFolder.get(folder) ?? [])].map((id) => images.get(id)!).sort((a, b) => byName(a.name, b.name));
  const seen = new Set<string>();
  const level = (parent: string | null): ImageTreeNode[] => {
    const sub: ImageTreeNode[] = [];
    for (const [id, f] of folders) {
      if (f.parent !== parent || seen.has(id)) continue;
      seen.add(id);
      const children = [...level(id), ...imagesIn(id)];
      if (children.length > 0) sub.push({ kind: 'folder', id, name: f.name, children });
    }
    return sub.sort((a, b) => byName(a.name, b.name));
  };
  const onNoCard = [...images.values()].filter((i) => !shown.has(i.imageId));
  const unused: ImageTreeNode[] = onNoCard.length > 0 ? [{ kind: 'folder', id: IMAGES_ON_NO_CARD, name: '', children: onNoCard }] : [];
  return [...level(null), ...unused, ...imagesIn('')];
}

function byName(a: string, b: string): number {
  return a.localeCompare(b, undefined, { sensitivity: 'base' });
}

/** How far every text the app (or the Studio) shows is translated into each of `languages`. */
function translationsOf(live: Item[], languages: Language[], scope: TextScope): TranslationProgress[] {
  const rows = appTextRowsOf(live, scope);
  return languages.map((language) => ({
    language,
    total: rows.length,
    missing: rows.filter((r) => missingTexts(r.texts, [language]).length > 0).length,
  }));
}

/** The language settings among the Draft's `live` items. */
export function languagesOf(live: Item[]): LanguageSettings {
  const c = live.find((i) => i.id === LANGUAGE_SETTINGS)?.content;
  return c?.type === 'languages' ? { languages: c.languages, fallback: c.fallback } : DEFAULT_LANGUAGES;
}

/** The `languages` a card has no finished version in: one with a title and a body, not marked work in progress. */
export function missingVersions(card: CardContent, languages: Language[]): Language[] {
  return languages.filter((l) => {
    const v = card.versions[l];
    return !v?.title.trim() || !v.body.trim() || v.workInProgress === true;
  });
}

/** The `languages` with no text among `texts`. */
export function missingTexts(texts: Record<Language, string>, languages: Language[]): Language[] {
  return languages.filter((l) => !texts[l]?.trim());
}

/**
 * A Knowledge Card shaped as the snapshot contract lists it, but with its versions as the Studio keeps them:
 * unfinished ones and work-in-progress marks included. Only [snapshotOf] picks the versions a snapshot gets.
 */
export interface DraftCard extends Omit<SnapshotCard, 'versions'> {
  versions: Record<Language, CardVersion>;
}

/** The Draft's Knowledge Cards, see [DraftCard]. */
export async function draftCards(studio: Studio): Promise<DraftCard[]> {
  return cardsOf(await liveItems(studio));
}

/** The Knowledge Cards among the Draft's `live` items, see [DraftCard]. */
export function cardsOf(live: Item[]): DraftCard[] {
  const folders = new Map(
    live.flatMap((i) => (i.content.type === 'folder' ? [[i.id, i.content] as const] : [])),
  );
  const path = (folder: string | null): string[] => {
    const f = folder === null ? undefined : folders.get(folder);
    return f ? [...path(f.parent), f.name] : [];
  };
  // A card restored to a version from before one of its images was deleted shows only the images still there.
  const images = new Set(live.flatMap((i) => (i.content.type === 'image' ? [imageIdOf(i.id)] : [])));
  return live.flatMap((i) => {
    const c = i.content;
    if (c.type !== 'card') return [];
    const sources = (c.sources ?? []).map((s) => ({ label: s.label, ...(s.url.trim() ? { url: s.url.trim() } : {}) }));
    const verifiedOn = c.verifiedOn ? { verifiedOn: c.verifiedOn } : {};
    return [{ id: i.id, folder: path(c.folder), isTip: c.isTip, images: c.images.filter((m) => images.has(m)), sources, ...verifiedOn, versions: c.versions }];
  });
}

/** The Draft's images as the snapshot contract's image manifest lists them. */
export async function snapshotImages(studio: Studio): Promise<SnapshotImage[]> {
  return imagesOf(await liveItems(studio));
}

/** The images among the Draft's `live` items, as the snapshot contract's image manifest lists them. */
export function imagesOf(live: Item[]): SnapshotImage[] {
  return live.flatMap((i) => {
    const c = i.content;
    return c.type === 'image' ? [{ id: imageIdOf(i.id), url: c.url, sha256: c.sha256, description: c.description }] : [];
  });
}

const NEED_PREFIX = 'need:';

/** The Draft item holding the Need with this snapshot id. */
export function needItemId(needId: string): string {
  return `${NEED_PREFIX}${needId}`;
}

/** The snapshot id of the Need an item of the Draft holds. */
export function needIdOf(itemId: string): string {
  return itemId.slice(NEED_PREFIX.length);
}

/** The Needs among the Draft's `live` items, as the Draft keeps them: names and descriptions not checked yet. */
export function needsOf(live: Item[]): { id: string; name: Record<Language, string>; description: Record<Language, string> }[] {
  return live.flatMap((i) => (i.content.type === 'need' ? [{ id: needIdOf(i.id), name: i.content.name, description: i.content.description }] : []));
}

const IMAGE_PREFIX = 'image:';

/** The Draft item holding the image with this snapshot id. The prefix keeps image ids apart from card ids. */
export function imageItemId(imageId: string): string {
  return `${IMAGE_PREFIX}${imageId}`;
}

/** The snapshot id of the image an item of the Draft holds. */
export function imageIdOf(itemId: string): string {
  return itemId.slice(IMAGE_PREFIX.length);
}

/** The Image Worker refused the upload, or could not be reached. */
export class ImageUploadError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ImageUploadError';
  }
}

/** An image still shown by cards cannot be deleted. */
export class ImageInUseError extends Error {
  constructor(readonly cards: string[]) {
    super(`This image is still shown by ${cards.map((c) => `"${c}"`).join(', ')}. Remove it from those cards first.`);
    this.name = 'ImageInUseError';
  }
}

/**
 * Uploads an image file through the Image Worker and adds it to the Images section; returns its image id.
 * `fileName` names it, e.g. `Recovery position.png`. The same picture already in the Draft is reused, not added twice.
 */
export async function uploadImage(studio: Studio, file: Blob, fileName: string): Promise<string> {
  const token = await studio.auth.currentUser?.getIdToken();
  if (!token) throw new ImageUploadError('Sign in to the Studio to upload images.');
  if (!studio.imageWorker) throw new ImageUploadError('No Image Worker is set up for this Studio.');
  let response: Response;
  try {
    response = await fetch(`${studio.imageWorker.replace(/\/+$/, '')}/images`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': file.type || 'application/octet-stream' },
      body: file,
    });
  } catch {
    throw new ImageUploadError('The image could not be uploaded. Check the internet connection and try again.');
  }
  const answer = (await response.json().catch(() => ({}))) as { url?: string; sha256?: string; error?: string };
  if (!response.ok || !answer.url || !answer.sha256) {
    throw new ImageUploadError(answer.error ?? `The image could not be uploaded (error ${response.status}).`);
  }
  // A deleted image of the same picture comes back, so the Draft never holds one picture twice.
  const same = (await getDocs(items(studio))).docs
    .map((d) => toItem(d.id, d.data()))
    .find((i) => i.content.type === 'image' && i.content.sha256 === answer.sha256);
  if (same?.deleted) await restoreVersion(studio, same.id, same.version);
  if (same) return imageIdOf(same.id);
  const name = fileName.replace(/\.[^.]*$/, '').trim() || 'image';
  const image: ImageContent = { type: 'image', name, url: answer.url, sha256: answer.sha256, description: {} };
  // Like a card's, an image's id is made from its name once and never reused.
  return createWithFreshId(studio, slug(name, 'image'), imageItemId, image);
}

/** Sets what an image shows in one language, for every card showing it; empty text removes that language. */
export async function describeImage(studio: Studio, imageId: string, language: Language, description: string): Promise<void> {
  const id = imageItemId(imageId);
  const { content, version } = await loadItem(studio, id);
  if (content.type !== 'image') throw new Error(`"${id}" is not an image.`);
  await save(studio, id, { ...content, description: withText(content.description, language, description.trim()) }, 'save', {
    openedVersion: version,
  });
}

/** `texts` with `language` set to `text`; blank text removes the language. */
export function withText(texts: Record<Language, string>, language: Language, text: string): Record<Language, string> {
  const { [language]: _replaced, ...others } = texts;
  return text.trim() ? { ...others, [language]: text } : others;
}

/** The Knowledge Base's `languages`, then any other in `used`, in code point order: how languages are listed everywhere. */
export function allLanguages(languages: Language[], used: Iterable<Language>): Language[] {
  return [...languages, ...[...new Set(used)].filter((l) => !languages.includes(l)).sort(byCodePoint)];
}

/** The cards showing an image, by title. */
export async function imageUsage(studio: Studio, imageId: string, studioLanguage: Language | null = null): Promise<{ id: string; title: string }[]> {
  const live = await liveItems(studio);
  const names = { studioLanguage, languages: languagesOf(live) };
  return live
    .flatMap((i) => (i.content.type === 'card' && i.content.images.includes(imageId) ? [{ id: i.id, title: cardTitle(i.content, names) ?? i.id }] : []))
    .sort((a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: 'base' }));
}

/** Whether `folder` is the folder `id` or lies somewhere inside it. */
function withinFolder(live: Item[], folder: string | null, id: string): boolean {
  const byId = new Map(live.map((i) => [i.id, i.content]));
  const seen = new Set<string>();
  let f = folder;
  while (f !== null && !seen.has(f)) {
    if (f === id) return true;
    seen.add(f);
    const above = byId.get(f);
    f = above?.type === 'folder' ? above.parent : null;
  }
  return false;
}

/** Every item of the Draft, deleted ones left out. */
export async function liveItems(studio: Studio): Promise<Item[]> {
  const snapshot = await getDocs(items(studio));
  return snapshot.docs.map((d) => toItem(d.id, d.data())).filter((i) => !i.deleted);
}

/** Folders first, then cards; each alphabetically. */
function children(live: Item[], parent: string | null, names: CardNames, today: string): TreeNode[] {
  const folders: TreeNode[] = [];
  const cards: TreeNode[] = [];
  for (const item of live) {
    const c = item.content;
    if (c.type === 'folder' && c.parent === parent) {
      folders.push({ kind: 'folder', id: item.id, name: c.name, children: children(live, item.id, names, today) });
    } else if (c.type === 'card' && c.folder === parent) {
      cards.push({
        kind: 'card',
        id: item.id,
        title: cardTitle(c, names) ?? item.id,
        missing: missingVersions(c, names.languages.languages),
        checks: cardChecks(c, today),
      });
    }
  }
  const label = (n: TreeNode) => (n.kind === 'folder' ? n.name : n.title);
  const byLabel = (a: TreeNode, b: TreeNode) => label(a).localeCompare(label(b), undefined, { sensitivity: 'base' });
  return [...folders.sort(byLabel), ...cards.sort(byLabel)];
}

/** What a card is named by: the Studio language shown (null: none chosen) and the Knowledge Base's languages. */
interface CardNames {
  studioLanguage: Language | null;
  languages: LanguageSettings;
}

/**
 * A card's title in the Studio language, else in the Fallback Language, else in the first language that has one;
 * never by which version was saved last.
 */
function cardTitle(card: CardContent, { studioLanguage, languages }: CardNames): string | undefined {
  const order = allLanguages([...(studioLanguage ? [studioLanguage] : []), languages.fallback, ...languages.languages], Object.keys(card.versions));
  const named = order.find((l) => card.versions[l]?.title.trim());
  return named && card.versions[named].title;
}

function toItem(id: string, data: DocumentData): Item {
  return { id, content: data.content as ItemContent, version: data.version, deleted: data.deleted === true };
}

/** An id the snapshot contract accepts for a card or an image: lowercase letters, digits, single hyphens. */
function slug(title: string, empty = 'card'): string {
  const s = title
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  return s || empty;
}

function randomId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}
