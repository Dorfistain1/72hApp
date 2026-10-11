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
  type Timestamp,
} from 'firebase/firestore';
import { listMembers, memberName, requirePublisher } from './access';
import { releaseChecks, todayIso, type ReleaseCheck } from './cardChecks';
import { DraftNotReadyError, MAX_SNAPSHOT_BYTES, snapshotOf } from './draftExport';
import { liveItems, type HistoryAction, type Item, type ItemContent } from './knowledgeBase';
import { byCodePoint, canonicalJson, type Snapshot, type SnapshotCard } from './snapshot';
import type { Studio } from './studio';

/** A numbered, frozen snapshot of the Knowledge Base: the only thing Citizens ever receive. */
export interface Release {
  number: number;
  hash: string;
  /** What changed since the previous Release, one line each; see [releaseChanges]. */
  changes: string[];
  /** Name or nickname of the Publisher who cut it. */
  author: string;
  cutAt: Date;
}

/** The Release the Draft would become now, for the Publisher to look over before cutting it. */
export interface ReleasePreview {
  number: number;
  /** The would-be Release's hash; [cutRelease] refuses if the Draft no longer gives it. */
  hash: string;
  changes: string[];
  /** Unfinished work the Release leaves out, as in the dev app's Draft. */
  leftOut: string[];
  /** Its cards with no Source or not verified for a long time; they never stop the Release. */
  checks: ReleaseCheck[];
}

/** The Draft holds nothing new since the previous Release. */
export class NothingToReleaseError extends Error {
  constructor(readonly previous: number) {
    super(`Nothing changed since Release ${previous}.`);
    this.name = 'NothingToReleaseError';
  }
}

/** The Draft (or the latest Release) changed after the preview; look at the new preview before cutting. */
export class DraftChangedError extends Error {
  constructor() {
    super('The Draft changed while you were looking at it. Check what changed again before cutting the Release.');
    this.name = 'DraftChangedError';
  }
}

export class ReleaseNotFoundError extends Error {
  constructor(number: number) {
    super(`There is no Release ${number}.`);
    this.name = 'ReleaseNotFoundError';
  }
}

/** The latest Release, where the prod app Syncs it from; the same document shape as the Draft's. */
function latestDoc(studio: Studio) {
  return doc(studio.db, 'snapshots', 'release');
}

function releaseDoc(studio: Studio, number: number) {
  return doc(studio.db, 'releases', String(number));
}

/** A Release's frozen parts: `snapshot` (as the apps get it) and `draft` (the Draft's items, for rollback). */
function partDoc(studio: Studio, number: number, part: 'snapshot' | 'draft') {
  return doc(releaseDoc(studio, number), 'parts', part);
}

/** A Draft item as a Release keeps it: its content and the version it had. */
type ReleasedItems = Record<string, { content: ItemContent; version: number }>;

interface Prepared {
  preview: ReleasePreview;
  snapshot: Snapshot;
  live: Item[];
}

async function prepare(studio: Studio, today = todayIso()): Promise<Prepared> {
  const [live, latest] = await Promise.all([liveItems(studio), getDoc(latestDoc(studio))]);
  const previous = latest.exists() ? (JSON.parse(latest.data().snapshot) as Snapshot) : null;
  const number = (previous?.releaseNumber ?? 0) + 1;
  const { snapshot, leftOut } = await snapshotOf(live, number);
  const preview = { number, hash: snapshot.hash, changes: releaseChanges(previous, snapshot), leftOut, checks: releaseChecks(snapshot, today) };
  return { preview, snapshot, live };
}

/** What cutting a Release now would release, and what changed since the previous one. */
export async function previewRelease(studio: Studio): Promise<ReleasePreview> {
  return (await prepare(studio)).preview;
}

/**
 * Cuts the next Release from the Draft, exactly as `preview` showed it, and makes it the one the
 * prod app Syncs. A Release is never changed afterwards (the security rules refuse it).
 */
