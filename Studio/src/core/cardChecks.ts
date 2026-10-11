// What an Author should check on a Knowledge Card: that it names its Sources and that its facts were
// verified against them recently. Neither blocks a Release; the Studio only points them out.
import type { Language, TreeNode } from './knowledgeBase';
import type { Snapshot } from './snapshot';

/** `noSource`: no Source with a label. `notVerified`: never verified, or not for over [VERIFIED_FOR_MONTHS]. */
export type CardCheck = 'noSource' | 'notVerified';

/** How long a Verified on date stays good. */
export const VERIFIED_FOR_MONTHS = 12;

/** What [cardChecks] reads of a card, as the Draft keeps it or as a snapshot lists it. */
interface Checked {
  sources?: { label: Record<Language, string> }[];
  verifiedOn?: string | null;
}

/** What is left to check on a card, as of `today` (`YYYY-MM-DD`). */
export function cardChecks(card: Checked, today: string): CardCheck[] {
  const checks: CardCheck[] = [];
  if (!(card.sources ?? []).some((s) => Object.values(s.label).some((l) => l.trim()))) checks.push('noSource');
  if (!card.verifiedOn || card.verifiedOn < monthsBefore(today, VERIFIED_FOR_MONTHS)) checks.push('notVerified');
  return checks;
}

/** Today in the local calendar, `YYYY-MM-DD`: the day an Author sees on their own clock. */
export function todayIso(now = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** The day `months` before `day`; a day the month does not have rolls over (29 Feb a year back from 1 Mar is 1 Mar). */
function monthsBefore(day: string, months: number): string {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1 - months, d)).toISOString().slice(0, 10);
}

/** The tree with only the cards that have something to check, in the folders leading to them. */
export function cardsToCheck(nodes: TreeNode[]): TreeNode[] {
  return nodes.flatMap((n): TreeNode[] => {
    if (n.kind === 'card') return n.checks.length > 0 ? [n] : [];
    const children = cardsToCheck(n.children);
    return children.length > 0 ? [{ ...n, children }] : [];
  });
}

/** A card of a Release still to check, named by its title in the Fallback Language (else its first). */
export interface ReleaseCheck {
  id: string;
  title: string;
  checks: CardCheck[];
  verifiedOn?: string;
}

/** The cards of `snapshot` with something to check as of `today`, by title. */
export function releaseChecks(snapshot: Snapshot, today: string): ReleaseCheck[] {
  return snapshot.cards
    .flatMap((card) => {
      const checks = cardChecks(card, today);
      if (checks.length === 0) return [];
      const title = (card.versions[snapshot.fallbackLanguage] ?? Object.values(card.versions)[0]).title;
      return [{ id: card.id, title, checks, ...(card.verifiedOn ? { verifiedOn: card.verifiedOn } : {}) }];
    })
    .sort((a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: 'base' }));
}
