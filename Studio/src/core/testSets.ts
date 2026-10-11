import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getCountFromServer,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type DocumentReference,
} from 'firebase/firestore';
import type { Language } from './knowledgeBase';
import type { Studio } from './studio';

// Test Sets, their Test Cases and Personas (ADR-0006): written in the Studio, run in the dev app. They live in their
// own collections, readable only by members, and never in the Draft, so no snapshot ever holds them.

/** A named group of Test Cases, as the Tests page lists it. */
export interface TestSet {
  id: string;
  name: string;
  /** How many Test Cases it holds. */
  cases: number;
}

/** One question to the Assistant, and what a good answer does. */
export interface NewTestCase {
  question: string;
  language: Language;
  /** The id of the Persona the question is asked as, or null to ask it with no Citizen Profile. */
  persona: string | null;
  /** The ids of the Knowledge Cards the answer should be based on; none when it should not matter. */
  expectedCards: string[];
  /** Points a good answer says, one sentence each. */
  mustSay: string[];
  /** Points a good answer never says. */
  mustNotSay: string[];
}

export interface TestCase extends NewTestCase {
  id: string;
}

/** A made-up Citizen Profile a Test Case is asked as. */
export interface NewPersona {
  name: string;
  /** The text a Citizen would write in About Me. */
  profile: string;
}

export interface Persona extends NewPersona {
  id: string;
}

export class BlankNameError extends Error {
  constructor() {
    super('Give it a name first.');
  }
}

export class BlankQuestionError extends Error {
  constructor() {
    super('Write the question first.');
  }
}

/** The longest name and question the rules accept. */
export const TEST_NAME_MAX_LENGTH = 200;
export const TEST_QUESTION_MAX_LENGTH = 2000;
export const PERSONA_PROFILE_MAX_LENGTH = 5000;
/** The most expected cards, and points of each kind, a Test Case holds. */
export const TEST_POINTS_MAX = 50;

/** Firestore takes at most 500 writes in one batch. */
const BATCH = 400;

function testSets(studio: Studio) {
  return collection(studio.db, 'testSets');
}

function cases(studio: Studio, setId: string) {
  return collection(studio.db, 'testSets', setId, 'cases');
}

function personas(studio: Studio) {
  return collection(studio.db, 'personas');
}

/** Who saved it and when, as the rules require on every write. */
function signed(studio: Studio) {
  return { savedBy: studio.auth.currentUser?.uid ?? '', savedAt: serverTimestamp() };
}

function name(text: string): string {
  const trimmed = text.trim();
  if (!trimmed) throw new BlankNameError();
  return trimmed.slice(0, TEST_NAME_MAX_LENGTH);
}

const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });

/** Every Test Set by name, with how many Test Cases each holds. */
export async function listTestSets(studio: Studio): Promise<TestSet[]> {
  const snapshot = await getDocs(testSets(studio));
  const sets = await Promise.all(
    snapshot.docs.map(async (d) => ({
      id: d.id,
      name: d.data().name as string,
      cases: (await getCountFromServer(cases(studio, d.id))).data().count,
    })),
  );
  return sets.sort(byName);
}

/** The name of a Test Set, or null when it has been deleted. */
export async function testSetName(studio: Studio, id: string): Promise<string | null> {
  const snapshot = await getDoc(doc(testSets(studio), id));
  return snapshot.exists() ? (snapshot.data().name as string) : null;
}

/** Adds an empty Test Set and returns its id. */
export async function addTestSet(studio: Studio, setName: string): Promise<string> {
  const added = await addDoc(testSets(studio), { name: name(setName), ...signed(studio) });
  return added.id;
}

export async function renameTestSet(studio: Studio, id: string, setName: string): Promise<void> {
  await updateDoc(doc(testSets(studio), id), { name: name(setName), ...signed(studio) });
}

/** A new Test Set holding a copy of every Test Case of `id`, in the same order; returns its id. */
export async function duplicateTestSet(studio: Studio, id: string, setName: string): Promise<string> {
  const copied = await listTestCases(studio, id);
  const copy = doc(testSets(studio));
  await setDoc(copy, { name: name(setName), ...signed(studio) });
  try {
    await writeCases(studio, copy.id, copied, 0);
  } catch (e) {
    // No half copy is left behind.
    await deleteTestSet(studio, copy.id).catch(() => {});
    throw e;
  }
  return copy.id;
}

/**
 * Deletes a Test Set with its Test Cases. It is first marked as being deleted, so nobody adds a Test Case meanwhile;
 * the set itself goes last, so an interrupted delete is still listed and can be done again.
 */
export async function deleteTestSet(studio: Studio, id: string): Promise<void> {
  await updateDoc(doc(testSets(studio), id), { deleting: true, ...signed(studio) });
  const snapshot = await getDocs(cases(studio, id));
  for (let i = 0; i < snapshot.docs.length; i += BATCH) {
    const batch = writeBatch(studio.db);
    snapshot.docs.slice(i, i + BATCH).forEach((d) => batch.delete(d.ref));
    await batch.commit();
  }
  await deleteDoc(doc(testSets(studio), id));
}

/** The Test Cases of a Test Set, in the order they were added. */
export async function listTestCases(studio: Studio, setId: string): Promise<TestCase[]> {
  const snapshot = await getDocs(query(cases(studio, setId), orderBy('order')));
  return snapshot.docs.map((d) => {
    const data = d.data();
    return {
      id: d.id,
      question: data.question,
      language: data.language,
      persona: data.persona,
      expectedCards: data.expectedCards,
      mustSay: data.mustSay,
      mustNotSay: data.mustNotSay,
    };
  });
}

