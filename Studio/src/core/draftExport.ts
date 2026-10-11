import { doc, getDoc, serverTimestamp, setDoc, type Timestamp } from 'firebase/firestore';
import { listMembers, memberName } from './access';
import { textScope } from './builtInAppTexts';
import { allLanguages, ASSISTANT_INSTRUCTIONS, cardsOf, imagesOf, languagesOf, liveItems, needsOf, type DraftCard, type Item, type Language } from './knowledgeBase';
import {
  byCodePoint,
  isWebAddress,
  SNAPSHOT_FORMAT_VERSION,
  snapshotHash,
  validateSnapshot,
  type Snapshot,
  type SnapshotCard,
  type SnapshotNeed,
  type SnapshotSource,
} from './snapshot';
import type { Studio } from './studio';

/** Firestore keeps at most 1 MiB per document; the snapshot shares it with a few small fields. */
export const MAX_SNAPSHOT_BYTES = 1_000_000;

/** The Draft cannot be exported yet; `problems` say what to fix. */
export class DraftNotReadyError extends Error {
  constructor(readonly problems: string[]) {
    super(`The Draft cannot go to the dev app yet: ${problems.join('; ')}`);
    this.name = 'DraftNotReadyError';
  }
}

/** The Draft in the snapshot contract's format, and what was left out of it because it is not finished. */
export interface DraftSnapshot {
  snapshot: Snapshot;
  /** One line per left-out card version or App Text, e.g. `Card "Zima": no body in cs`. */
  leftOut: string[];
}

/**
 * The current Draft as a snapshot (`contract/snapshot.md`). The Draft may hold unfinished work the
 * contract does not allow, e.g. a card just added with no body yet, and card versions marked work in
 * progress; those are left out and listed, so the rest still reaches the dev app. Only empty Assistant Instructions stop the export.
 */
export async function draftSnapshot(studio: Studio): Promise<DraftSnapshot> {
  return snapshotOf(await liveItems(studio));
}

/**
 * The Draft's `live` items as a snapshot: a Draft's, or with `releaseNumber` that Release's.
 * Unfinished work is left out and listed, as in [draftSnapshot].
 */
export async function snapshotOf(live: Item[], releaseNumber?: number): Promise<DraftSnapshot> {
  const leftOut: string[] = [];

  const instructionsItem = live.find((i) => i.id === ASSISTANT_INSTRUCTIONS)?.content;
  const assistantInstructions = filled(instructionsItem?.type === 'assistantInstructions' ? instructionsItem.texts : {});
  if (Object.keys(assistantInstructions).length === 0) {
    throw new DraftNotReadyError(['write the Assistant Instructions in at least one language']);
  }

  const appTexts: Snapshot['appTexts'] = {};
  for (const i of live) {
    // The Studio's own texts never leave the Studio.
    if (i.content.type !== 'appText' || textScope(i.content.key) === 'studio') continue;
    const texts = filled(i.content.texts);
    if (Object.keys(texts).length === 0) leftOut.push(`App Text "${i.content.key}": no text in any language`);
    else appTexts[i.content.key] = texts;
  }

  const needs: SnapshotNeed[] = needsOf(live).flatMap((need) => {
    const name = filled(need.name);
    if (Object.keys(name).length === 0) {
      leftOut.push(`Need "${need.id}": no name in any language`);
      return [];
    }
    return [{ id: need.id, name, description: filled(need.description) }];
  });
  const needIds = new Set(needs.map((n) => n.id));

  const cards = cardsOf(live).flatMap((card) => {
    const finished = finishedVersions(card, needIds, leftOut);
    return Object.keys(finished).length === 0 ? [] : [{ ...card, sources: finishedSources(card, leftOut), versions: finished }];
  });

  const images = imagesOf(live).map((image) => ({ ...image, description: filled(image.description) }));

  const used = new Set<Language>([
    ...Object.keys(assistantInstructions),
    ...Object.values(appTexts).flatMap(Object.keys),
    ...cards.flatMap((c) => Object.keys(c.versions)),
    ...images.flatMap((m) => Object.keys(m.description)),
    ...cards.flatMap((c) => c.sources.flatMap((s) => Object.keys(s.label))),
    ...needs.flatMap((n) => [...Object.keys(n.name), ...Object.keys(n.description)]),
  ]);
  // The Publishers' languages, in their order; a language some text is in but they never added comes after.
  const settings = languagesOf(live);
  const languages = allLanguages(settings.languages, used);

  const kind = releaseNumber === undefined ? { kind: 'draft' as const } : { kind: 'release' as const, releaseNumber };
  const unhashed: Omit<Snapshot, 'hash'> = {
    formatVersion: SNAPSHOT_FORMAT_VERSION,
    ...kind,
    languages,
    fallbackLanguage: settings.fallback,
    assistantInstructions,
    appTexts: sortedKeys(appTexts),
    images: images.sort(byId),
    needs: needs.sort(byId),
    cards: cards.sort(byId),
  };
  // The hash right after the kind (and number), where a reader of the JSON looks for it.
  const { formatVersion, kind: _kind, releaseNumber: _number, ...rest } = unhashed;
  const snapshot: Snapshot = { formatVersion, ...kind, hash: await snapshotHash(unhashed), ...rest };

  // Whatever else the contract refuses (e.g. an image id from before the rules) is not guessed away.
  const errors = validateSnapshot(snapshot);
  if (errors.length > 0) throw new DraftNotReadyError(errors);
  return { snapshot, leftOut: leftOut.sort() };
}

