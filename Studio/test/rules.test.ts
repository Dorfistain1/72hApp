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
  return { name: 'Jana', email: 'jana@example.com', role: 'author', invite, removed: false };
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

/** Saves the App Text `key` under the item id `id` as `uid`, at `version`. */
function saveText(uid: string, id: string, key: string, version = 1) {
  const db = as(uid);
  const saved = { content: { type: 'appText', key, texts: { cs: 'x' } }, deleted: false, version, savedBy: uid, savedAt: serverTimestamp() };
  const batch = writeBatch(db);
  batch.set(doc(db, `draft/kb/items/${id}`), saved);
  batch.set(doc(db, `draft/kb/items/${id}/history/${version}`), { ...saved, action: version === 1 ? 'create' : 'save' });
  return batch.commit();
}

describe('the Studio texts only Publishers see', () => {
  beforeEach(seedTeam);

  it('only a Publisher words them, so nobody else rewords what a Publisher confirms', async () => {
    const key = 'studio.publisher.releases.confirmCut';
    await assertFails(saveText('adam', `text:${key}`, key));
    await assertSucceeds(saveText('pavla', `text:${key}`, key));
    await assertFails(saveText('adam', `text:${key}`, key, 2));
  });

  it('nor under another item id', async () => {
    await assertFails(saveText('adam', 'text:anything', 'studio.publisher.releases.confirmCut'));
  });

  it('an Author words the other Studio texts and the app’s', async () => {
    await assertSucceeds(saveText('adam', 'text:studio.common.save', 'studio.common.save'));
    await assertSucceeds(saveText('adam', 'text:chat.send', 'chat.send'));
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
    await assertFails(setDoc(doc(as('adam'), 'snapshots/release'), exported('adam')));
    await assertFails(setDoc(doc(as('pavla'), 'snapshots/release'), exported('pavla')));
  });
});

describe('Releases', () => {
  beforeEach(seedTeam);

  /** Everything cutting Release `number` writes, in one batch; `change` alters one part. */
  function cut(db: Firestore, uid: string, number: number, change: { release?: object; latest?: object; skip?: string } = {}) {
    const batch = writeBatch(db);
    const parts = {
      [`releases/${number}/parts/snapshot`]: { json: `{"n":${number}}` },
      [`releases/${number}/parts/draft`]: { json: '{}' },
      [`releases/${number}`]: { number, hash: `sha256:${number}`, changes: ['First Release'], cutBy: uid, cutAt: serverTimestamp(), ...change.release },
      'snapshots/release': {
        snapshot: `{"n":${number}}`,
        hash: `sha256:${number}`,
        releaseNumber: number,
        exportedBy: uid,
        exportedAt: serverTimestamp(),
        ...change.latest,
      },
    };
    for (const [path, data] of Object.entries(parts)) if (path !== change.skip) batch.set(doc(db, path), data);
    return batch.commit();
  }

  it('a Publisher cuts Releases 1, 2…, which anyone reads as the latest without signing in', async () => {
    const pavla = as('pavla');
    await assertSucceeds(cut(pavla, 'pavla', 1));
    await assertSucceeds(cut(pavla, 'pavla', 2));
    await assertSucceeds(getDoc(doc(env.unauthenticatedContext().firestore() as unknown as Firestore, 'snapshots/release')));
    await assertSucceeds(getDoc(doc(as('adam'), 'releases/1/parts/draft')));
  });

  it('an Author cannot cut a Release', async () => {
    await assertFails(cut(as('adam'), 'adam', 1));
  });

  it('Releases are numbered one after another, starting at 1', async () => {
    const pavla = as('pavla');
    await assertFails(cut(pavla, 'pavla', 0));
    await assertFails(cut(pavla, 'pavla', 2));
    await assertSucceeds(cut(pavla, 'pavla', 1));
    await assertFails(cut(pavla, 'pavla', 3));
  });

  it('a cut Release can be neither changed, cut again, nor deleted', async () => {
    const pavla = as('pavla');
    await assertSucceeds(cut(pavla, 'pavla', 1));
    await assertFails(cut(pavla, 'pavla', 1));
    await assertFails(updateDoc(doc(pavla, 'releases/1'), { changes: [] }));
    await assertFails(setDoc(doc(pavla, 'releases/1/parts/snapshot'), { json: '{}' }));
    await assertFails(deleteDoc(doc(pavla, 'releases/1')));
    await assertFails(deleteDoc(doc(pavla, 'releases/1/parts/draft')));
    await assertFails(deleteDoc(doc(pavla, 'snapshots/release')));
  });

  it('the latest Release moves only with a new Release, and holds exactly it', async () => {
    const pavla = as('pavla');
    await assertSucceeds(cut(pavla, 'pavla', 1));
    await assertFails(setDoc(doc(pavla, 'snapshots/release'), { snapshot: '{"n":1}', hash: 'sha256:1', releaseNumber: 1, exportedBy: 'pavla', exportedAt: serverTimestamp() }));
    await assertFails(cut(pavla, 'pavla', 2, { latest: { snapshot: '{"other":true}' } }));
    await assertFails(cut(pavla, 'pavla', 2, { latest: { hash: 'sha256:other' } }));
    await assertFails(cut(pavla, 'pavla', 2, { skip: 'snapshots/release' }));
    await assertFails(cut(pavla, 'pavla', 2, { skip: 'releases/2/parts/draft' }));
  });

  it('a Release is cut in its Publisher\'s name, now', async () => {
    const pavla = as('pavla');
    await assertFails(cut(pavla, 'pavla', 1, { release: { cutBy: 'adam' } }));
    await assertFails(cut(pavla, 'pavla', 1, { release: { cutAt: new Date(2000, 0, 1) } }));
    await assertFails(cut(pavla, 'pavla', 1, { latest: { exportedBy: 'adam' } }));
  });

  it('only members read Releases and their Draft', async () => {
    await assertSucceeds(cut(as('pavla'), 'pavla', 1));
    const stranger = env.unauthenticatedContext().firestore() as unknown as Firestore;
    await assertFails(getDoc(doc(stranger, 'releases/1')));
    await assertFails(getDoc(doc(stranger, 'releases/1/parts/draft')));
  });
});

