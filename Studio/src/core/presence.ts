import { collection, doc, onSnapshot, serverTimestamp, setDoc, type Timestamp } from 'firebase/firestore';
import { listMembers, memberName } from './access';
import type { Studio } from './studio';

/** A team member who has an item open. */
export interface EditingMember {
  uid: string;
  /** Name or nickname. */
  name: string;
}

/** Who else is editing what: item id to the team members who have it open. */
export type Presence = Map<string, EditingMember[]>;

/** How often an open item tells the team it is still open. */
export const PRESENCE_REFRESH_MS = 60_000;
/** A member not heard from for this long has left: closed the browser, lost the connection. */
export const PRESENCE_TIMEOUT_MS = 3 * PRESENCE_REFRESH_MS;

// One document per member: the item they have open, or null.
function presence(studio: Studio) {
  return collection(studio.db, 'presence');
}

async function announce(studio: Studio, item: string | null): Promise<void> {
  const uid = studio.auth.currentUser?.uid;
  if (!uid) return;
  await setDoc(doc(presence(studio), uid), { item, at: serverTimestamp() });
}

/**
 * Tells the team this member is editing an item, and keeps telling them while it stays open.
 * Returns how to stop: when the item is closed.
 */
export async function startEditing(studio: Studio, id: string): Promise<() => Promise<void>> {
  await announce(studio, id);
  const timer = setInterval(() => void announce(studio, id).catch(() => {}), PRESENCE_REFRESH_MS);
  return async () => {
    clearInterval(timer);
    await announce(studio, null);
  };
}

/** Follows who else is editing which item; `onChange` gets every change. Returns how to stop following. */
export function watchPresence(studio: Studio, onChange: (presence: Presence) => void): () => void {
  let names = new Map<string, string>();
  let known = new Set<string>();
  let open: { uid: string; item: string; at: Date }[] = [];
  let stopped = false;

  const emit = () => {
    if (stopped) return;
    const me = studio.auth.currentUser?.uid;
    const now = Date.now();
    const out: Presence = new Map();
    for (const o of open) {
      if (o.uid === me || now - o.at.getTime() > PRESENCE_TIMEOUT_MS) continue;
      const name = names.get(o.uid);
      if (name === undefined) continue;
      out.set(o.item, [...(out.get(o.item) ?? []), { uid: o.uid, name }]);
    }
    onChange(out);
  };

  const unsubscribe = onSnapshot(presence(studio), (snapshot) => {
    // A pending server timestamp reads as now.
    open = snapshot.docs.flatMap((d) => {
      const data = d.data({ serverTimestamps: 'estimate' });
      return typeof data.item === 'string' ? [{ uid: d.id, item: data.item, at: (data.at as Timestamp).toDate() }] : [];
    });
    if (open.every((o) => known.has(o.uid))) return emit();
    // Someone new: (re)load the team's names first. Removed members are left out.
    void listMembers(studio)
      .then((members) => {
        known = new Set(members.map((m) => m.uid));
        names = new Map(members.filter((m) => !m.removed).map((m) => [m.uid, memberName(m)]));
        emit();
      })
      .catch(() => {});
  }, () => {
    // Refused once signed out; whoever watches next subscribes afresh.
  });
  // Members who went quiet drop out even when nothing else changes.
  const timer = setInterval(emit, PRESENCE_REFRESH_MS);
  return () => {
    stopped = true;
    clearInterval(timer);
    unsubscribe();
  };
}
