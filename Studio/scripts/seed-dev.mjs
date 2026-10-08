// Seeds the local emulators for `npm run dev`: a Publisher and an active
// invite link. Emulator data is thrown away when `npm run dev` stops.
const projectId = 'demo-72h';
const auth = 'http://127.0.0.1:9099';
const firestore = `http://127.0.0.1:8080/v1/projects/${projectId}/databases/(default)/documents`;

const publisher = { email: 'publisher@example.com', password: 'publisher-123' };
const inviteToken = 'dev-invite';

async function call(url, init) {
  const response = await fetch(url, init);
  if (!response.ok) throw new Error(`${init.method} ${url}: ${response.status} ${await response.text()}`);
  return response.json();
}

// The emulator lets `Bearer owner` write past the security rules, like the Firebase console.
function writeDoc(path, fields) {
  const body = { fields: Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, typeof v === 'boolean' ? { booleanValue: v } : { stringValue: v }])) };
  return call(`${firestore}/${path}`, {
    method: 'PATCH',
    headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

const { localId } = await call(`${auth}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo-key`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ ...publisher, returnSecureToken: true }),
});
await writeDoc(`members/${localId}`, {
  name: 'Dev',
  surname: 'Publisher',
  email: publisher.email,
  role: 'publisher',
  invite: 'seed',
  removed: false,
});
await writeDoc(`invites/${inviteToken}`, { active: true, createdBy: localId });

console.log(`
  Studio dev data (emulators, project ${projectId}):
    Publisher sign-in : ${publisher.email} / ${publisher.password}
    Invite link       : http://localhost:5173/join/${inviteToken}
`);