const MOBILITY = { type: 'need', name: { cs: 'Omezená pohyblivost' }, description: { cs: 'je mi 80' } };

/** Saves a Need under the item id `id` as `uid`, at `version`. */
function saveNeed(uid: string, version: number, content: object = MOBILITY, options: { deleted?: boolean; id?: string } = {}) {
  const db = as(uid);
  const id = options.id ?? 'need:mobility';
  const saved = { content, deleted: options.deleted ?? false, version, savedBy: uid, savedAt: serverTimestamp() };
  const batch = writeBatch(db);
  batch.set(doc(db, `draft/kb/items/${id}`), saved);
  batch.set(doc(db, `draft/kb/items/${id}/history/${version}`), {
    ...saved,
    action: version === 1 ? 'create' : options.deleted ? 'delete' : 'save',
  });
  return batch.commit();
}

describe('Needs', () => {
  beforeEach(seedTeam);

  it('an Author creates a Need, rewrites its examples and names it in another language', async () => {
    await assertSucceeds(saveNeed('adam', 1));
    await assertSucceeds(saveNeed('adam', 2, { ...MOBILITY, description: { cs: 'je mi 80\nchodím o holi' } }));
    await assertSucceeds(saveNeed('adam', 3, { ...MOBILITY, name: { ...MOBILITY.name, en: 'Limited mobility' } }));
  });

  it('only a Publisher renames a Need or takes a name away', async () => {
    await assertSucceeds(saveNeed('adam', 1));
    const renamed = { ...MOBILITY, name: { cs: 'Špatná chůze' } };
    await assertFails(saveNeed('adam', 2, renamed));
    await assertFails(saveNeed('adam', 2, { ...MOBILITY, name: { en: 'Limited mobility' } }));
    await assertSucceeds(saveNeed('pavla', 2, renamed));
  });

  it('only a Publisher deletes a Need; anyone brings it back as it was', async () => {
    await assertSucceeds(saveNeed('adam', 1));
    await assertFails(saveNeed('adam', 2, MOBILITY, { deleted: true }));
    await assertSucceeds(saveNeed('pavla', 2, MOBILITY, { deleted: true }));
    await assertSucceeds(saveNeed('adam', 3));
  });

  it('a Need is kept only under a Need id, and nothing else is', async () => {
    await assertFails(saveNeed('adam', 1, MOBILITY, { id: 'mobility' }));
    await assertFails(saveNeed('adam', 1, card, { id: 'need:water' }));
  });
});
