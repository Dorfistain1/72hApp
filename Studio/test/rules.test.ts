import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
  type Firestore,
} from 'firebase/firestore';

let env: RulesTestEnvironment;

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-72h',
    firestore: { rules: readFileSync('firestore.rules', 'utf8') },
  });
});
afterAll(() => env.cleanup());
beforeEach(() => env.clearFirestore());

async function seed(path: string, data: object) {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), path), data);
  });
}

/** Firestore as seen by the signed-in account `uid` (email `<uid>@example.com`). */
function as(uid: string) {
  return env.authenticatedContext(uid, { email: `${uid}@example.com` }).firestore() as unknown as Firestore;
}

function profile(invite: string) {
  return { name: 'Jana', surname: 'Nováková', email: 'jana@example.com', role: 'author', invite, removed: false };
}

describe('invite-link sign-up', () => {
  it('an active invite lets a new account create its Author profile', async () => {
    await seed('invites/open', { active: true });
    const jana = as('jana');
    await assertSucceeds(setDoc(doc(jana, 'members/jana'), profile('open')));
  });

  it('a deactivated invite refuses sign-up', async () => {
    await seed('invites/closed', { active: false });
    const jana = as('jana');
    await assertFails(setDoc(doc(jana, 'members/jana'), profile('closed')));
  });

  it('an unknown invite token refuses sign-up', async () => {
    const jana = as('jana');
    await assertFails(setDoc(doc(jana, 'members/jana'), profile('made-up')));
  });

  it('nobody signs up as a Publisher through an invite', async () => {
    await seed('invites/open', { active: true });
    const jana = as('jana');
    await assertFails(setDoc(doc(jana, 'members/jana'), { ...profile('open'), role: 'publisher' }));
  });

  it('an account cannot create a profile for someone else', async () => {
    await seed('invites/open', { active: true });
    const jana = as('jana');
    await assertFails(setDoc(doc(jana, 'members/petr'), profile('open')));
  });
});

async function seedTeam() {
  await seed('members/pavla', { ...profile('-'), email: 'pavla@example.com', role: 'publisher' });
  await seed('members/adam', { ...profile('-'), email: 'adam@example.com' });
}

describe('invite links', () => {
  beforeEach(seedTeam);

  it('a Publisher creates and deactivates an invite link', async () => {
    const pavla = as('pavla');
    await assertSucceeds(setDoc(doc(pavla, 'invites/t1'), { active: true, createdBy: 'pavla' }));
    await assertSucceeds(updateDoc(doc(pavla, 'invites/t1'), { active: false }));
  });

  it('an Author can neither create nor deactivate invite links', async () => {
    await seed('invites/t1', { active: true, createdBy: 'pavla' });
    const adam = as('adam');
    await assertFails(setDoc(doc(adam, 'invites/t2'), { active: true, createdBy: 'adam' }));
    await assertFails(updateDoc(doc(adam, 'invites/t1'), { active: false }));
  });

  it('only a Publisher lists the invite links', async () => {
    await seed('invites/t1', { active: true, createdBy: 'pavla' });
    await assertSucceeds(getDocs(collection(as('pavla'), 'invites')));
    await assertFails(getDocs(collection(as('adam'), 'invites')));
  });

  it('whoever opens a link can check whether it is active, before having an account', async () => {
    await seed('invites/t1', { active: true, createdBy: 'pavla' });
    const visitor = env.unauthenticatedContext().firestore();
    await assertSucceeds(getDoc(doc(visitor, 'invites/t1')));
  });
});

