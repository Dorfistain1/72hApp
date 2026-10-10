import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { assertFails, initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { deleteApp, initializeApp, type FirebaseApp } from 'firebase/app';
import { addDoc, collection, deleteDoc, doc, getDocs, serverTimestamp, setDoc, updateDoc, type Firestore } from 'firebase/firestore';
import {
  BlankFeedbackError,
  connectStudio,
  listFeedback,
  sendFeedback,
  setFeedbackStatus,
  signUp,
  watchNewFeedback,
  type Studio,
} from '../src/core';

const projectId = 'demo-72h';
const apps: FirebaseApp[] = [];
let env: RulesTestEnvironment;

function browser(): Studio {
  const app = initializeApp({ projectId, apiKey: 'demo-key' }, `feedback-browser-${apps.length}`);
  apps.push(app);
  return connectStudio(app, { emulators: true });
}

async function member(name: string, role: 'author' | 'publisher'): Promise<Studio> {
  const invite = `invite-${Math.random().toString(36).slice(2)}`;
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore() as unknown as Firestore, 'invites', invite), { active: true, createdBy: 'console' });
  });
  const studio = browser();
  const m = await signUp(studio, { invite, name, email: `${name.toLowerCase()}@example.com`, password: 'secret-123' });
  if (role === 'publisher') {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await updateDoc(doc(ctx.firestore() as unknown as Firestore, 'members', m.uid), { role: 'publisher' });
    });
  }
  return studio;
}

const bug = { kind: 'bug', about: 'app', text: 'The Sync button does nothing.', page: 'Dev app' } as const;

/** The id of the only Feedback item, read past the rules. */
async function onlyFeedbackId(): Promise<string> {
  let id = '';
  await env.withSecurityRulesDisabled(async (ctx) => {
    const snapshot = await getDocs(collection(ctx.firestore() as unknown as Firestore, 'feedback'));
    id = snapshot.docs[0].id;
  });
  return id;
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

describe('Feedback', () => {
  it('an Author sends it; a Publisher reads it with who sent it, from which page', async () => {
    const jana = await member('Jana', 'author');
    const pavla = await member('Pavla', 'publisher');

    await sendFeedback(jana, bug);

    const [item] = await listFeedback(pavla);
    expect(item).toMatchObject({ ...bug, status: 'new', author: 'Jana' });
    expect(item.sentAt).toBeInstanceOf(Date);
  });

  it('lists the newest first', async () => {
    const jana = await member('Jana', 'author');
    const pavla = await member('Pavla', 'publisher');
    await sendFeedback(jana, { ...bug, text: 'first' });
    await sendFeedback(jana, { ...bug, kind: 'suggestion', about: 'studio', text: 'second' });

    expect((await listFeedback(pavla)).map((f) => f.text)).toEqual(['second', 'first']);
  });

  it('an empty text is not sent', async () => {
    const jana = await member('Jana', 'author');
    await expect(sendFeedback(jana, { ...bug, text: '   ' })).rejects.toThrow(BlankFeedbackError);
  });

  it('Authors cannot read Feedback, not even their own', async () => {
    const jana = await member('Jana', 'author');
    await sendFeedback(jana, bug);
    await assertFails(getDocs(collection(jana.db, 'feedback')));
    await expect(listFeedback(jana)).rejects.toThrow();
  });

  it('a Publisher marks it done and new again; the count of new follows', async () => {
    const jana = await member('Jana', 'author');
    const pavla = await member('Pavla', 'publisher');
    await sendFeedback(jana, bug);
    const id = await onlyFeedbackId();

    const counts: number[] = [];
    const stop = watchNewFeedback(pavla, (n) => counts.push(n));
    await expect.poll(() => counts.at(-1)).toBe(1);

    await setFeedbackStatus(pavla, id, 'done');
    expect((await listFeedback(pavla))[0].status).toBe('done');
    await expect.poll(() => counts.at(-1)).toBe(0);

    await setFeedbackStatus(pavla, id, 'new');
    await expect.poll(() => counts.at(-1)).toBe(1);
    stop();
  });

  it('nobody changes what it says or deletes it, not even a Publisher', async () => {
    const jana = await member('Jana', 'author');
    const pavla = await member('Pavla', 'publisher');
    await sendFeedback(jana, bug);
    const id = await onlyFeedbackId();

    await assertFails(updateDoc(doc(pavla.db, 'feedback', id), { text: 'changed' }));
    await assertFails(updateDoc(doc(jana.db, 'feedback', id), { status: 'done' }));
    await assertFails(updateDoc(doc(pavla.db, 'feedback', id), { status: 'lost' }));
    await assertFails(deleteDoc(doc(pavla.db, 'feedback', id)));
    await assertFails(deleteDoc(doc(jana.db, 'feedback', id)));
  });

  it('is sent only as new, in the sender’s own name, now, in the expected shape', async () => {
    const jana = await member('Jana', 'author');
    const uid = jana.auth.currentUser!.uid;
    const sent = { ...bug, status: 'new', sentBy: uid, sentAt: serverTimestamp() };
    const feedback = collection(jana.db, 'feedback');

    await assertFails(addDoc(feedback, { ...sent, status: 'done' }));
    await assertFails(addDoc(feedback, { ...sent, sentBy: 'someone-else' }));
    await assertFails(addDoc(feedback, { ...sent, sentAt: new Date(2020, 0, 1) }));
    await assertFails(addDoc(feedback, { ...sent, kind: 'praise' }));
    await assertFails(addDoc(feedback, { ...sent, about: 'website' }));
    await assertFails(addDoc(feedback, { ...sent, text: '' }));
    await assertFails(addDoc(feedback, { ...sent, text: 'x'.repeat(5001) }));
    await assertFails(addDoc(feedback, { ...sent, extra: true }));
  });

  it('someone who is not a member cannot send it', async () => {
    const stranger = env.authenticatedContext('stranger', { email: 'stranger@example.com' }).firestore() as unknown as Firestore;
    await assertFails(
      addDoc(collection(stranger, 'feedback'), { ...bug, status: 'new', sentBy: 'stranger', sentAt: serverTimestamp() }),
    );
  });
});
