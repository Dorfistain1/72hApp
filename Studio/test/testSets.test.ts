import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { assertFails, initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { deleteApp, initializeApp, type FirebaseApp } from 'firebase/app';
import { doc, serverTimestamp, setDoc, updateDoc, type Firestore } from 'firebase/firestore';
import {
  BlankNameError,
  BlankQuestionError,
  QuestionFileError,
  addPersona,
  addTestCase,
  addTestSet,
  connectStudio,
  deletePersona,
  deleteTestCase,
  deleteTestSet,
  duplicateTestSet,
  importTestCases,
  listPersonas,
  listTestCases,
  listTestSets,
  pointsFromLines,
  readQuestionFile,
  renameTestSet,
  savePersona,
  saveTestCase,
  signUp,
  testSetName,
  type NewTestCase,
  type Studio,
} from '../src/core';

const projectId = 'demo-72h';
const apps: FirebaseApp[] = [];
let env: RulesTestEnvironment;

function browser(): Studio {
  const app = initializeApp({ projectId, apiKey: 'demo-key' }, `tests-browser-${apps.length}`);
  apps.push(app);
  return connectStudio(app, { emulators: true });
}

async function author(name: string): Promise<Studio> {
  const invite = `invite-${Math.random().toString(36).slice(2)}`;
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore() as unknown as Firestore, 'invites', invite), { active: true, createdBy: 'console' });
  });
  const studio = browser();
  await signUp(studio, { invite, name, email: `${name.toLowerCase()}@example.com`, password: 'secret-123' });
  return studio;
}

const blackout: NewTestCase = {
  question: 'Co mám dělat při výpadku elektřiny?',
  language: 'cs',
  persona: null,
  expectedCards: ['sample-blackout'],
  mustSay: ['Šetřete baterii telefonu'],
  mustNotSay: [],
};

beforeAll(async () => {
  env = await initializeTestEnvironment({ projectId, firestore: { rules: readFileSync('firestore.rules', 'utf8') } });
});
beforeEach(async () => {
  await env.clearFirestore();
  await fetch(`http://127.0.0.1:9099/emulator/v1/projects/${projectId}/accounts`, { method: 'DELETE' });
});
afterAll(async () => {
  await Promise.all(apps.map((a) => deleteApp(a)));
  await env.cleanup();
});