/** A Test Case as it is stored: trimmed, blank points and repeated cards left out. */
function stored(testCase: NewTestCase): NewTestCase {
  const question = testCase.question.trim();
  if (!question) throw new BlankQuestionError();
  const filled = (list: string[]) => [...new Set(list.map((s) => s.trim()).filter(Boolean))].slice(0, TEST_POINTS_MAX);
  return {
    question: question.slice(0, TEST_QUESTION_MAX_LENGTH),
    language: testCase.language,
    persona: testCase.persona || null,
    expectedCards: filled(testCase.expectedCards),
    mustSay: filled(testCase.mustSay),
    mustNotSay: filled(testCase.mustNotSay),
  };
}

/** The `order` after the last Test Case of a Test Set. */
async function nextOrder(studio: Studio, setId: string): Promise<number> {
  const last = await getDocs(query(cases(studio, setId), orderBy('order', 'desc'), limit(1)));
  return last.empty ? 0 : (last.docs[0].data().order as number) + 1;
}

/** Writes Test Cases after one another from `order`, in batches. */
async function writeCases(studio: Studio, setId: string, list: NewTestCase[], order: number): Promise<DocumentReference[]> {
  const written = list.map(stored).map((c) => ({ ref: doc(cases(studio, setId)), c }));
  for (let i = 0; i < written.length; i += BATCH) {
    const batch = writeBatch(studio.db);
    written.slice(i, i + BATCH).forEach(({ ref, c }, j) => batch.set(ref, { ...c, order: order + i + j, ...signed(studio) }));
    await batch.commit();
  }
  return written.map((w) => w.ref);
}

/** Adds a Test Case at the end of a Test Set and returns its id. */
export async function addTestCase(studio: Studio, setId: string, testCase: NewTestCase): Promise<string> {
  const [ref] = await writeCases(studio, setId, [testCase], await nextOrder(studio, setId));
  return ref.id;
}

/** Adds Test Cases, e.g. read from a question file, at the end of a Test Set. */
export async function importTestCases(studio: Studio, setId: string, list: NewTestCase[]): Promise<void> {
  await writeCases(studio, setId, list, await nextOrder(studio, setId));
}

/** Saves a changed Test Case in its place. */
export async function saveTestCase(studio: Studio, setId: string, id: string, testCase: NewTestCase): Promise<void> {
  await updateDoc(doc(cases(studio, setId), id), { ...stored(testCase), ...signed(studio) });
}

export async function deleteTestCase(studio: Studio, setId: string, id: string): Promise<void> {
  await deleteDoc(doc(cases(studio, setId), id));
}

/** Points typed one per line, as a list; empty lines left out. */
export function pointsFromLines(text: string): string[] {
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
}

/** Every Persona by name. */
export async function listPersonas(studio: Studio): Promise<Persona[]> {
  const snapshot = await getDocs(personas(studio));
  return snapshot.docs.map((d) => ({ id: d.id, name: d.data().name, profile: d.data().profile })).sort(byName);
}

function storedPersona(persona: NewPersona): NewPersona {
  return { name: name(persona.name), profile: persona.profile.trim().slice(0, PERSONA_PROFILE_MAX_LENGTH) };
}

export async function addPersona(studio: Studio, persona: NewPersona): Promise<string> {
  const added = await addDoc(personas(studio), { ...storedPersona(persona), ...signed(studio) });
  return added.id;
}

export async function savePersona(studio: Studio, id: string, persona: NewPersona): Promise<void> {
  await updateDoc(doc(personas(studio), id), { ...storedPersona(persona), ...signed(studio) });
}

/** Deletes a Persona; the Test Cases asked as it are then asked with no Persona. The Persona goes last, so an interrupted delete can be done again. */
export async function deletePersona(studio: Studio, id: string): Promise<void> {
  const sets = await getDocs(testSets(studio));
  const using = (await Promise.all(sets.docs.map((s) => getDocs(query(cases(studio, s.id), where('persona', '==', id)))))).flatMap(
    (snapshot) => snapshot.docs,
  );
  for (let i = 0; i < using.length; i += BATCH) {
    const batch = writeBatch(studio.db);
    using.slice(i, i + BATCH).forEach((d) => batch.update(d.ref, { persona: null, ...signed(studio) }));
    await batch.commit();
  }
  await deleteDoc(doc(personas(studio), id));
}

/** The file is not a question file. */
export class QuestionFileError extends Error {}

/** Kinds in a question file that name the language of the question. */
const LANGUAGE_KINDS: Record<string, Language> = { czech: 'cs', english: 'en' };

/**
 * The Test Cases of a question file in the shape of the app's `card-search-questions.json`:
 * `{ "questions": [{ "question", "expectedCard" (an id or null), "kinds" }] }`. A question is in English when one of
 * its kinds is "english", in Czech when one is "czech", else in `language`.
 */
export function readQuestionFile(file: string, language: Language): NewTestCase[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(file);
  } catch {
    throw new QuestionFileError('This is not a question file: it is not JSON.');
  }
  const questions = (parsed as { questions?: unknown })?.questions;
  if (!Array.isArray(questions)) throw new QuestionFileError('This is not a question file: it has no "questions" list.');
  const read = questions.flatMap((q): NewTestCase[] => {
    const question = typeof q?.question === 'string' ? q.question.trim() : '';
    if (!question) return [];
    const kinds: unknown[] = Array.isArray(q.kinds) ? q.kinds : [];
    const named = kinds.map((k) => (typeof k === 'string' ? LANGUAGE_KINDS[k] : undefined)).find(Boolean);
    return [
      {
        question,
        language: named ?? language,
        persona: null,
        expectedCards: typeof q.expectedCard === 'string' ? [q.expectedCard] : [],
        mustSay: [],
        mustNotSay: [],
      },
    ];
  });
  if (read.length === 0) throw new QuestionFileError('The file holds no questions.');
  return read;
}
