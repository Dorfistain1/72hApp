import { createUserWithEmailAndPassword, deleteUser, signInWithEmailAndPassword, signOut } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  serverTimestamp,
  setDoc,
  updateDoc,
  type DocumentData,
} from 'firebase/firestore';
import type { Studio } from './studio';

export type Role = 'author' | 'publisher';

/** A member of the Studio team: an Author, or a Publisher. */
export interface Member {
  uid: string;
  /** Name or nickname, as the team knows them. */
  name: string;
  email: string;
  role: Role;
  removed: boolean;
}

/** How a team member is named in the Studio: their name or nickname. */
export function memberName(member: Pick<Member, 'name'>): string {
  return member.name;
}

export interface SignUpForm {
  invite: string;
  name: string;
  email: string;
  password: string;
}

/** The invite link was deactivated by a Publisher, or never existed. */
export class InviteNotActiveError extends Error {
  constructor() {
    super('This invite link is not active. Ask a Publisher for a new one.');
    this.name = 'InviteNotActiveError';
  }
}

/** Whether an invite link still lets someone sign up. */
export async function checkInvite(studio: Studio, invite: string): Promise<'active' | 'inactive'> {
  const snapshot = await getDoc(doc(studio.db, 'invites', invite));
  return snapshot.exists() && snapshot.data().active === true ? 'active' : 'inactive';
}

/**
 * Creates an account and its Author profile through an invite link.
 * Firebase Auth lets anyone create an account, so the security rules gate
 * the profile instead; when they refuse it, the fresh account is deleted.
 */
export async function signUp(studio: Studio, form: SignUpForm): Promise<Member> {
  if ((await checkInvite(studio, form.invite)) !== 'active') throw new InviteNotActiveError();
  const { user } = await createUserWithEmailAndPassword(studio.auth, form.email, form.password);
  const profile = {
    name: form.name,
    email: form.email,
    role: 'author' as const,
    invite: form.invite,
    removed: false,
  };
  try {
    await setDoc(doc(studio.db, 'members', user.uid), profile);
  } catch (error) {
    await deleteUser(user);
    if ((error as { code?: string }).code === 'permission-denied') throw new InviteNotActiveError();
    throw error;
  }
  return { uid: user.uid, name: profile.name, email: profile.email, role: 'author', removed: false };
}

/** A Publisher removed this account from the team. */
export class RemovedFromStudioError extends Error {
  constructor() {
    super('A Publisher removed this account from the Studio team.');
    this.name = 'RemovedFromStudioError';
  }
}

/** The account exists but never joined the team through an invite link. */
export class NotATeamMemberError extends Error {
  constructor() {
    super('This account has no Studio profile. Join through an invite link.');
    this.name = 'NotATeamMemberError';
  }
}

/** Signs in with email and password; refuses accounts that are not (or no longer) in the team. */
export async function signIn(studio: Studio, email: string, password: string): Promise<Member> {
  await signInWithEmailAndPassword(studio.auth, email, password);
  const member = await currentMember(studio);
  if (!member) throw new NotATeamMemberError();
  return member;
}

/** Only a Publisher manages languages, cuts Releases and rolls the Draft back. */
export class NotAPublisherError extends Error {
  constructor() {
    super('Only a Publisher can do this.');
    this.name = 'NotAPublisherError';
  }
}

/** Throws [NotAPublisherError] unless a Publisher is signed in. */
export async function requirePublisher(studio: Studio): Promise<void> {
  if ((await currentMember(studio))?.role !== 'publisher') throw new NotAPublisherError();
}

/**
 * The team member signed in in this browser, or null when nobody is.
 * Signs out and throws when the account was removed or has no profile.
 */
export async function currentMember(studio: Studio): Promise<Member | null> {
  await studio.auth.authStateReady();
  const user = studio.auth.currentUser;
  if (!user) return null;
  const snapshot = await getDoc(doc(studio.db, 'members', user.uid));
  if (!snapshot.exists()) {
    await signOut(studio.auth);
    throw new NotATeamMemberError();
  }
  const member = toMember(snapshot.id, snapshot.data());
  if (member.removed) {
    await signOut(studio.auth);
    throw new RemovedFromStudioError();
  }
  return member;
}

export function signOutOfStudio(studio: Studio): Promise<void> {
  return signOut(studio.auth);
}

/** An invite link as a Publisher sees it. */
export interface Invite {
  token: string;
  active: boolean;
  createdBy: string;
}

/** Publisher only: creates an active invite link token. */
export async function createInvite(studio: Studio): Promise<string> {
  const token = randomToken();
  await setDoc(doc(studio.db, 'invites', token), {
    active: true,
    createdBy: studio.auth.currentUser?.uid ?? '',
    createdAt: serverTimestamp(),
  });
  return token;
}

/** Publisher only: the link stops letting anyone sign up. */
export async function deactivateInvite(studio: Studio, token: string): Promise<void> {
  await updateDoc(doc(studio.db, 'invites', token), { active: false });
}

/** Publisher only. */
export async function listInvites(studio: Studio): Promise<Invite[]> {
  const snapshot = await getDocs(collection(studio.db, 'invites'));
  return snapshot.docs.map((d) => ({ token: d.id, active: d.data().active === true, createdBy: d.data().createdBy }));
}

/** The whole team, removed members included. */
export async function listMembers(studio: Studio): Promise<Member[]> {
  const snapshot = await getDocs(collection(studio.db, 'members'));
  return snapshot.docs.map((d) => toMember(d.id, d.data()));
}

/** Publisher only: the Author loses all access to the Studio. */
export async function removeAuthor(studio: Studio, uid: string): Promise<void> {
  await updateDoc(doc(studio.db, 'members', uid), { removed: true });
}

function toMember(uid: string, data: DocumentData): Member {
  return {
    uid,
    name: data.name,
    email: data.email,
    role: data.role === 'publisher' ? 'publisher' : 'author',
    removed: data.removed === true,
  };
}

/** 128 random bits, URL-safe: an invite token nobody can guess. */
function randomToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}