export async function cutRelease(studio: Studio, preview: ReleasePreview): Promise<Release> {
  await requirePublisher(studio);
  const { preview: now, snapshot, live } = await prepare(studio);
  if (now.changes.length === 0) throw new NothingToReleaseError(now.number - 1);
  if (now.hash !== preview.hash) throw new DraftChangedError();

  const json = JSON.stringify(snapshot);
  const items: ReleasedItems = Object.fromEntries(live.map((i) => [i.id, { content: i.content, version: i.version }]));
  const itemsJson = JSON.stringify(items);
  for (const text of [json, itemsJson]) {
    if (new TextEncoder().encode(text).length > MAX_SNAPSHOT_BYTES) {
      throw new DraftNotReadyError(['the Draft is larger than the 1 MB a Firestore document holds']);
    }
  }

  const uid = studio.auth.currentUser?.uid ?? '';
  const number = now.number;
  await runTransaction(studio.db, async (tx) => {
    // Another Publisher may have cut a Release since the preview: this one would no longer be next.
    const latest = await tx.get(latestDoc(studio));
    if ((latest.exists() ? (latest.data().releaseNumber as number) : 0) !== number - 1) throw new DraftChangedError();
    tx.set(partDoc(studio, number, 'snapshot'), { json });
    tx.set(partDoc(studio, number, 'draft'), { json: itemsJson });
    tx.set(releaseDoc(studio, number), { number, hash: snapshot.hash, changes: now.changes, cutBy: uid, cutAt: serverTimestamp() });
    tx.set(latestDoc(studio), { snapshot: json, hash: snapshot.hash, releaseNumber: number, exportedBy: uid, exportedAt: serverTimestamp() });
  });
  const [cut, names] = await Promise.all([getDoc(releaseDoc(studio, number)), memberNames(studio)]);
  return toRelease(cut.data()!, names);
}

/** Every Release, newest first. */
export async function listReleases(studio: Studio): Promise<Release[]> {
  const [snapshot, names] = await Promise.all([
    getDocs(query(collection(studio.db, 'releases'), orderBy('number', 'desc'))),
    memberNames(studio),
  ]);
  return snapshot.docs.map((d) => toRelease(d.data(), names));
}

/** Release `number` as the apps got it; one cut before format 2 reads with no Sources, Needs or Need texts. */
export async function releaseSnapshot(studio: Studio, number: number): Promise<Snapshot> {
  const part = await getDoc(partDoc(studio, number, 'snapshot'));
  if (!part.exists()) throw new ReleaseNotFoundError(number);
  return asFormat2(JSON.parse(part.data().json) as Snapshot);
}

/**
 * Rolls the whole Draft back to how it was when Release `number` was cut, unfinished work included:
 * each item that differs is restored to its version then, each item added since is deleted. Every
 * change is an ordinary save in the item's history, so the rollback itself can be undone item by
 * item. Returns how many items changed. (An item another Author adds while it runs is not deleted.)
 */
export async function rollBackDraft(studio: Studio, number: number): Promise<number> {
  await requirePublisher(studio);
  const part = await getDoc(partDoc(studio, number, 'draft'));
  if (!part.exists()) throw new ReleaseNotFoundError(number);
  const released = JSON.parse(part.data().json) as ReleasedItems;
  const itemsRef = collection(studio.db, 'draft', 'kb', 'items');
  const ids = [...new Set([...Object.keys(released), ...(await getDocs(itemsRef)).docs.map((d) => d.id)])].sort(byCodePoint);
  const uid = studio.auth.currentUser?.uid ?? '';

  return runTransaction(studio.db, async (tx) => {
    const current = await Promise.all(ids.map((id) => tx.get(doc(itemsRef, id))));
    let changed = 0;
    current.forEach((d, i) => {
      const was = released[ids[i]];
      const now = d.exists() ? d.data() : null;
      const live = now !== null && now.deleted !== true;
      let save: { content: ItemContent; deleted: boolean; action: HistoryAction; restoredFrom?: number } | null = null;
      if (was && (!live || canonicalJson(now.content) !== canonicalJson(was.content))) {
        save = { content: was.content, deleted: false, action: now ? 'restore' : 'create', restoredFrom: now ? was.version : undefined };
      } else if (!was && live) {
        save = { content: now.content, deleted: true, action: 'delete' };
      }
      if (!save) return;
      const version = ((now?.version as number | undefined) ?? 0) + 1;
      const saved = { content: save.content, deleted: save.deleted, version, savedBy: uid, savedAt: serverTimestamp() };
      tx.set(d.ref, saved);
      const restored = save.restoredFrom === undefined ? {} : { restoredFrom: save.restoredFrom };
      tx.set(doc(d.ref, 'history', String(version)), { ...saved, action: save.action, ...restored });
      changed++;
    });
    return changed;
  });
}

/**
 * What changed from the `previous` Release to `next`, one line per language setting, card, image and
 * App Text, e.g. `Card "Water" changed: text in cs; now a Tip`. Empty when only the number differs.
 */
