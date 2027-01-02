import type { CardContent, CardSource, CardVersion, Language, NeedNode } from './knowledgeBase';
import { isWebAddress } from './snapshot';

// Filling a Knowledge Card from JSON: an Author asks an AI for the JSON (with the prompt from `cardJsonPrompt`), pastes it
// into the card editor, and `applyCardJson` merges it into the working copy. Nothing is saved until the Author saves.

/** The pasted text cannot be applied; the message says what to fix, in words the Author can pass back to the AI. */
export class CardJsonError extends Error {}

/** What the JSON may be matched against: the Knowledge Base as the editor sees it. */
export interface CardJsonContext {
  /** Languages the card may hold versions in. */
  languages: Language[];
  /** Topic folders with their full path, e.g. `Power / Blackout`. */
  folders: { id: string; name: string; path: string }[];
  needs: Pick<NeedNode, 'needId' | 'title'>[];
}

const TOP_LEVEL = ['folder', 'isTip', 'versions', 'sources'];
const VERSION_FIELDS = ['title', 'body', 'keywords', 'needTexts'];

/** The instructions an AI gets, listing what this Knowledge Base has (languages, folders, Needs) so its JSON fits. */
export function cardJsonPrompt(context: CardJsonContext): string {
  const list = (lines: string[], none: string) => (lines.length > 0 ? lines.map((l) => `- ${l}`).join('\n') : none);
  return `You write Knowledge Cards for a civil-preparedness app: short, practical guidance for citizens (what to do in a power cut, flood, evacuation and similar). I will give you either a topic or the facts I have. Answer with ONE JSON object that fills in a card, and nothing else: no explanation, no comments. A single \`\`\`json code block is fine.

## Shape

{
  "folder": "Power / Blackout",
  "isTip": false,
  "versions": {
    "cs": {
      "title": "Co dělat při výpadku proudu",
      "body": "## Hned\\n\\n- Zhasněte...\\n\\n## Potom\\n\\n1. Zkontrolujte...",
      "keywords": ["blackout", "výpadek proudu"],
      "needTexts": { "<need id>": "Text for someone with this Need." }
    }
  },
  "sources": [
    { "label": { "cs": "Příručka HZS ČR" }, "url": "https://example.gov/handbook" }
  ]
}

## Fields

Leave out any field you have nothing good to put in. Never add other fields.

- "versions" (object, required): one entry per language, keyed by language code. Write each language natively; do not translate word for word. Languages this Knowledge Base uses:
${list(context.languages.map((l) => `"${l}"`), '- (none)')}
  Write in every language I ask for; if I name none, write the first one listed. Each version has:
  - "title" (string): the card's title, one line, plain text, under 80 characters. Say what the citizen needs to do or know.
  - "body" (string): the card's text as Markdown. Allowed: "## " headings (level 2 only; there is no level 1 or 3; the title is separate), paragraphs separated by a blank line, **bold**, *italic*, bullet lists ("- item") and numbered lists ("1. item"). Not allowed: links, images, tables, code, quotes, HTML, emoji. Write "\\n" for a line break inside the JSON string. Put the most urgent action first; use numbered lists for steps that must happen in order and bullets for everything else; keep sentences short and in the imperative.
  - "keywords" (array of strings): words and synonyms a citizen might use when asking the Assistant about this, including everyday and colloquial ones. 5 to 15 items, lower case.
  - "needTexts" (object): what the card additionally means for a citizen who has a given Need. Keys are Need ids from the list below, values are Markdown like "body". Only add a Need when the card really changes for them; most cards need none or one or two.
- "folder" (string or null): the topic folder, written exactly as one of the paths below. Leave it out when none fits.
- "isTip" (true or false): true only for a very short, universally useful tip that the app shows on its own while the Assistant loads. Default false.
- "sources" (array): where the guidance comes from. Each has "label" (object: language code to the source's name, in the same languages as the versions) and "url" (a web address starting with http:// or https://, or "" for none). Only list sources I gave you or that you are certain exist; never invent a source or a web address. Leave "sources" out if there are none.

## Topic folders
${list(context.folders.map((f) => f.path), '- (none yet: leave "folder" out)')}

## Needs (id: name)
${list(context.needs.map((n) => `${n.needId}: ${n.title}`), '- (none yet: leave "needTexts" out)')}

## Rules

- Use only facts from what I give you or that are well established; if something is uncertain or depends on the place, say so in the text or leave it out. Never invent numbers, phone numbers, addresses or legal claims.
- Write for ordinary people under stress: simple words, no jargon.
- The output must be valid JSON: double quotes, no trailing commas, no comments.

My topic or information:
`;
}

/** What applying the JSON did, for the Author to read before saving. */
export interface CardJsonResult {
  card: CardContent;
  /** Languages whose version was written. */
  languages: Language[];
  /** Things left out because they matched nothing, e.g. a folder that does not exist. */
  skipped: string[];
}

/** The JSON inside text an AI may have wrapped in a code block or a sentence. */
function jsonOf(text: string): string {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(text);
  const inner = (fenced ? fenced[1] : text).trim();
  const start = inner.indexOf('{');
  const end = inner.lastIndexOf('}');
  return start >= 0 && end > start ? inner.slice(start, end + 1) : inner;
}