/** The outcome of an export. */
export interface ExportOutcome {
  hash: string;
  /** False when the dev app already had this Draft to Sync, so nothing was written. */
  changed: boolean;
  leftOut: string[];
}

/** Writes the current Draft where the dev app Syncs it from, unless it is already there. */
export async function exportDraft(studio: Studio): Promise<ExportOutcome> {
  const { snapshot, leftOut } = await draftSnapshot(studio);
  const ref = draftDoc(studio);
  const current = await getDoc(ref);
  if (current.exists() && current.data().hash === snapshot.hash) return { hash: snapshot.hash, changed: false, leftOut };
  const json = JSON.stringify(snapshot);
  if (new TextEncoder().encode(json).length > MAX_SNAPSHOT_BYTES) {
    throw new DraftNotReadyError(['the Draft is larger than the 1 MB a Firestore document holds']);
  }
  await setDoc(ref, {
    snapshot: json,
    hash: snapshot.hash,
    exportedBy: studio.auth.currentUser?.uid ?? '',
    exportedAt: serverTimestamp(),
  });
  return { hash: snapshot.hash, changed: true, leftOut };
}

/** The Draft the dev app can Sync now: as last exported, by whom and when. */
export interface LastDraftExport {
  hash: string;
  /** Name or nickname of the team member whose Studio exported it. */
  author: string;
  exportedAt: Date;
}

/** The last exported Draft; null before the first export. */
export async function lastDraftExport(studio: Studio): Promise<LastDraftExport | null> {
  const [snapshot, members] = await Promise.all([getDoc(draftDoc(studio)), listMembers(studio)]);
  if (!snapshot.exists()) return null;
  const data = snapshot.data();
  const member = members.find((m) => m.uid === data.exportedBy);
  return {
    hash: data.hash,
    author: member ? memberName(member) : 'Unknown author',
    exportedAt: (data.exportedAt as Timestamp).toDate(),
  };
}

function draftDoc(studio: Studio) {
  return doc(studio.db, 'snapshots', 'draft');
}

/**
 * The card's versions the contract accepts; each unfinished or work-in-progress one is listed in `leftOut`.
 * A version keeps its Need texts for the Needs in `needIds`: a deleted Need's text stays in the Draft, for when it comes back.
 */
function finishedVersions(card: DraftCard, needIds: Set<string>, leftOut: string[]): SnapshotCard['versions'] {
  const title = draftTitle(card);
  const finished: SnapshotCard['versions'] = {};
  for (const [language, v] of Object.entries(card.versions).sort(([a], [b]) => byCodePoint(a, b))) {
    if (!v.title.trim()) leftOut.push(`Card "${title}": no title in ${language}`);
    else if (!v.body.trim()) leftOut.push(`Card "${title}": no body in ${language}`);
    else if (v.workInProgress) leftOut.push(`Card "${title}": work in progress in ${language}`);
    // Field by field, so nothing the Studio keeps beside the contract's fields reaches a snapshot.
    else {
      const needTexts = sortedKeys(Object.fromEntries(Object.entries(v.needTexts ?? {}).filter(([id, text]) => needIds.has(id) && text.trim())));
      finished[language] = { title: v.title, body: v.body, keywords: v.keywords.filter((k) => k.trim()), needTexts };
    }
  }
  if (Object.keys(card.versions).length === 0) leftOut.push(`Card "${title}": no text in any language`);
  return finished;
}

/**
 * The card's Sources the contract accepts, blank labels dropped. A Source with no label at all is left out,
 * and so is an address that is not http(s) (the Source stays); each is listed in `leftOut`.
 */
function finishedSources(card: DraftCard, leftOut: string[]): SnapshotSource[] {
  const title = draftTitle(card);
  return card.sources.flatMap((s) => {
    const label = filled(s.label);
    const named = Object.values(label)[0];
    if (named === undefined) {
      leftOut.push(`Card "${title}": a Source with no label`);
      return [];
    }
    if (s.url && !isWebAddress(s.url)) {
      leftOut.push(`Card "${title}": Source "${named}" has no http(s) address`);
      return [{ label }];
    }
    return [{ label, ...(s.url ? { url: s.url } : {}) }];
  });
}

/** A card named in `leftOut`: its first title. */
function draftTitle(card: DraftCard): string {
  return Object.values(card.versions).find((v) => v.title.trim())?.title ?? card.id;
}

/** The texts that are not blank, by language. */
function filled(texts: Record<Language, string>): Record<Language, string> {
  return sortedKeys(Object.fromEntries(Object.entries(texts).filter(([, t]) => t.trim())));
}

function sortedKeys<T>(record: Record<string, T>): Record<string, T> {
  return Object.fromEntries(Object.entries(record).sort(([a], [b]) => byCodePoint(a, b)));
}

function byId(a: { id: string }, b: { id: string }): number {
  return byCodePoint(a.id, b.id);
}
