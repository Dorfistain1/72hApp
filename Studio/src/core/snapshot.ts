// The Knowledge Base snapshot contract (`contract/snapshot.md`): its shape, its validator, its hash.
// The app's validator (`loadSnapshot` in Android/src/core) checks the same rules; both run the
// shared fixtures in `contract/fixtures`.
import type { Language } from './knowledgeBase';

/** The snapshot format version the Studio writes. */
export const SNAPSHOT_FORMAT_VERSION = 2;

/** One language's version of a card in the snapshot contract's shape; the Studio's marks (work in progress) are not part of it. */
export interface SnapshotCardVersion {
  title: string;
  /** Markdown. */
  body: string;
  keywords: string[];
  /** Need id: what this card means for someone with that Need. */
  needTexts: Record<string, string>;
}

/** Where a card's guidance comes from: a label per language and an optional http(s) address. */
export interface SnapshotSource {
  label: Record<Language, string>;
  url?: string | null;
}

/** A kind of special situation that changes how guidance applies (ADR-0005). */
export interface SnapshotNeed {
  id: string;
  name: Record<Language, string>;
  /** Example profiles, one per line. */
  description: Record<Language, string>;
}

/** A Knowledge Card in the snapshot contract's shape. */
export interface SnapshotCard {
  id: string;
  /** Topic folder names, outermost first. */
  folder: string[];
  isTip: boolean;
  images: string[];
  versions: Record<Language, SnapshotCardVersion>;
  sources: SnapshotSource[];
  /** `YYYY-MM-DD`; absent when no Author has checked the card yet. */
  verifiedOn?: string | null;
}

/** An image in the snapshot contract's image manifest. */
export interface SnapshotImage {
  id: string;
  url: string;
  sha256: string;
  description: Record<Language, string>;
}

/** A whole Knowledge Base, a Draft or a Release, as one JSON document. */
export interface Snapshot {
  formatVersion: typeof SNAPSHOT_FORMAT_VERSION;
  kind: 'draft' | 'release';
  /** Releases only. */
  releaseNumber?: number;
  /** `sha256:` + 64 hex digits; see [snapshotHash]. */
  hash: string;
  languages: Language[];
  fallbackLanguage: Language;
  assistantInstructions: Record<Language, string>;
  appTexts: Record<string, Record<Language, string>>;
  images: SnapshotImage[];
  needs: SnapshotNeed[];
  cards: SnapshotCard[];
}

/**
 * The hash identifying a snapshot's content: SHA-256 of its JSON without `hash`, with every
 * object's keys sorted, so equal content always gives an equal hash.
 */
export async function snapshotHash(snapshot: Omit<Snapshot, 'hash'>): Promise<string> {
  const { hash: _hash, ...content } = snapshot as Partial<Snapshot>;
  const bytes = new TextEncoder().encode(canonicalJson(content));
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return `sha256:${Array.from(digest, (b) => b.toString(16).padStart(2, '0')).join('')}`;
}

/** How the team sees a hash: its first 8 hex digits, the same in the Studio and in the dev app. */
export function shortHash(hash: string): string {
  return hash.replace(/^sha256:/, '').slice(0, 8);
}