describe('Author and Publisher', () => {
  beforeEach(seedTeam);

  it('an Author reads and edits the Draft', async () => {
    const adam = as('adam');
    await assertSucceeds(saveVersion(adam, 'adam', 1));
    await assertSucceeds(getDoc(doc(adam, WATER)));
    await assertSucceeds(getDocs(collection(adam, `${WATER}/history`)));
  });

  it('an account without a profile sees nothing of the Draft or the team', async () => {
    const stranger = as('stranger');
    await assertFails(getDoc(doc(stranger, WATER)));
    await assertFails(saveVersion(stranger, 'stranger', 1));
    await assertFails(getDocs(collection(stranger, 'members')));
  });

  it('a Publisher removes an Author', async () => {
    await assertSucceeds(updateDoc(doc(as('pavla'), 'members/adam'), { removed: true }));
  });

  it('an Author cannot remove anyone', async () => {
    await seed('members/eva', { ...profile('-'), email: 'eva@example.com' });
    await assertFails(updateDoc(doc(as('adam'), 'members/eva'), { removed: true }));
  });

  it('an Author cannot make themselves a Publisher', async () => {
    await assertFails(updateDoc(doc(as('adam'), 'members/adam'), { role: 'publisher' }));
  });

  it('a Publisher cannot change anything else in a profile', async () => {
    await assertFails(updateDoc(doc(as('pavla'), 'members/adam'), { role: 'publisher' }));
  });

  it('the team is visible to its members', async () => {
    await assertSucceeds(getDocs(collection(as('adam'), 'members')));
  });
});

describe('a removed Author', () => {
  beforeEach(async () => {
    await seedTeam();
    await seed('members/adam', { ...profile('-'), email: 'adam@example.com', removed: true });
  });

  it('can no longer read or edit the Draft', async () => {
    const adam = as('adam');
    await assertFails(getDoc(doc(adam, WATER)));
    await assertFails(saveVersion(adam, 'adam', 1));
  });

  it('cannot undo the removal', async () => {
    await assertFails(updateDoc(doc(as('adam'), 'members/adam'), { removed: false }));
  });

  it('cannot sign up again through a still-active invite', async () => {
    await seed('invites/open', { active: true });
    await assertFails(setDoc(doc(as('adam'), 'members/adam'), { ...profile('open'), email: 'adam@example.com' }));
  });

  it('can still read their own profile, so the Studio can tell them they were removed', async () => {
    await assertSucceeds(getDoc(doc(as('adam'), 'members/adam')));
  });

  it('a removed Publisher loses Publisher actions', async () => {
    await seed('members/pavla', { ...profile('-'), email: 'pavla@example.com', role: 'publisher', removed: true });
    await assertFails(setDoc(doc(as('pavla'), 'invites/t9'), { active: true, createdBy: 'pavla' }));
  });
});

const WATER = 'draft/kb/items/water';
const card = { type: 'card', folder: null, isTip: false, images: [], versions: { en: { title: 'Water', body: '', keywords: [] } } };

/** A save as the Studio core makes it: the item and its history entry, written together. */
function saveVersion(db: Firestore, uid: string, version: number, overrides: { item?: object; entry?: object } = {}) {
  const saved = { content: card, deleted: false, version, savedBy: uid, savedAt: serverTimestamp() };
  const batch = writeBatch(db);
  batch.set(doc(db, WATER), { ...saved, ...overrides.item });
  batch.set(doc(db, `${WATER}/history/${version}`), { ...saved, action: version === 1 ? 'create' : 'save', ...overrides.entry });
  return batch.commit();
}

describe('every save of the Draft is recorded in history', () => {
  beforeEach(seedTeam);

  it('a save with its history entry succeeds, and the next one counts up', async () => {
    const adam = as('adam');
    await assertSucceeds(saveVersion(adam, 'adam', 1));
    await assertSucceeds(saveVersion(as('pavla'), 'pavla', 2));
  });

  it('a save without a history entry is refused', async () => {
    const adam = as('adam');
    await assertFails(setDoc(doc(adam, WATER), { content: card, deleted: false, version: 1, savedBy: 'adam', savedAt: serverTimestamp() }));
  });

  it('a history entry must hold what was saved', async () => {
    const other = { ...card, isTip: true };
    await assertFails(saveVersion(as('adam'), 'adam', 1, { entry: { content: other } }));
    await assertFails(saveVersion(as('adam'), 'adam', 1, { entry: { deleted: true } }));
  });

  it('a save is recorded under its real author and time', async () => {
    await assertFails(saveVersion(as('adam'), 'pavla', 1));
    await assertFails(saveVersion(as('adam'), 'adam', 1, { item: { savedAt: new Date(2000, 0, 1) }, entry: { savedAt: new Date(2000, 0, 1) } }));
  });

  it('versions count up by one, so no history entry is overwritten', async () => {
    await assertSucceeds(saveVersion(as('adam'), 'adam', 1));
    await assertFails(saveVersion(as('adam'), 'adam', 1));
    await assertFails(saveVersion(as('adam'), 'adam', 3));
  });

  it('a history entry has a known action', async () => {
    await assertFails(saveVersion(as('adam'), 'adam', 1, { entry: { action: 'tamper' } }));
  });

  it('history can be neither changed nor erased, and items are never erased', async () => {
    await assertSucceeds(saveVersion(as('adam'), 'adam', 1));
    const pavla = as('pavla');
    await assertFails(updateDoc(doc(pavla, `${WATER}/history/1`), { savedBy: 'pavla' }));
    await assertFails(deleteDoc(doc(pavla, `${WATER}/history/1`)));
    await assertFails(deleteDoc(doc(pavla, WATER)));
  });

  it('nothing else can be written in the Draft', async () => {
    await assertFails(setDoc(doc(as('adam'), 'draft/other'), { anything: true }));
  });
});