describe('Test Sets', () => {
  it('an Author creates, renames and deletes one; the list says how many Test Cases each has', async () => {
    const jana = await author('Jana');
    const id = await addTestSet(jana, '  Blackout  ');
    await addTestCase(jana, id, blackout);

    expect(await listTestSets(jana)).toEqual([{ id, name: 'Blackout', cases: 1 }]);

    await renameTestSet(jana, id, 'Blackout, seniors');
    expect((await listTestSets(jana))[0].name).toBe('Blackout, seniors');
    expect(await testSetName(jana, id)).toBe('Blackout, seniors');

    await deleteTestSet(jana, id);
    expect(await listTestSets(jana)).toEqual([]);
    expect(await testSetName(jana, id)).toBeNull();
  });

  it('lists them by name', async () => {
    const jana = await author('Jana');
    await addTestSet(jana, 'Water');
    await addTestSet(jana, 'blackout');
    expect((await listTestSets(jana)).map((s) => s.name)).toEqual(['blackout', 'Water']);
  });

  it('a Test Set needs a name', async () => {
    const jana = await author('Jana');
    await expect(addTestSet(jana, '  ')).rejects.toThrow(BlankNameError);
    const id = await addTestSet(jana, 'Blackout');
    await expect(renameTestSet(jana, id, '')).rejects.toThrow(BlankNameError);
  });

  it('a duplicate holds copies of every Test Case, in the same order; changing it leaves the original as it was', async () => {
    const jana = await author('Jana');
    const id = await addTestSet(jana, 'Blackout');
    await addTestCase(jana, id, blackout);
    await addTestCase(jana, id, { ...blackout, question: 'What should I do in a blackout?', language: 'en' });

    const copy = await duplicateTestSet(jana, id, 'Blackout 2');
    const copied = await listTestCases(jana, copy);
    expect(copied.map((c) => c.question)).toEqual([blackout.question, 'What should I do in a blackout?']);

    await deleteTestCase(jana, copy, copied[0].id);
    expect(await listTestCases(jana, id)).toHaveLength(2);
    expect((await listTestSets(jana)).map((s) => [s.name, s.cases])).toEqual([
      ['Blackout', 2],
      ['Blackout 2', 1],
    ]);
  });

  it('a Test Set being deleted takes no new Test Cases, and deleting it again finishes', async () => {
    const jana = await author('Jana');
    const id = await addTestSet(jana, 'Blackout');
    await addTestCase(jana, id, blackout);
    // As a delete interrupted after marking the Test Set.
    await updateDoc(doc(jana.db, 'testSets', id), { deleting: true, savedBy: jana.auth.currentUser!.uid, savedAt: serverTimestamp() });

    await expect(addTestCase(jana, id, blackout)).rejects.toThrow();
    expect(await listTestSets(jana)).toHaveLength(1);

    await deleteTestSet(jana, id);
    expect(await listTestSets(jana)).toEqual([]);
    expect(await listTestCases(jana, id)).toEqual([]);
  });

  it('deleting a Test Set deletes its Test Cases', async () => {
    const jana = await author('Jana');
    const id = await addTestSet(jana, 'Blackout');
    await addTestCase(jana, id, blackout);
    await deleteTestSet(jana, id);
    expect(await listTestCases(jana, id)).toEqual([]);
  });
});

describe('Test Cases', () => {
  it('are kept as written, in the order they were added, and changed in place', async () => {
    const jana = await author('Jana');
    const set = await addTestSet(jana, 'Blackout');
    const persona = await addPersona(jana, { name: 'Senior, 80', profile: 'Je mi 80, bydlím sama.' });
    const first = await addTestCase(jana, set, { ...blackout, persona, mustNotSay: ['Zavolejte 112'] });
    await addTestCase(jana, set, { ...blackout, question: 'Druhá otázka', expectedCards: [], mustSay: [] });

    const [read, second] = await listTestCases(jana, set);
    expect(read).toEqual({ id: first, ...blackout, persona, mustNotSay: ['Zavolejte 112'] });
    expect(second.question).toBe('Druhá otázka');

    await saveTestCase(jana, set, first, { ...blackout, question: 'Nejde proud. Co teď?' });
    expect((await listTestCases(jana, set)).map((c) => c.question)).toEqual(['Nejde proud. Co teď?', 'Druhá otázka']);
  });

  it('keep only filled-in points and expected cards, trimmed', async () => {
    const jana = await author('Jana');
    const set = await addTestSet(jana, 'Blackout');
    await addTestCase(jana, set, {
      ...blackout,
      question: '  Co dělat?  ',
      expectedCards: ['sample-blackout', ' ', 'sample-blackout'],
      mustSay: pointsFromLines('  Šetřete baterii \n\n Mějte svítilnu\n'),
    });
    expect((await listTestCases(jana, set))[0]).toMatchObject({
      question: 'Co dělat?',
      expectedCards: ['sample-blackout'],
      mustSay: ['Šetřete baterii', 'Mějte svítilnu'],
    });
  });

  it('a Test Case needs a question', async () => {
    const jana = await author('Jana');
    const set = await addTestSet(jana, 'Blackout');
    await expect(addTestCase(jana, set, { ...blackout, question: ' ' })).rejects.toThrow(BlankQuestionError);
  });
});

