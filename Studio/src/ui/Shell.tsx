import { useState } from 'react';
import { signOutOfStudio, type Member } from '../core';
import { studio } from '../firebase';
import { TeamPanel } from './TeamPanel';

/** The fixed sections of the Knowledge Base tree; items arrive in later tickets. */
const SECTIONS = ['Knowledge Cards', 'Images', 'Assistant Instructions', 'App Texts'];

/** VS Code–like shell: tree on the left, editor pane on the right. */
export function Shell({ member, onSignedOut }: { member: Member; onSignedOut: () => void }) {
  const [pane, setPane] = useState<'empty' | 'team'>('empty');

  async function signOut() {
    await signOutOfStudio(studio);
    onSignedOut();
  }

  return (
    <div className="shell">
      <header className="topbar">
        <strong>72h Studio</strong>
        <span className="spacer" />
        {member.role === 'publisher' && <button onClick={() => setPane('team')}>Team</button>}
        <span>
          {member.name} {member.surname} ({member.role === 'publisher' ? 'Publisher' : 'Author'})
        </span>
        <button onClick={signOut}>Sign out</button>
      </header>
      <nav className="tree" aria-label="Knowledge Base">
        <ul>
          {SECTIONS.map((section) => (
            <li key={section} onClick={() => setPane('empty')}>
              ▸ {section}
            </li>
          ))}
        </ul>
      </nav>
      <main className="editor">
        {pane === 'team' ? <TeamPanel me={member} /> : <p className="hint">Select an item in the tree.</p>}
      </main>
    </div>
  );
}
