import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { deleteApp, initializeApp, type FirebaseApp } from 'firebase/app';
import { doc, setDoc, updateDoc, type Firestore } from 'firebase/firestore';
import {
  checkInvite,
  connectStudio,
  createInvite,
  deactivateInvite,
  InviteNotActiveError,
  listInvites,
  listMembers,
  removeAuthor,
  RemovedFromStudioError,
  signIn,
  signUp,
  type SignUpForm,
  type Studio,
} from '../src/core';

const projectId = 'demo-72h';
const apps: FirebaseApp[] = [];
let env: RulesTestEnvironment;

/** A fresh browser session on the Studio, talking to the emulators. */
function browser(): Studio {
  const app = initializeApp({ projectId, apiKey: 'demo-key' }, `browser-${apps.length}`);
  apps.push(app);
  return connectStudio(app, { emulators: true });
}

/** A write made in the Firebase console, which bypasses the rules. */
async function console_(write: (db: Firestore) => Promise<unknown>) {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await write(ctx.firestore() as unknown as Firestore);
  });
}

async function seedInvite(active: boolean) {
  const token = `invite-${Math.random().toString(36).slice(2)}`;
  await console_((db) => setDoc(doc(db, 'invites', token), { active, createdBy: 'console' }));
  return token;
}

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId,
    firestore: { rules: readFileSync('firestore.rules', 'utf8') },
  });
});
beforeEach(async () => {
  await env.clearFirestore();
  await fetch(`http://127.0.0.1:9099/emulator/v1/projects/${projectId}/accounts`, { method: 'DELETE' });
});
afterAll(async () => {
  await Promise.all(apps.map((a) => deleteApp(a)));
  await env.cleanup();
});

describe('invite-link sign-up', () => {
  it('whoever opens an active invite link becomes an Author', async () => {
    const token = await seedInvite(true);

    const member = await signUp(browser(), {
      invite: token,
      name: 'Jana',
      surname: 'Nováková',
      email: 'jana@example.com',
      password: 'secret-123',
    });

    expect(member).toMatchObject({ name: 'Jana', surname: 'Nováková', email: 'jana@example.com', role: 'author' });
  });

  it('a deactivated link refuses sign-up and leaves no account behind', async () => {
    const closed = await seedInvite(false);

    await expect(signUp(browser(), jana(closed))).rejects.toThrow(InviteNotActiveError);

    // The same email can still join later through an active link.
    const open = await seedInvite(true);
    await expect(signUp(browser(), jana(open))).resolves.toMatchObject({ role: 'author' });
  });

  it('a link nobody created refuses sign-up', async () => {
    await expect(signUp(browser(), jana('no-such-token'))).rejects.toThrow(InviteNotActiveError);
  });

  it('tells the sign-up page whether a link is active, before any account exists', async () => {
    expect(await checkInvite(browser(), await seedInvite(true))).toBe('active');
    expect(await checkInvite(browser(), await seedInvite(false))).toBe('inactive');
    expect(await checkInvite(browser(), 'no-such-token')).toBe('inactive');
  });
});

/** The first Publisher: signed up through a link, then promoted in the Firebase console. */
async function publisher(): Promise<Studio> {
  const studio = browser();
  const pavla = await signUp(studio, {
    invite: await seedInvite(true),
    name: 'Pavla',
    surname: 'Svobodová',
    email: 'pavla@example.com',
    password: 'secret-123',
  });
  await console_((db) => updateDoc(doc(db, 'members', pavla.uid), { role: 'publisher' }));
  return studio;
}

describe('Publisher', () => {
  it('creates an invite link that lets someone join', async () => {
    const pavla = await publisher();

    const token = await createInvite(pavla);

    expect(await checkInvite(browser(), token)).toBe('active');
    await expect(signUp(browser(), jana(token))).resolves.toMatchObject({ role: 'author' });
  });

  it('deactivates an invite link so it stops working', async () => {
    const pavla = await publisher();
    const token = await createInvite(pavla);

    await deactivateInvite(pavla, token);

    await expect(signUp(browser(), jana(token))).rejects.toThrow(InviteNotActiveError);
    expect(await listInvites(pavla)).toContainEqual(expect.objectContaining({ token, active: false }));
  });

  it('removes an Author, who then cannot sign in to the Studio', async () => {
    const pavla = await publisher();
    const adam = await signUp(browser(), { ...jana(await createInvite(pavla)), name: 'Adam', email: 'adam@example.com' });

    await removeAuthor(pavla, adam.uid);

    await expect(signIn(browser(), 'adam@example.com', 'secret-123')).rejects.toThrow(RemovedFromStudioError);
    expect(await listMembers(pavla)).toContainEqual(expect.objectContaining({ uid: adam.uid, removed: true }));
  });

  it('is the only one who manages invite links and the team', async () => {
    const pavla = await publisher();
    const adam = browser();
    await signUp(adam, { ...jana(await createInvite(pavla)), name: 'Adam', email: 'adam@example.com' });

    await expect(createInvite(adam)).rejects.toThrow();
    await expect(listInvites(adam)).rejects.toThrow();
    await expect(removeAuthor(adam, pavla.auth.currentUser!.uid)).rejects.toThrow();
  });
});

describe('sign-in', () => {
  it('an Author signs in with email and password', async () => {
    await signUp(browser(), jana(await seedInvite(true)));

    const member = await signIn(browser(), 'jana@example.com', 'secret-123');

    expect(member).toMatchObject({ name: 'Jana', email: 'jana@example.com', role: 'author', removed: false });
  });
});

function jana(invite: string): SignUpForm {
  return { invite, name: 'Jana', surname: 'Nováková', email: 'jana@example.com', password: 'secret-123' };
}