describe('who is editing', () => {
  beforeEach(seedTeam);

  it('a member says which item they have open, and the team sees it', async () => {
    await assertSucceeds(setDoc(doc(as('adam'), 'presence/adam'), { item: 'water', at: serverTimestamp() }));
    await assertSucceeds(setDoc(doc(as('adam'), 'presence/adam'), { item: null, at: serverTimestamp() }));
    await assertSucceeds(getDocs(collection(as('pavla'), 'presence')));
  });

  it('nobody speaks for someone else, backdates, or adds anything', async () => {
    const adam = as('adam');
    await assertFails(setDoc(doc(adam, 'presence/pavla'), { item: 'water', at: serverTimestamp() }));
    await assertFails(setDoc(doc(adam, 'presence/adam'), { item: 'water', at: new Date(2000, 0, 1) }));
    await assertFails(setDoc(doc(adam, 'presence/adam'), { item: 'water', at: serverTimestamp(), note: 'hi' }));
  });

  it('outsiders and removed Authors neither see nor announce anything', async () => {
    await seed('members/eva', { ...profile('-'), email: 'eva@example.com', removed: true });
    await assertFails(getDocs(collection(as('stranger'), 'presence')));
    await assertFails(setDoc(doc(as('stranger'), 'presence/stranger'), { item: 'water', at: serverTimestamp() }));
    await assertFails(setDoc(doc(as('eva'), 'presence/eva'), { item: 'water', at: serverTimestamp() }));
  });
});

describe('the Draft for the dev app', () => {
  beforeEach(seedTeam);

  const DRAFT = 'snapshots/draft';
  const exported = (uid: string) => ({ snapshot: '{}', hash: 'sha256:1', exportedBy: uid, exportedAt: serverTimestamp() });

  it('a member exports the Draft, and anyone reads it without signing in', async () => {
    await assertSucceeds(setDoc(doc(as('adam'), DRAFT), exported('adam')));
    await assertSucceeds(setDoc(doc(as('pavla'), DRAFT), exported('pavla')));
    await assertSucceeds(getDoc(doc(env.unauthenticatedContext().firestore() as unknown as Firestore, DRAFT)));
  });

  it('nobody exports in someone else\'s name, backdates, or adds anything', async () => {
    const adam = as('adam');
    await assertFails(setDoc(doc(adam, DRAFT), exported('pavla')));
    await assertFails(setDoc(doc(adam, DRAFT), { ...exported('adam'), exportedAt: new Date(2000, 0, 1) }));
    await assertFails(setDoc(doc(adam, DRAFT), { ...exported('adam'), note: 'hi' }));
    await assertFails(setDoc(doc(adam, DRAFT), { ...exported('adam'), snapshot: 1 }));
  });

  it('outsiders and removed Authors cannot export, and nobody deletes it', async () => {
    await seed('members/eva', { ...profile('-'), email: 'eva@example.com', removed: true });
    await assertFails(setDoc(doc(as('stranger'), DRAFT), exported('stranger')));
    await assertFails(setDoc(doc(as('eva'), DRAFT), exported('eva')));
    await assertSucceeds(setDoc(doc(as('adam'), DRAFT), exported('adam')));
    await assertFails(deleteDoc(doc(as('pavla'), DRAFT)));
  });

  it('other snapshots are not the Draft\'s to write', async () => {
    await assertFails(setDoc(doc(as('adam'), 'snapshots/release-1'), exported('adam')));
  });
});