/** Orders strings by code point, the same on every machine (unlike `localeCompare`). */
export function byCodePoint(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** JSON with every object's keys sorted and no spaces: equal values always give equal text. */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => byCodePoint(a, b));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

type Shape = 'string' | 'boolean' | 'int' | { list: Shape } | { map: Shape } | { object: Record<string, Shape> };

const TEXTS: Shape = { map: 'string' };
const SNAPSHOT_SHAPE: Shape = {
  object: {
    formatVersion: 'int',
    kind: 'string',
    releaseNumber: 'int',
    hash: 'string',
    languages: { list: 'string' },
    fallbackLanguage: 'string',
    assistantInstructions: TEXTS,
    appTexts: { map: TEXTS },
    images: { list: { object: { id: 'string', url: 'string', sha256: 'string', description: TEXTS } } },
    needs: { list: { object: { id: 'string', name: TEXTS, description: TEXTS } } },
    cards: {
      list: {
        object: {
          id: 'string',
          folder: { list: 'string' },
          isTip: 'boolean',
          images: { list: 'string' },
          sources: { list: { object: { label: TEXTS, url: 'string' } } },
          verifiedOn: 'string',
          versions: {
            map: { object: { title: 'string', body: 'string', keywords: { list: 'string' }, needTexts: { map: 'string' } } },
          },
        },
      },
    },
  },
};

/**
 * Checks a parsed snapshot against the contract; returns every error, each starting with where it is
 * (e.g. `cards[0].images[0]: …`), or nothing when the snapshot is valid. As in the app, shape
 * errors (unknown fields, wrong types) are reported alone, before any other rule is checked.
 */
export function validateSnapshot(value: unknown): string[] {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return ['snapshot: must be a JSON object'];
  const root = value as Record<string, unknown>;
  if (root.formatVersion !== SNAPSHOT_FORMAT_VERSION) {
    return [`formatVersion: expected ${SNAPSHOT_FORMAT_VERSION}, found ${JSON.stringify(root.formatVersion) ?? 'nothing'}`];
  }
  const shapeErrors: string[] = [];
  checkShape(root, SNAPSHOT_SHAPE, '', shapeErrors);
  if (shapeErrors.length > 0) return shapeErrors;
  return checkRules(root as unknown as Wire);
}

function checkShape(value: unknown, shape: Shape, path: string, out: string[]): void {
  const child = (key: string) => (path ? `${path}.${key}` : key);
  const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
  // Every field may be null; a null required field is reported as missing by the rules.
  if (value === null) return;
  if (shape === 'string') {
    if (typeof value !== 'string') out.push(`${path}: must be a string`);
  } else if (shape === 'boolean') {
    if (typeof value !== 'boolean') out.push(`${path}: must be true or false`);
  } else if (shape === 'int') {
    if (!Number.isInteger(value)) out.push(`${path}: must be a whole number`);
  } else if ('list' in shape) {
    if (!Array.isArray(value)) out.push(`${path}: must be a list`);
    else value.forEach((v, i) => checkShape(v, shape.list, `${path}[${i}]`, out));
  } else if ('map' in shape) {
    if (!isObject(value)) out.push(`${path}: must be an object`);
    else for (const [k, v] of Object.entries(value)) checkShape(v, shape.map, child(k), out);
  } else if (!isObject(value)) {
    out.push(`${path}: must be an object`);
  } else {
    for (const [k, v] of Object.entries(value)) {
      if (!(k in shape.object)) out.push(`${child(k)}: unknown field`);
      else checkShape(v, shape.object[k], child(k), out);
    }
  }
}

// After the shape check: every field has the right type, or is null or absent.
type Maybe<T> = T | null | undefined;
interface Wire {
  kind?: Maybe<string>;
  releaseNumber?: Maybe<number>;
  hash?: Maybe<string>;
  languages?: Maybe<string[]>;
  fallbackLanguage?: Maybe<string>;
  assistantInstructions?: Maybe<Record<string, string>>;
  appTexts?: Maybe<Record<string, Record<string, string>>>;
  images?: Maybe<{ id?: Maybe<string>; url?: Maybe<string>; sha256?: Maybe<string>; description?: Maybe<Record<string, string>> }[]>;
  needs?: Maybe<{ id?: Maybe<string>; name?: Maybe<Record<string, string>>; description?: Maybe<Record<string, string>> }[]>;
  cards?: Maybe<
    {
      id?: Maybe<string>;
      folder?: Maybe<string[]>;
      isTip?: Maybe<boolean>;
      images?: Maybe<string[]>;
      sources?: Maybe<{ label?: Maybe<Record<string, string>>; url?: Maybe<string> }[]>;
      verifiedOn?: Maybe<string>;
      versions?: Maybe<
        Record<
          string,
          { title?: Maybe<string>; body?: Maybe<string>; keywords?: Maybe<string[]>; needTexts?: Maybe<Record<string, string>> }
        >
      >;
    }[]
  >;
}

const HASH = /^sha256:[0-9a-f]{64}$/;
const SHA256_HEX = /^[0-9a-f]{64}$/;
/** A language code the snapshot contract accepts, e.g. `cs` or `pt-BR`. */
export const LANGUAGE_CODE = /^[a-z]{2,3}(-[A-Z]{2})?$/;
// Ids become file names and Skill names on the phone, so keep them simple.
const ID = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const URL = /^https?:\/\/\S+$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const ID_RULE = 'must be lowercase letters, digits and single hyphens, e.g. "first-aid"';

function checkRules(s: Wire): string[] {
  const errors: string[] = [];
  const error = (path: string, problem: string) => errors.push(`${path}: ${problem}`);
  const missing = (v: unknown) => v === null || v === undefined;
  const blank = (t: string) => t.trim() === '';

  if (missing(s.kind)) error('kind', 'missing');
  else if (s.kind !== 'draft' && s.kind !== 'release') error('kind', `must be "draft" or "release", found "${s.kind}"`);
  if (s.kind === 'release' && missing(s.releaseNumber)) error('releaseNumber', 'missing for a Release');
  else if (s.kind === 'release' && s.releaseNumber! < 0) error('releaseNumber', 'must not be negative');
  else if (s.kind === 'draft' && !missing(s.releaseNumber)) error('releaseNumber', 'a Draft has no number');

  if (missing(s.hash)) error('hash', 'missing');
  else if (!HASH.test(s.hash!)) error('hash', 'must be "sha256:" + 64 lowercase hex digits');

  if (missing(s.languages)) error('languages', 'missing');
  else {
    if (s.languages!.length === 0) error('languages', 'must list at least one language');
    s.languages!.forEach((l, i) => {
      if (!LANGUAGE_CODE.test(l)) error(`languages[${i}]`, `"${l}" is not a language code like "cs" or "en"`);
    });
    for (const d of duplicates(s.languages!)) error('languages', `"${d}" is listed twice`);
  }
  const known = new Set(s.languages ?? []);
  const checkLanguages = (path: string, versions: Record<string, unknown>) => {
    for (const l of Object.keys(versions)) if (!known.has(l)) error(`${path}.${l}`, `language "${l}" is not in languages`);
  };
  const checkNotBlank = (path: string, text: string) => {
    if (blank(text)) error(path, 'must not be empty');
  };
  const checkTexts = (path: string, texts: Record<string, string>) => {
    checkLanguages(path, texts);
    for (const [l, t] of Object.entries(texts)) checkNotBlank(`${path}.${l}`, t);
  };

  if (missing(s.fallbackLanguage)) error('fallbackLanguage', 'missing');
  else if (!known.has(s.fallbackLanguage!)) error('fallbackLanguage', `"${s.fallbackLanguage}" is not in languages`);

  if (missing(s.assistantInstructions)) error('assistantInstructions', 'missing');
  else {
    if (Object.keys(s.assistantInstructions!).length === 0) error('assistantInstructions', 'must exist in at least one language');
    checkTexts('assistantInstructions', s.assistantInstructions!);
  }

  if (missing(s.appTexts)) error('appTexts', 'missing');
  else
    for (const [key, versions] of Object.entries(s.appTexts!)) {
      if (blank(key)) error('appTexts', 'a key must not be empty');
      if (Object.keys(versions).length === 0) error(`appTexts.${key}`, 'must exist in at least one language');
      checkTexts(`appTexts.${key}`, versions);
    }

  const imageIds = new Set<string>();
  if (missing(s.images)) error('images', 'missing');
  else
    s.images!.forEach((image, i) => {
      const path = `images[${i}]`;
      if (missing(image.id)) error(`${path}.id`, 'missing');
      else if (!ID.test(image.id!)) error(`${path}.id`, `"${image.id}" ${ID_RULE}`);
      else if (imageIds.has(image.id!)) error(`${path}.id`, `"${image.id}" is used by another image`);
      else imageIds.add(image.id!);
      if (missing(image.url)) error(`${path}.url`, 'missing');
      else if (!URL.test(image.url!)) error(`${path}.url`, `"${image.url}" is not an http(s) URL`);
      if (missing(image.sha256)) error(`${path}.sha256`, 'missing');
      else if (!SHA256_HEX.test(image.sha256!)) error(`${path}.sha256`, 'must be 64 lowercase hex digits');
      if (missing(image.description)) error(`${path}.description`, 'missing');
      else checkTexts(`${path}.description`, image.description!);
    });

  const needIds = new Set<string>();
  if (missing(s.needs)) error('needs', 'missing');
  else
    s.needs!.forEach((need, i) => {
      const path = `needs[${i}]`;
      if (missing(need.id)) error(`${path}.id`, 'missing');
      else if (!ID.test(need.id!)) error(`${path}.id`, `"${need.id}" ${ID_RULE}`);
      else if (needIds.has(need.id!)) error(`${path}.id`, `"${need.id}" is used by another Need`);
      else needIds.add(need.id!);
      if (missing(need.name)) error(`${path}.name`, 'missing');
      else {
        if (Object.keys(need.name!).length === 0) error(`${path}.name`, 'must exist in at least one language');
        checkTexts(`${path}.name`, need.name!);
      }
      if (missing(need.description)) error(`${path}.description`, 'missing');
      else checkTexts(`${path}.description`, need.description!);
    });

  const cardIds = new Set<string>();
  if (missing(s.cards)) error('cards', 'missing');
  else
    s.cards!.forEach((card, i) => {
      const path = `cards[${i}]`;
      if (missing(card.id)) error(`${path}.id`, 'missing');
      else if (!ID.test(card.id!)) error(`${path}.id`, `"${card.id}" ${ID_RULE}`);
      else if (cardIds.has(card.id!)) error(`${path}.id`, `"${card.id}" is used by another card`);
      else cardIds.add(card.id!);
      if (missing(card.folder)) error(`${path}.folder`, 'missing');
      else card.folder!.forEach((name, j) => checkNotBlank(`${path}.folder[${j}]`, name));
      if (missing(card.isTip)) error(`${path}.isTip`, 'missing');
      if (missing(card.images)) error(`${path}.images`, 'missing');
      else {
        card.images!.forEach((id, j) => {
          if (!imageIds.has(id)) error(`${path}.images[${j}]`, `no image with id "${id}" in images`);
        });
        for (const d of duplicates(card.images!)) error(`${path}.images`, `"${d}" is attached twice`);
      }
      if (missing(card.sources)) error(`${path}.sources`, 'missing');
      else
        card.sources!.forEach((source, j) => {
          const sourcePath = `${path}.sources[${j}]`;
          if (missing(source.label)) error(`${sourcePath}.label`, 'missing');
          else {
            if (Object.keys(source.label!).length === 0) error(`${sourcePath}.label`, 'must exist in at least one language');
            checkTexts(`${sourcePath}.label`, source.label!);
          }
          if (!missing(source.url) && !URL.test(source.url!)) error(`${sourcePath}.url`, `"${source.url}" is not an http(s) URL`);
        });
      if (!missing(card.verifiedOn) && !isDate(card.verifiedOn!)) {
        error(`${path}.verifiedOn`, `"${card.verifiedOn}" is not a date like "2026-03-14"`);
      }
      if (missing(card.versions)) error(`${path}.versions`, 'missing');
      else {
        if (Object.keys(card.versions!).length === 0) error(`${path}.versions`, 'must exist in at least one language');
        checkLanguages(`${path}.versions`, card.versions!);
        for (const [language, version] of Object.entries(card.versions!)) {
          const v = `${path}.versions.${language}`;
          if (missing(version.title)) error(`${v}.title`, 'missing');
          else checkNotBlank(`${v}.title`, version.title!);
          if (missing(version.body)) error(`${v}.body`, 'missing');
          else checkNotBlank(`${v}.body`, version.body!);
          if (missing(version.keywords)) error(`${v}.keywords`, 'missing');
          else version.keywords!.forEach((k, j) => checkNotBlank(`${v}.keywords[${j}]`, k));
          if (missing(version.needTexts)) error(`${v}.needTexts`, 'missing');
          else
            for (const [needId, text] of Object.entries(version.needTexts!)) {
              if (!needIds.has(needId)) error(`${v}.needTexts.${needId}`, `no Need with id "${needId}" in needs`);
              checkNotBlank(`${v}.needTexts.${needId}`, text);
            }
        }
      }
    });

  return errors;
}

/** Whether the contract accepts `text` as a web address: http(s), no spaces. */
export function isWebAddress(text: string): boolean {
  return URL.test(text);
}

/** `YYYY-MM-DD`, a day that exists. */
function isDate(text: string): boolean {
  if (!DATE.test(text)) return false;
  const date = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === text;
}

function duplicates<T>(list: T[]): T[] {
  return [...new Set(list.filter((x, i) => list.indexOf(x) !== i))];
}
