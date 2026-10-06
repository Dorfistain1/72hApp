import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { collection, doc, getDoc, getDocs, setDoc, updateDoc } from 'firebase/firestore';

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
  return env.authenticatedContext(uid, { email: `${uid}@example.com` }).firestore();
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
    await assertSucceeds(setDoc(doc(adam, 'draft/cards/items/water'), { title: 'Water' }));
    await assertSucceeds(getDoc(doc(adam, 'draft/cards/items/water')));
  });

  it('an account without a profile sees nothing of the Draft or the team', async () => {
    const stranger = as('stranger');
    await assertFails(getDoc(doc(stranger, 'draft/cards/items/water')));
    await assertFails(setDoc(doc(stranger, 'draft/cards/items/water'), { title: 'Water' }));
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
    await assertFails(getDoc(doc(adam, 'draft/cards/items/water')));
    await assertFails(setDoc(doc(adam, 'draft/cards/items/water'), { title: 'Water' }));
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
