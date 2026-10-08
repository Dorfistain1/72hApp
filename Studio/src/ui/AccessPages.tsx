import { useEffect, useState, type FormEvent } from 'react';
import { checkInvite, signIn, signUp, type Member } from '../core';
import { studio } from '../firebase';

export function SignInPage({ notice, onSignedIn }: { notice: string | null; onSignedIn: (m: Member) => void }) {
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
      <h1>72h Studio</h1>
      <label>
        Email <input name="email" type="email" autoComplete="email" required />
      </label>
      <label>
        Password <input name="password" type="password" autoComplete="current-password" required />
      </label>
      {error && <p className="error">{error}</p>}
      <button disabled={busy}>Sign in</button>
    </form>
  );
}

export function JoinPage({ invite, onJoined }: { invite: string; onJoined: (m: Member) => void }) {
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
          surname: String(form.get('surname')),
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

  if (state === 'checking') return <p className="centered">Checking the invite link…</p>;
  if (state === 'inactive')
    return <p className="centered error">This invite link is not active. Ask a Publisher for a new one.</p>;

  return (
    <form className="access" onSubmit={submit}>
      <h1>Join the 72h Studio</h1>
      <label>
        Name <input name="name" autoComplete="given-name" required />
      </label>
      <label>
        Surname <input name="surname" autoComplete="family-name" required />
      </label>
      <label>
        Email <input name="email" type="email" autoComplete="email" required />
      </label>
      <label>
        Password <input name="password" type="password" autoComplete="new-password" minLength={6} required />
      </label>
      {error && <p className="error">{error}</p>}
      <button disabled={busy}>Create account</button>
    </form>
  );
}