describe('Personas', () => {
  it('an Author adds, changes and deletes one; listed by name', async () => {
    const jana = await author('Jana');
    const id = await addPersona(jana, { name: 'Senior, 80', profile: 'Je mi 80.' });
    await addPersona(jana, { name: 'Matka s miminkem', profile: 'Mám tříměsíční dítě.' });

    expect((await listPersonas(jana)).map((p) => p.name)).toEqual(['Matka s miminkem', 'Senior, 80']);

    await savePersona(jana, id, { name: 'Senior, 85', profile: 'Je mi 85, chodím o holi.' });
    expect((await listPersonas(jana)).find((p) => p.id === id)).toEqual({ id, name: 'Senior, 85', profile: 'Je mi 85, chodím o holi.' });

    await deletePersona(jana, id);
    expect((await listPersonas(jana)).map((p) => p.name)).toEqual(['Matka s miminkem']);
  });

  it('deleting one leaves the Test Cases asked as it with no Persona', async () => {
    const jana = await author('Jana');
    const persona = await addPersona(jana, { name: 'Senior, 80', profile: 'Je mi 80.' });
    const other = await addPersona(jana, { name: 'Matka', profile: '' });
    const first = await addTestSet(jana, 'Blackout');
    const second = await addTestSet(jana, 'Water');
    await addTestCase(jana, first, { ...blackout, persona });
    await addTestCase(jana, first, { ...blackout, persona: other });
    await addTestCase(jana, second, { ...blackout, persona });

    await deletePersona(jana, persona);

    expect((await listTestCases(jana, first)).map((c) => c.persona)).toEqual([null, other]);
    expect((await listTestCases(jana, second)).map((c) => c.persona)).toEqual([null]);
  });

  it('a Persona needs a name', async () => {
    const jana = await author('Jana');
    await expect(addPersona(jana, { name: '', profile: 'Je mi 80.' })).rejects.toThrow(BlankNameError);
  });
});

describe('importing a question file', () => {
  const file = JSON.stringify({
    about: 'Questions for measuring card search.',
    questions: [
      { question: 'Co mám dělat při výpadku elektřiny?', expectedCard: 'sample-blackout', kinds: ['czech'] },
      { question: 'What should I do during a blackout?', expectedCard: 'sample-blackout', kinds: ['english'] },
      { question: 'Jaky je hlavni mesto Francie?', expectedCard: null, kinds: ['off-topic', 'no-diacritics'] },
    ],
  });

  it('reads each question with its expected card, in English when it is of the kind "english"', () => {
    expect(readQuestionFile(file, 'cs')).toEqual([
      { ...blackout, mustSay: [] },
      { ...blackout, question: 'What should I do during a blackout?', language: 'en', mustSay: [] },
      { question: 'Jaky je hlavni mesto Francie?', language: 'cs', persona: null, expectedCards: [], mustSay: [], mustNotSay: [] },
    ]);
  });

  it('the rest are in the language chosen', () => {
    expect(readQuestionFile(file, 'sk').map((c) => c.language)).toEqual(['cs', 'en', 'sk']);
  });

  it('refuses a file of another shape, or with no questions', () => {
    expect(() => readQuestionFile('not json', 'cs')).toThrow(QuestionFileError);
    expect(() => readQuestionFile('{"cards": []}', 'cs')).toThrow(QuestionFileError);
    expect(() => readQuestionFile('{"questions": [{"question": " "}]}', 'cs')).toThrow(QuestionFileError);
  });

  it('adds the questions after the Test Cases already in the Test Set', async () => {
    const jana = await author('Jana');
    const set = await addTestSet(jana, 'Card search');
    await addTestCase(jana, set, { ...blackout, question: 'Already here' });

    await importTestCases(jana, set, readQuestionFile(file, 'cs'));

    expect((await listTestCases(jana, set)).map((c) => c.question)).toEqual([
      'Already here',
      'Co mám dělat při výpadku elektřiny?',
      'What should I do during a blackout?',
      'Jaky je hlavni mesto Francie?',
    ]);
  });

  it('imports a Test Set larger than one write batch', async () => {
    const jana = await author('Jana');
    const set = await addTestSet(jana, 'Many');
    const many = Array.from({ length: 520 }, (_, i) => ({ ...blackout, question: `Q${i}` }));
    await importTestCases(jana, set, many);
    const read = await listTestCases(jana, set);
    expect(read).toHaveLength(520);
    expect(read.at(-1)?.question).toBe('Q519');

    const copy = await duplicateTestSet(jana, set, 'Many 2');
    expect(await listTestCases(jana, copy)).toHaveLength(520);
    await deleteTestSet(jana, set);
    expect(await listTestCases(jana, set)).toEqual([]);
  }, 30_000);
});

