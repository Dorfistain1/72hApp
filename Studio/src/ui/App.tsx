import { useEffect, useState } from 'react';
import { currentMember, type Member } from '../core';
import { studio } from '../firebase';
import { JoinPage, SignInPage } from './AccessPages';
import { Shell } from './Shell';
import { StudioTextsProvider, useT } from './texts';

/** `/join/<token>` is an invite link; everything else needs a signed-in member. */
function inviteFromPath(): string | null {
  const match = window.location.pathname.match(/^\/join\/([^/]+)$/);
  return match ? decodeURIComponent(match[1]) : null;
}

export function App() {
  return (
    <StudioTextsProvider>
      <Pages />
    </StudioTextsProvider>
  );
}

function Pages() {
  const t = useT();
  const [member, setMember] = useState<Member | null | undefined>(undefined);
  const [notice, setNotice] = useState<string | null>(null);
  const invite = inviteFromPath();

  useEffect(() => {
    currentMember(studio)
      .then(setMember)
      .catch((error: Error) => {
        setNotice(error.message);
        setMember(null);
      });
  }, []);

  function enter(m: Member) {
    window.history.replaceState(null, '', '/');
    setMember(m);
  }

  if (member === undefined) return <p className="centered">{t('studio.common.loading')}</p>;
  if (member) return <Shell member={member} onSignedOut={() => setMember(null)} />;
  if (invite) return <JoinPage invite={invite} onJoined={enter} />;
  return <SignInPage notice={notice} onSignedIn={enter} />;
}
