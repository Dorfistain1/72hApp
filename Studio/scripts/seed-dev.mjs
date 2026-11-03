// Seeds the local emulators for `npm run dev`: a Publisher, an active invite
// link and the app's sample Knowledge Base (cards without their images,
// Assistant Instructions, App Texts), so the Studio is not empty and the dev
// app can Sync its Draft. Emulator data is thrown away when `npm run dev` stops.
import { readFile } from 'node:fs/promises';

const projectId = 'demo-72h';
const auth = 'http://127.0.0.1:9099';
const firestore = `http://127.0.0.1:8080/v1/projects/${projectId}/databases/(default)/documents`;

const publisher = { email: 'publisher@example.com', password: 'publisher-123' };
const inviteToken = 'dev-invite';

async function call(url, init) {
  const response = await fetch(url, init);
  if (!response.ok) throw new Error(`${init.method} ${url}: ${response.status} ${await response.text()}`);
  return response.json();
}

/** A JavaScript value as a Firestore REST value. */
function value(v) {
  if (v === null) return { nullValue: null };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') return { integerValue: String(v) };
  if (v instanceof Date) return { timestampValue: v.toISOString() };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(value) } };
  if (typeof v === 'object') return { mapValue: { fields: fields(v) } };
  return { stringValue: v };
}

function fields(object) {
  return Object.fromEntries(Object.entries(object).map(([k, v]) => [k, value(v)]));
}

// The emulator lets `Bearer owner` write past the security rules, like the Firebase console.
function writeDoc(path, data) {
  const body = { fields: fields(data) };
  return call(`${firestore}/${path}`, {
    method: 'PATCH',
    headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

const { localId } = await call(`${auth}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo-key`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ ...publisher, returnSecureToken: true }),
});
await writeDoc(`members/${localId}`, {
  name: 'Dev Publisher',
  email: publisher.email,
  role: 'publisher',
  invite: 'seed',
  removed: false,
});
await writeDoc(`invites/${inviteToken}`, { active: true, createdBy: localId });

/** Writes a Draft item as its first version, with its history entry, as the Studio core does. */
async function writeItem(id, content) {
  const saved = { content, deleted: false, version: 1, savedBy: localId, savedAt: new Date() };
  const path = `draft/kb/items/${encodeURIComponent(id)}`;
  await writeDoc(path, saved);
  await writeDoc(`${path}/history/1`, { ...saved, action: 'create' });
}

const sample = JSON.parse(await readFile(new URL('../../Android/src/app/src/main/assets/knowledge_base_sample/snapshot.json', import.meta.url), 'utf8'));
const folders = new Map();
for (const card of sample.cards) {
  let parent = null;
  for (const name of card.folder) {
    const key = `${parent}/${name}`;
    if (!folders.has(key)) {
      const id = `folder:${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
      await writeItem(id, { type: 'folder', name, parent });
      folders.set(key, id);
    }
    parent = folders.get(key);
  }
  const versions = Object.fromEntries(
    Object.entries(card.versions).map(([language, { title, body, keywords, needTexts }]) => [
      language,
      { title, body, keywords, ...(Object.keys(needTexts ?? {}).length > 0 ? { needTexts } : {}) },
    ]),
  );
  const sources = card.sources.map(({ label, url }) => ({ label, url: url ?? '' }));
  const verifiedOn = card.verifiedOn ?? null;
  await writeItem(card.id, { type: 'card', folder: parent, isTip: card.isTip, images: [], versions, sources, verifiedOn });
}
for (const need of sample.needs) {
  await writeItem(`need:${need.id}`, { type: 'need', name: need.name, description: need.description });
}
await writeItem('assistant:instructions', { type: 'assistantInstructions', texts: sample.assistantInstructions });
for (const [key, texts] of Object.entries(sample.appTexts)) {
  await writeItem(`text:${key}`, { type: 'appText', key, texts });
}

// A Test Run as the dev app uploads it (Android: StudioTests.kt), so the results page has something to show.
const card = sample.cards[0];
const question = { language: 'cs', persona: null, expectedCards: [card.id], mustSay: ['Šetřete baterii telefonu'], mustNotSay: ['Volejte 112'] };
const ranAt = new Date();
await writeDoc('testSets/sample-set', { name: 'Power outage', savedBy: localId, savedAt: ranAt });
await writeDoc('testSets/sample-set/cases/case-1', {
  question: card.versions.cs?.title ?? 'Co mám dělat?',
  ...question,
  order: 0,
  savedBy: localId,
  savedAt: ranAt,
});
await writeDoc('personas/sample-senior', {
  name: 'Senior living alone',
  profile: 'I am 80 and live alone. I walk with a stick.',
  savedBy: localId,
  savedAt: ranAt,
});
const state = { knowledgeBaseHash: sample.hash ?? 'sample', releaseNumber: null, appVersion: '1.0.0-dev', phone: 'samsung SM-A556B' };
const configurations = [
  { model: 'Gemma-4-E2B-it', engine: 'skills', accelerator: 'CPU', allowGuesses: false },
  { model: 'Gemma-4-E2B-it', engine: 'card_search', accelerator: 'GPU', allowGuesses: true },
];
await writeDoc('testRuns/sample-run', {
  testSet: 'sample-set',
  testSetName: 'Sample',
  configurations,
  cases: 1,
  ...state,
  savedBy: localId,
  savedAt: ranAt,
});
for (const [index, configuration] of configurations.entries()) {
  await writeDoc(`testRuns/sample-run/answers/${index}-case-1`, {
    testCase: 'case-1',
    order: 0,
    question: card.versions.cs?.title ?? 'Co mám dělat?',
    ...question,
    configuration,
    text: index === 0 ? 'Šetřete baterii telefonu a mějte po ruce baterku.' : 'Zavolejte 112 a čekejte.',
    sourceCards: index === 0 ? [card.id] : [],
    isGuess: index === 1,
    isNoInformation: false,
    expectedCardsFound: index === 0,
    firstWordMs: index === 0 ? 2400 : 900,
    totalMs: index === 0 ? 9100 : 3800,
    needs: [],
    error: null,
    ...state,
    savedBy: localId,
    savedAt: ranAt,
  });
}

console.log(`
  Studio dev data (emulators, project ${projectId}):
    Publisher sign-in : ${publisher.email} / ${publisher.password}
    Invite link       : http://localhost:5173/join/${inviteToken}
    Sample cards      : ${sample.cards.length}
    Sample Test Run   : 1 question, 2 configurations
`);