describe('who may read and write tests', () => {
  it('someone who is not a member neither reads nor writes them', async () => {
    const jana = await author('Jana');
    const set = await addTestSet(jana, 'Blackout');
    const caseId = await addTestCase(jana, set, blackout);
    const persona = await addPersona(jana, { name: 'Senior', profile: '' });

    const stranger = env.authenticatedContext('stranger', { email: 'stranger@example.com' }).firestore() as unknown as Firestore;
    const visitor = env.unauthenticatedContext().firestore() as unknown as Firestore;
    for (const db of [stranger, visitor]) {
      const as = { ...jana, db };
      await expect(listTestSets(as)).rejects.toThrow();
      await expect(listTestCases(as, set)).rejects.toThrow();
      await expect(listPersonas(as)).rejects.toThrow();
      await assertFails(updateDoc(doc(db, 'testSets', set), { name: 'x' }));
      await assertFails(updateDoc(doc(db, 'testSets', set, 'cases', caseId), { question: 'x' }));
      await assertFails(updateDoc(doc(db, 'personas', persona), { name: 'x' }));
    }
  });

  it('a removed Author neither reads nor writes them', async () => {
    const jana = await author('Jana');
    const set = await addTestSet(jana, 'Blackout');
    await env.withSecurityRulesDisabled(async (ctx) => {
      await updateDoc(doc(ctx.firestore() as unknown as Firestore, 'members', jana.auth.currentUser!.uid), { removed: true });
    });
    await expect(listTestSets(jana)).rejects.toThrow();
    await expect(addTestCase(jana, set, blackout)).rejects.toThrow();
  });

  it('only the expected shape is written, in the writer’s own name, now', async () => {
    const jana = await author('Jana');
    const uid = jana.auth.currentUser!.uid;
    const set = await addTestSet(jana, 'Blackout');
    const caseId = await addTestCase(jana, set, blackout);
    const persona = await addPersona(jana, { name: 'Senior', profile: '' });
    const setDocument = doc(jana.db, 'testSets', set);
    const caseDocument = doc(jana.db, 'testSets', set, 'cases', caseId);

    await assertFails(updateDoc(setDocument, { name: '' }));
    await assertFails(updateDoc(setDocument, { extra: true }));
    await assertFails(updateDoc(setDocument, { savedBy: 'someone-else' }));
    await assertFails(updateDoc(caseDocument, { question: '' }));
    await assertFails(updateDoc(caseDocument, { mustSay: 'not a list' }));
    await assertFails(updateDoc(caseDocument, { mustSay: Array.from({ length: 51 }, (_, i) => `${i}`), savedBy: uid, savedAt: serverTimestamp() }));
    await assertFails(updateDoc(caseDocument, { savedAt: new Date(2020, 0, 1), savedBy: uid }));
    await assertFails(updateDoc(caseDocument, { extra: true }));
    await assertFails(updateDoc(doc(jana.db, 'personas', persona), { name: '' }));
    await assertFails(updateDoc(doc(jana.db, 'personas', persona), { extra: true }));
    await assertFails(
      setDoc(doc(jana.db, 'testSets', 'no-such-set', 'cases', 'c1'), { ...blackout, order: 1, savedBy: uid, savedAt: serverTimestamp() }),
    );
  });
});
