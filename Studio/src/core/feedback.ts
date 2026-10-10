import {
  addDoc,
  collection,
  doc,
  getDocs,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
  where,
  type Timestamp,
} from 'firebase/firestore';
import { listMembers, memberName } from './access';
import type { Studio } from './studio';

/** A suggestion for making something better, or a report of something that does not work. */
export type FeedbackKind = 'suggestion' | 'bug';
/** What the Feedback is about: the Studio itself or the Citizens' app. */
export type FeedbackAbout = 'studio' | 'app';
/** `new` until a Publisher has dealt with it. */
export type FeedbackStatus = 'new' | 'done';

/** The longest Feedback text the rules accept. */
export const FEEDBACK_MAX_LENGTH = 5000;

export interface NewFeedback {
  kind: FeedbackKind;
  about: FeedbackAbout;
  text: string;
  /** Which Studio page was open when it was sent, e.g. "Card: sample-blackout". */
  page: string;
}

/** Feedback as a Publisher sees it. */
export interface Feedback extends NewFeedback {
  id: string;
  status: FeedbackStatus;
  sentBy: string;
  /** The sender's name, or "Unknown author" for an account without a profile. */
  author: string;
  sentAt: Date;
}

export class BlankFeedbackError extends Error {
  constructor() {
    super('Write what the suggestion or the problem is.');
  }
}

function feedback(studio: Studio) {
  return collection(studio.db, 'feedback');
}

/** Any member sends Feedback; only Publishers can read it afterwards. */
export async function sendFeedback(studio: Studio, item: NewFeedback): Promise<void> {
  const text = item.text.trim();
  if (!text) throw new BlankFeedbackError();
  await addDoc(feedback(studio), {
    kind: item.kind,
    about: item.about,
    text: text.slice(0, FEEDBACK_MAX_LENGTH),
    page: item.page.slice(0, 200),
    status: 'new',
    sentBy: studio.auth.currentUser?.uid ?? '',
    sentAt: serverTimestamp(),
  });
}

/** Publisher only: all Feedback, newest first. */
export async function listFeedback(studio: Studio): Promise<Feedback[]> {
  const [snapshot, members] = await Promise.all([getDocs(query(feedback(studio), orderBy('sentAt', 'desc'))), listMembers(studio)]);
  const names = new Map(members.map((m) => [m.uid, memberName(m)]));
  return snapshot.docs.map((d) => {
    const data = d.data();
    return {
      id: d.id,
      kind: data.kind,
      about: data.about,
      text: data.text,
      page: data.page,
      status: data.status,
      sentBy: data.sentBy,
      author: names.get(data.sentBy) ?? 'Unknown author',
      sentAt: (data.sentAt as Timestamp).toDate(),
    };
  });
}

const ABOUT_TEXT: Record<FeedbackAbout, string> = {
  studio: 'the Studio (the website where the team writes the cards)',
  app: 'the app (the Citizens’ phone app)',
};

/** Feedback as plain English text with everything known about it, for a developer to paste into an AI to fix. */
export function feedbackAsText(f: Feedback): string {
  return [
    `Kind: ${f.kind}`,
    `About: ${ABOUT_TEXT[f.about]}`,
    `Where: ${f.page}`,
    `From: ${f.author}`,
    `Sent: ${f.sentAt.toISOString()}`,
    `Status: ${f.status}`,
    `Id: ${f.id}`,
    '',
    f.text,
  ].join('\n');
}

/** Publisher only: marks Feedback as dealt with, or as new again. */
export async function setFeedbackStatus(studio: Studio, id: string, status: FeedbackStatus): Promise<void> {
  await updateDoc(doc(feedback(studio), id), { status });
}

/** Publisher only: follows how many Feedback items are new. Returns how to stop following. */
export function watchNewFeedback(studio: Studio, onChange: (count: number) => void): () => void {
  return onSnapshot(
    query(feedback(studio), where('status', '==', 'new')),
    (snapshot) => onChange(snapshot.size),
    () => onChange(0),
  );
}
