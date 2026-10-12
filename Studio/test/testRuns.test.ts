import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { deleteApp, initializeApp, type FirebaseApp } from 'firebase/app';
import { deleteDoc, doc, getDoc, serverTimestamp, setDoc, updateDoc, type Firestore } from 'firebase/firestore';
import {
  ScoreOutOfRangeError,
  connectStudio,
  listTestRuns,
  loadTestRun,
  rateAnswer,
  signUp,
  type NewRating,
  type Studio,
} from '../src/core';

// Test Run results as the dev app writes them (Android: StudioTests.kt), over the same rules.

const projectId = 'demo-72h';
const apps: FirebaseApp[] = [];
let env: RulesTestEnvironment;

function browser(): Studio {
  const app = initializeApp({ projectId, apiKey: 'demo-key' }, `runs-browser-${apps.length}`);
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

const configuration = { model: 'Gemma-4-E2B-it', engine: 'skills', accelerator: 'CPU', allowGuesses: false };

const state = { knowledgeBaseHash: 'sha256:abc', releaseNumber: null, appVersion: '1.0.21-dev', phone: 'samsung SM-A556B' };

function run(studio: Studio) {
  return {
    testSet: 'set-1',
    testSetName: 'Blackout',
    configurations: [configuration, { ...configuration, engine: 'card_search', accelerator: 'GPU' }],
    cases: 2,
    ...state,
    savedBy: studio.auth.currentUser!.uid,
    savedAt: serverTimestamp(),
  };
}

function answer(studio: Studio) {
  return {
    testCase: 'case-1',
    order: 0,
    question: 'Nejde proud, co mám dělat?',
    language: 'cs',
    persona: 'senior',
    expectedCards: ['sample-blackout'],
    mustSay: ['Šetřete baterii telefonu'],
    mustNotSay: [],
    configuration,
    text: 'Rozsviťte baterku.',
    sourceCards: ['sample-blackout'],
    isGuess: false,
    isNoInformation: false,
    expectedCardsFound: true,
    firstWordMs: 1200,
    totalMs: 5400,
    needs: ['mobility'],
    error: null,
    ...state,
    savedBy: studio.auth.currentUser!.uid,
    savedAt: serverTimestamp(),
  };
}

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

describe('Test Run results', () => {
  it('a member records a run and uploads its answers; every member reads them', async () => {
    const jana = await author('Jana');
    const petr = await author('Petr');

    await assertSucceeds(setDoc(doc(jana.db, 'testRuns', 'run-1'), run(jana)));
    await assertSucceeds(setDoc(doc(jana.db, 'testRuns', 'run-1', 'answers', '0-case-1'), answer(jana)));
    await assertSucceeds(
      setDoc(doc(jana.db, 'testRuns', 'run-1', 'answers', '0-case-2'), {
        ...answer(jana),
        testCase: 'case-2',
        persona: null,
        text: '',
        sourceCards: [],
        expectedCardsFound: null,
        firstWordMs: null,
        error: 'model crashed',
      }),
    );

    expect((await getDoc(doc(petr.db, 'testRuns', 'run-1'))).data()?.testSetName).toBe('Blackout');
    expect((await getDoc(doc(petr.db, 'testRuns', 'run-1', 'answers', '0-case-1'))).data()?.text).toBe('Rozsviťte baterku.');
  });

  it('nobody changes or deletes a result afterwards, not even its writer', async () => {
    const jana = await author('Jana');
    await setDoc(doc(jana.db, 'testRuns', 'run-1'), run(jana));
    const answerDocument = doc(jana.db, 'testRuns', 'run-1', 'answers', '0-case-1');
    await setDoc(answerDocument, answer(jana));

    await assertFails(updateDoc(doc(jana.db, 'testRuns', 'run-1'), { testSetName: 'Other' }));
    await assertFails(setDoc(doc(jana.db, 'testRuns', 'run-1'), run(jana)));
    await assertFails(deleteDoc(doc(jana.db, 'testRuns', 'run-1')));
    await assertFails(updateDoc(answerDocument, { text: 'Better answer.' }));
    await assertFails(setDoc(answerDocument, answer(jana)));
    await assertFails(deleteDoc(answerDocument));
  });

  it('answers go only into a run their writer started', async () => {
    const jana = await author('Jana');
    const petr = await author('Petr');
    await setDoc(doc(jana.db, 'testRuns', 'run-1'), run(jana));

    await assertFails(setDoc(doc(petr.db, 'testRuns', 'run-1', 'answers', '0-case-1'), answer(petr)));
    await assertFails(setDoc(doc(jana.db, 'testRuns', 'no-such-run', 'answers', '0-case-1'), answer(jana)));
  });

  it('someone who is not a member, or a removed Author, neither reads nor writes results', async () => {
    const jana = await author('Jana');
    await setDoc(doc(jana.db, 'testRuns', 'run-1'), run(jana));

    const stranger = env.authenticatedContext('stranger', { email: 'stranger@example.com' }).firestore() as unknown as Firestore;
    const visitor = env.unauthenticatedContext().firestore() as unknown as Firestore;
    for (const db of [stranger, visitor]) {
      await assertFails(getDoc(doc(db, 'testRuns', 'run-1')));
      await assertFails(setDoc(doc(db, 'testRuns', 'run-2'), { ...run(jana), savedBy: 'stranger' }));
    }

    await env.withSecurityRulesDisabled(async (ctx) => {
      await updateDoc(doc(ctx.firestore() as unknown as Firestore, 'members', jana.auth.currentUser!.uid), { removed: true });
    });
    await assertFails(getDoc(doc(jana.db, 'testRuns', 'run-1')));
    await assertFails(setDoc(doc(jana.db, 'testRuns', 'run-1', 'answers', '0-case-1'), answer(jana)));
  });

  it('only the expected shape is written, in the writer’s own name, now', async () => {
    const jana = await author('Jana');
    await setDoc(doc(jana.db, 'testRuns', 'run-1'), run(jana));
    const runs = (id: string) => doc(jana.db, 'testRuns', id);
    const answers = (id: string) => doc(jana.db, 'testRuns', 'run-1', 'answers', id);

    await assertFails(setDoc(runs('r2'), { ...run(jana), savedBy: 'someone-else' }));
    await assertFails(setDoc(runs('r3'), { ...run(jana), savedAt: new Date(2020, 0, 1) }));
    await assertFails(setDoc(runs('r4'), { ...run(jana), extra: true }));
    await assertFails(setDoc(runs('r5'), { ...run(jana), configurations: [] }));
    await assertFails(setDoc(runs('r6'), { ...run(jana), configurations: [{ ...configuration, engine: 'magic' }] }));
    await assertFails(setDoc(runs('r7'), { ...run(jana), releaseNumber: '3' }));
    await assertFails(setDoc(runs('r9'), { ...run(jana), configurations: Array.from({ length: 51 }, () => configuration) }));

    await assertFails(setDoc(answers('a1'), { ...answer(jana), savedBy: 'someone-else' }));
    await assertFails(setDoc(answers('a2'), { ...answer(jana), extra: true }));
    await assertFails(setDoc(answers('a3'), { ...answer(jana), configuration: { ...configuration, accelerator: 'NPU' } }));
    await assertFails(setDoc(answers('a4'), { ...answer(jana), isGuess: 'no' }));
    await assertFails(setDoc(answers('a5'), { ...answer(jana), totalMs: null }));
    await assertFails(setDoc(answers('a6'), { ...answer(jana), text: 'x'.repeat(50001) }));
    await assertFails(setDoc(answers('a7'), { ...answer(jana), error: 'x'.repeat(2001) }));
    await assertSucceeds(setDoc(answers('a8'), { ...answer(jana), releaseNumber: 3 }));
  });
});

const good: NewRating = { correctness: 5, completeness: 4, clarity: 5, unsupportedClaims: 5, comment: 'Clear.' };

async function recorded(jana: Studio, id = 'run-1') {
  await setDoc(doc(jana.db, 'testRuns', id), run(jana));
  await setDoc(doc(jana.db, 'testRuns', id, 'answers', '0-case-1'), answer(jana));
  await setDoc(doc(jana.db, 'testRuns', id, 'answers', '1-case-1'), {
    ...answer(jana),
    configuration: { ...configuration, engine: 'card_search', accelerator: 'GPU' },
  });
}

describe('Test Run results in the Studio', () => {
  it('lists every run, newest first, with how many answers it has so far', async () => {
    const jana = await author('Jana');
    await recorded(jana, 'run-1');
    await setDoc(doc(jana.db, 'testRuns', 'run-2'), run(jana));

    const runs = await listTestRuns(jana);
    expect(runs.map((r) => [r.id, r.answers])).toEqual([
      ['run-2', 0],
      ['run-1', 2],
    ]);
    expect(runs[1]).toMatchObject({ testSetName: 'Blackout', cases: 2, knowledgeBaseHash: 'sha256:abc', releaseNumber: null });
    expect(runs[1].configurations[1]).toEqual({ ...configuration, engine: 'card_search', accelerator: 'GPU' });
    expect(runs[1].savedAt).toBeInstanceOf(Date);
  });

  it('opens a run with its answers in order and every Rating', async () => {
    const jana = await author('Jana');
    const petr = await author('Petr');
    await recorded(jana);
    await rateAnswer(petr, 'run-1', '0-case-1', good);

    const opened = await loadTestRun(jana, 'run-1');
    expect(opened?.run.testSetName).toBe('Blackout');
    expect(opened?.answers.map((a) => a.id)).toEqual(['0-case-1', '1-case-1']);
    expect(opened?.answers[0]).toMatchObject({ text: 'Rozsviťte baterku.', expectedCardsFound: true, totalMs: 5400, needs: ['mobility'] });
    expect(opened?.ratings).toEqual([
      expect.objectContaining({ answer: '0-case-1', ...good, savedBy: petr.auth.currentUser!.uid }),
    ]);
    expect(await loadTestRun(jana, 'no-such-run')).toBeNull();
  });

  it('several Authors rate one answer, one Rating each, and each changes only their own', async () => {
    const jana = await author('Jana');
    const petr = await author('Petr');
    await recorded(jana);

    await rateAnswer(jana, 'run-1', '0-case-1', good);
    await rateAnswer(petr, 'run-1', '0-case-1', { ...good, clarity: 2, comment: '' });
    await rateAnswer(petr, 'run-1', '0-case-1', { ...good, clarity: 3, comment: '  Too long.  ' });

    const ratings = (await loadTestRun(jana, 'run-1'))!.ratings;
    expect(ratings).toHaveLength(2);
    expect(ratings.find((r) => r.savedBy === petr.auth.currentUser!.uid)).toMatchObject({ clarity: 3, comment: 'Too long.' });

    // Writing Petr's Rating as Jana, or deleting it, is refused.
    const petrsRating = doc(jana.db, 'testRuns', 'run-1', 'ratings', `0-case-1_${petr.auth.currentUser!.uid}`);
    await assertFails(setDoc(petrsRating, { answer: '0-case-1', ...good, savedBy: jana.auth.currentUser!.uid, savedAt: serverTimestamp() }));
    await assertFails(deleteDoc(petrsRating));
  });

  it('a score is a whole number from 1 to 5', async () => {
    const jana = await author('Jana');
    await recorded(jana);

    await expect(rateAnswer(jana, 'run-1', '0-case-1', { ...good, correctness: 0 })).rejects.toBeInstanceOf(ScoreOutOfRangeError);
    await expect(rateAnswer(jana, 'run-1', '0-case-1', { ...good, clarity: 2.5 })).rejects.toBeInstanceOf(ScoreOutOfRangeError);

    const mine = doc(jana.db, 'testRuns', 'run-1', 'ratings', `0-case-1_${jana.auth.currentUser!.uid}`);
    const signed = { savedBy: jana.auth.currentUser!.uid, savedAt: serverTimestamp() };
    await assertFails(setDoc(mine, { answer: '0-case-1', ...good, correctness: 6, ...signed }));
    await assertFails(setDoc(mine, { answer: '0-case-1', ...good, completeness: '4', ...signed }));
    await assertFails(setDoc(mine, { answer: '0-case-1', ...good, extra: 1, ...signed }));
    await assertFails(setDoc(mine, { answer: '0-case-1', ...good, comment: 'x'.repeat(5001), ...signed }));
    await assertFails(setDoc(mine, { answer: '0-case-1', ...good, savedBy: 'someone-else', savedAt: serverTimestamp() }));
    await assertSucceeds(setDoc(mine, { answer: '0-case-1', ...good, ...signed }));
  });

  it('a Rating belongs to an answer that exists, under the id of that answer and its Author', async () => {
    const jana = await author('Jana');
    await recorded(jana);
    const signed = { savedBy: jana.auth.currentUser!.uid, savedAt: serverTimestamp() };
    const uid = jana.auth.currentUser!.uid;

    await assertFails(setDoc(doc(jana.db, 'testRuns', 'run-1', 'ratings', `no-such-answer_${uid}`), { answer: 'no-such-answer', ...good, ...signed }));
    await assertFails(setDoc(doc(jana.db, 'testRuns', 'run-1', 'ratings', `1-case-1_${uid}`), { answer: '0-case-1', ...good, ...signed }));
    await assertFails(setDoc(doc(jana.db, 'testRuns', 'run-1', 'ratings', 'whatever'), { answer: '0-case-1', ...good, ...signed }));
  });

  it('someone who is not a member, or a removed Author, neither reads nor writes Ratings', async () => {
    const jana = await author('Jana');
    await recorded(jana);
    await rateAnswer(jana, 'run-1', '0-case-1', good);

    const stranger = env.authenticatedContext('stranger', { email: 'stranger@example.com' }).firestore() as unknown as Firestore;
    await assertFails(getDoc(doc(stranger, 'testRuns', 'run-1', 'ratings', `0-case-1_${jana.auth.currentUser!.uid}`)));
    await assertFails(
      setDoc(doc(stranger, 'testRuns', 'run-1', 'ratings', '0-case-1_stranger'), { answer: '0-case-1', ...good, savedBy: 'stranger', savedAt: serverTimestamp() }),
    );

    await env.withSecurityRulesDisabled(async (ctx) => {
      await updateDoc(doc(ctx.firestore() as unknown as Firestore, 'members', jana.auth.currentUser!.uid), { removed: true });
    });
    await expect(rateAnswer(jana, 'run-1', '0-case-1', good)).rejects.toThrow();
  });
});
