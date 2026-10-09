import { useEffect, useState, type FormEvent } from 'react';
import { checkInvite, signIn, signUp, type Member } from '../core';
import { studio } from '../firebase';
import { useT } from './texts';

export function SignInPage({ notice, onSignedIn }: { notice: string | null; onSignedIn: (m: Member) => void }) {
  const t = useT();
  const [error, setError] = useState<string | null>(notice);
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError(null);
    try {
      onSignedIn(await signIn(studio, String(form.get('email')), String(form.get('password'))));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="access" onSubmit={submit}>
      <h1>{t('studio.common.name')}</h1>
      <label>
        {t('studio.access.email')} <input name="email" type="email" autoComplete="email" required />
      </label>
      <label>
        {t('studio.access.password')} <input name="password" type="password" autoComplete="current-password" required />
      </label>
      {error && <p className="error">{error}</p>}
      <button disabled={busy}>{t('studio.access.signIn')}</button>
    </form>
  );
}

export function JoinPage({ invite, onJoined }: { invite: string; onJoined: (m: Member) => void }) {
  const t = useT();
  const [state, setState] = useState<'checking' | 'active' | 'inactive'>('checking');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    checkInvite(studio, invite).then(setState, () => setState('inactive'));
  }, [invite]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError(null);
    try {
      onJoined(
        await signUp(studio, {
          invite,
          name: String(form.get('name')),
          email: String(form.get('email')),
          password: String(form.get('password')),
        }),
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (state === 'checking') return <p className="centered">{t('studio.access.checkingInvite')}</p>;
  if (state === 'inactive')
    return <p className="centered error">{t('studio.access.inviteInactive')}</p>;

  return (
    <form className="access" onSubmit={submit}>
      <h1>{t('studio.access.joinTitle')}</h1>
      <label>
        {t('studio.access.name')} <input name="name" autoComplete="nickname" required />
      </label>
      <label>
        {t('studio.access.email')} <input name="email" type="email" autoComplete="email" required />
      </label>
      <label>
        {t('studio.access.password')} <input name="password" type="password" autoComplete="new-password" minLength={6} required />
      </label>
      {error && <p className="error">{error}</p>}
      <button disabled={busy}>{t('studio.access.createAccount')}</button>
    </form>
  );
}
