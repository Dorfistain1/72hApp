import { useCallback, useEffect, useState } from 'react';
import {
  createInvite,
  deactivateInvite,
  listInvites,
  listMembers,
  removeAuthor,
  type Invite,
  type Member,
} from '../core';
import { studio } from '../firebase';
import { useT } from './texts';

function inviteLink(token: string) {
  return `${window.location.origin}/join/${encodeURIComponent(token)}`;
}

/** Publisher only: invite links and the team. */
export function TeamPanel({ me }: { me: Member }) {
  const t = useT();
  const [invites, setInvites] = useState<Invite[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    try {
      const [i, m] = await Promise.all([listInvites(studio), listMembers(studio)]);
      setInvites(i);
      setMembers(m);
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  async function act(action: () => Promise<unknown>) {
    setError(null);
    try {
      await action();
    } catch (e) {
      setError((e as Error).message);
    }
    await reload();
  }

  return (
    <section className="team">
      <h2>{t('studio.publisher.team.invites')}</h2>
      <button onClick={() => act(() => createInvite(studio))}>{t('studio.publisher.team.newInvite')}</button>
      <ul>
        {invites.map((invite) => (
          <li key={invite.token}>
            <code>{inviteLink(invite.token)}</code>{' '}
            {invite.active ? (
              <button onClick={() => act(() => deactivateInvite(studio, invite.token))}>{t('studio.publisher.team.deactivate')}</button>
            ) : (
              <em>{t('studio.publisher.team.deactivated')}</em>
            )}
          </li>
        ))}
      </ul>

      <h2>{t('studio.publisher.team.title')}</h2>
      <ul>
        {members.map((m) => (
          <li key={m.uid}>
            {m.name} &lt;{m.email}&gt; ({m.role === 'publisher' ? t('studio.common.publisher') : t('studio.common.author')}){' '}
            {m.removed ? (
              <em>{t('studio.publisher.team.removed')}</em>
            ) : (
              m.uid !== me.uid && <button onClick={() => act(() => removeAuthor(studio, m.uid))}>{t('studio.publisher.team.remove')}</button>
            )}
          </li>
        ))}
      </ul>
      {error && <p className="error">{error}</p>}
    </section>
  );
}
