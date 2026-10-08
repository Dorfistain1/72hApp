import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { deleteApp, initializeApp, type FirebaseApp } from 'firebase/app';
import { doc, setDoc, Timestamp, type Firestore } from 'firebase/firestore';
import {
  addItem,
  connectStudio,
  PRESENCE_TIMEOUT_MS,
  signUp,
  startEditing,
  watchPresence,
  type Presence,
  type Studio,
} from '../src/core';

const projectId = 'demo-72h';
const apps: FirebaseApp[] = [];
let env: RulesTestEnvironment;

function browser(): Studio {
  const app = initializeApp({ projectId, apiKey: 'demo-key' }, `presence-browser-${apps.length}`);
  apps.push(app);
  return connectStudio(app, { emulators: true });
}

async function author(name: string): Promise<Studio> {
  const invite = `invite-${Math.random().toString(36).slice(2)}`;
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore() as unknown as Firestore, 'invites', invite), { active: true, createdBy: 'console' });
  });
  const studio = browser();
  await signUp(studio, { invite, name, surname: 'Nováková', email: `${name.toLowerCase()}@example.com`, password: 'secret-123' });
  return studio;
}

/** Watches who is editing what until `done` holds, then stops watching. */
function presenceUntil(studio: Studio, done: (presence: Presence) => boolean): Promise<Presence> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      stop();
      reject(new Error('presence never matched'));
    }, 10000);
    const stop = watchPresence(studio, (presence) => {
      if (!done(presence)) return;
      clearTimeout(timer);
      stop();
      resolve(presence);
    });
  });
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

describe('who is editing', () => {
  it('other Authors see who has an item open, until they close it', async () => {
    const jana = await author('Jana');
    const petr = await author('Petr');
    const id = await addItem(jana, { type: 'card', folder: null, language: 'en', title: 'Water' });

    const stop = await startEditing(jana, id);

    const seen = await presenceUntil(petr, (p) => p.has(id));
    expect(seen.get(id)).toEqual([{ uid: jana.auth.currentUser!.uid, name: 'Jana Nováková' }]);

    await stop();
    await presenceUntil(petr, (p) => !p.has(id));
  });

  it('someone not heard from for minutes (browser closed) no longer counts as editing', async () => {
    const jana = await author('Jana');
    const petr = await author('Petr');
    const eva = await author('Eva');
    const water = await addItem(jana, { type: 'card', folder: null, language: 'en', title: 'Water' });
    const food = await addItem(jana, { type: 'card', folder: null, language: 'en', title: 'Food' });
    await env.withSecurityRulesDisabled(async (ctx) => {
      const lastHeard = Timestamp.fromMillis(Date.now() - PRESENCE_TIMEOUT_MS - 60_000);
      await setDoc(doc(ctx.firestore() as unknown as Firestore, 'presence', jana.auth.currentUser!.uid), { item: water, at: lastHeard });
    });
    await startEditing(eva, food);

    const seen = await presenceUntil(petr, (p) => p.has(food));
    expect(seen.has(water)).toBe(false);
  });
});