const isObject = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);

function unknownKeys(object: Record<string, unknown>, allowed: string[], where: string) {
  const unknown = Object.keys(object).filter((k) => !allowed.includes(k));
  if (unknown.length > 0) {
    throw new CardJsonError(`Unknown field ${unknown.map((k) => `"${k}"`).join(', ')} in ${where}. Allowed: ${allowed.join(', ')}.`);
  }
}

function text(value: unknown, where: string): string {
  if (typeof value !== 'string') throw new CardJsonError(`${where} must be a string.`);
  return value;
}

/** Merges the JSON into `card`: what it names replaces what the card had, everything else is kept. Throws `CardJsonError`. */
export function applyCardJson(card: CardContent, pasted: string, context: CardJsonContext): CardJsonResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonOf(pasted));
  } catch {
    throw new CardJsonError('This is not valid JSON. Ask the AI for valid JSON only.');
  }
  if (!isObject(parsed)) throw new CardJsonError('The JSON must be one object { … }.');
  unknownKeys(parsed, TOP_LEVEL, 'the card');

  const skipped: string[] = [];
  let next: CardContent = { ...card };

  if ('isTip' in parsed) {
    if (typeof parsed.isTip !== 'boolean') throw new CardJsonError('"isTip" must be true or false.');
    next.isTip = parsed.isTip;
  }

  if ('folder' in parsed) {
    if (parsed.folder === null || parsed.folder === '') next.folder = null;
    else {
      const wanted = text(parsed.folder, '"folder"').trim().toLowerCase();
      const found =
        context.folders.find((f) => f.path.toLowerCase() === wanted) ?? context.folders.find((f) => f.name.toLowerCase() === wanted);
      if (found) next.folder = found.id;
      else skipped.push(`Folder "${parsed.folder}" does not exist; the card stays where it is.`);
    }
  }

  const written: Language[] = [];
  if ('versions' in parsed) {
    if (!isObject(parsed.versions)) throw new CardJsonError('"versions" must be an object keyed by language code.');
    const versions = { ...next.versions };
    for (const [language, raw] of Object.entries(parsed.versions)) {
      if (!context.languages.includes(language)) {
        throw new CardJsonError(`"${language}" is not a language of this Knowledge Base (${context.languages.join(', ')}).`);
      }
      const where = `versions.${language}`;
      if (!isObject(raw)) throw new CardJsonError(`${where} must be an object.`);
      unknownKeys(raw, VERSION_FIELDS, where);
      const was = versions[language];
      const version: CardVersion = { ...(was ?? { title: '', body: '', keywords: [] }) };
      if ('title' in raw) version.title = text(raw.title, `${where}.title`).replace(/\s*\n\s*/g, ' ').trim();
      if ('body' in raw) version.body = text(raw.body, `${where}.body`).trim();
      if ('keywords' in raw) {
        if (!Array.isArray(raw.keywords) || raw.keywords.some((k) => typeof k !== 'string')) {
          throw new CardJsonError(`${where}.keywords must be a list of strings.`);
        }
        version.keywords = [...new Set((raw.keywords as string[]).map((k) => k.trim()).filter(Boolean))];
      }
      if ('needTexts' in raw) {
        if (!isObject(raw.needTexts)) throw new CardJsonError(`${where}.needTexts must be an object keyed by Need id.`);
        const needTexts = { ...(was?.needTexts ?? {}) };
        for (const [key, value] of Object.entries(raw.needTexts)) {
          const need =
            context.needs.find((n) => n.needId === key) ?? context.needs.find((n) => n.title.toLowerCase() === key.trim().toLowerCase());
          if (!need) {
            skipped.push(`Need "${key}" does not exist; its text in ${language} was left out.`);
            continue;
          }
          needTexts[need.needId] = text(value, `${where}.needTexts.${key}`).trim();
        }
        if (Object.keys(needTexts).length > 0) version.needTexts = needTexts;
      }
      versions[language] = version;
      written.push(language);
    }
    next = { ...next, versions };
  }

  if ('sources' in parsed) {
    if (!Array.isArray(parsed.sources)) throw new CardJsonError('"sources" must be a list.');
    next.sources = parsed.sources.map((s, i): CardSource => {
      const where = `sources[${i}]`;
      if (!isObject(s)) throw new CardJsonError(`${where} must be an object.`);
      unknownKeys(s, ['label', 'url'], where);
      if (!isObject(s.label)) throw new CardJsonError(`${where}.label must be an object: language code to name.`);
      const label: Record<Language, string> = {};
      for (const [l, name] of Object.entries(s.label)) {
        const trimmed = text(name, `${where}.label.${l}`).trim();
        if (trimmed) label[l] = trimmed;
      }
      if (Object.keys(label).length === 0) throw new CardJsonError(`${where} needs a label in at least one language.`);
      const url = s.url === undefined ? '' : text(s.url, `${where}.url`).trim();
      if (url && !isWebAddress(url)) throw new CardJsonError(`${where}.url must start with http:// or https:// and have no spaces.`);
      return { label, url };
    });
  }

  return { card: next, languages: written, skipped };
}