export function releaseChanges(previous: Snapshot | null, next: Snapshot): string[] {
  if (previous === null) {
    const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
    return [
      `First Release: ${count(next.cards.length, 'Knowledge Card', 'Knowledge Cards')}, ${count(next.images.length, 'image', 'images')}, ` +
        `${count(Object.keys(next.appTexts).length, 'App Text', 'App Texts')}, languages ${next.languages.join(', ')}`,
    ];
  }
  previous = asFormat2(previous);
  const lines: string[] = [];
  const added = next.languages.filter((l) => !previous.languages.includes(l));
  const removed = previous.languages.filter((l) => !next.languages.includes(l));
  if (added.length || removed.length) {
    lines.push(`Languages: ${[added.length ? `${added.join(', ')} added` : '', removed.length ? `${removed.join(', ')} removed` : ''].filter(Boolean).join('; ')}`);
  }
  if (previous.fallbackLanguage !== next.fallbackLanguage) lines.push(`Fallback Language: ${next.fallbackLanguage}`);
  if (!same(previous.assistantInstructions, next.assistantInstructions)) lines.push('Assistant Instructions changed');

  const cardTitle = (c: SnapshotCard, s: Snapshot) => (c.versions[s.fallbackLanguage] ?? Object.values(c.versions)[0]).title;
  lines.push(
    ...compare(previous.cards, next.cards, (c) => c.id, (c, s) => `Card "${cardTitle(c, s)}"`, previous, next, (was, now) => {
      const languages = [...new Set([...Object.keys(was.versions), ...Object.keys(now.versions)])]
        .filter((l) => !same(was.versions[l], now.versions[l]))
        .sort(byCodePoint);
      return [
        languages.length ? `text in ${languages.join(', ')}` : '',
        same(was.folder, now.folder) ? '' : `moved to ${now.folder.length ? now.folder.join(' / ') : 'Knowledge Cards'}`,
        was.isTip === now.isTip ? '' : now.isTip ? 'now a Tip' : 'no longer a Tip',
        same(was.images, now.images) ? '' : 'images',
        same(was.sources, now.sources) ? '' : 'Sources',
        same(was.verifiedOn, now.verifiedOn) ? '' : 'Verified on',
      ].filter(Boolean);
    }),
  );
  lines.push(...compare(previous.images, next.images, (m) => m.id, (m) => `Image "${m.id}"`, previous, next, () => []));
  lines.push(...compare(previous.needs, next.needs, (n) => n.id, (n) => `Need "${n.id}"`, previous, next, () => []));
  const texts = (s: Snapshot) => Object.entries(s.appTexts).map(([key, t]) => ({ key, t }));
  lines.push(...compare(texts(previous), texts(next), (e) => e.key, (e) => `App Text "${e.key}"`, previous, next, () => []));
  return lines;
}

/**
 * A Release as format 2. Releases cut before format 2 have no Sources, Needs or Need texts; read
 * with none, so the first format 2 Release does not list every card as changed.
 */
function asFormat2(s: Snapshot): Snapshot {
  return {
    ...s,
    needs: s.needs ?? [],
    cards: s.cards.map((c) => ({
      ...c,
      sources: c.sources ?? [],
      versions: Object.fromEntries(Object.entries(c.versions).map(([l, v]) => [l, { ...v, needTexts: v.needTexts ?? {} }])),
    })),
  };
}

/** Added, then removed, then changed items, each by label; `details` names what changed in an item. */
function compare<T>(
  before: T[],
  after: T[],
  id: (t: T) => string,
  label: (t: T, s: Snapshot) => string,
  previous: Snapshot,
  next: Snapshot,
  details: (was: T, now: T) => string[],
): string[] {
  const was = new Map(before.map((t) => [id(t), t]));
  const now = new Map(after.map((t) => [id(t), t]));
  const sorted = (list: string[]) => list.sort(byCodePoint);
  const added = sorted(after.filter((t) => !was.has(id(t))).map((t) => `${label(t, next)} added`));
  const removed = sorted(before.filter((t) => !now.has(id(t))).map((t) => `${label(t, previous)} removed`));
  const changed = sorted(
    after.flatMap((t) => {
      const old = was.get(id(t));
      if (old === undefined || same(old, t)) return [];
      const what = details(old, t);
      return [`${label(t, next)} changed${what.length ? `: ${what.join('; ')}` : ''}`];
    }),
  );
  return [...added, ...removed, ...changed];
}

function same(a: unknown, b: unknown): boolean {
  return canonicalJson(a ?? null) === canonicalJson(b ?? null);
}

async function memberNames(studio: Studio): Promise<Map<string, string>> {
  return new Map((await listMembers(studio)).map((m) => [m.uid, memberName(m)]));
}

function toRelease(data: DocumentData, names: Map<string, string>): Release {
  return {
    number: data.number,
    hash: data.hash,
    changes: data.changes,
    author: names.get(data.cutBy) ?? 'Unknown author',
    cutAt: (data.cutAt as Timestamp).toDate(),
  };
}
