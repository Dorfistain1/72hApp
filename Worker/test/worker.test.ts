import { createHash } from 'node:crypto';
import { beforeAll, describe, expect, it } from 'vitest';
import { handle, MAX_IMAGE_BYTES, memoryBucket, type Env, type Team } from '../src/worker';

const PROJECT = 'studio-72h';
const KID = 'key-1';

let signingKey: CryptoKey;
let otherKey: CryptoKey;
let publicJwk: JsonWebKey;

beforeAll(async () => {
  const algorithm = { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' };
  const pair = (await crypto.subtle.generateKey(algorithm, true, ['sign', 'verify'])) as CryptoKeyPair;
  const other = (await crypto.subtle.generateKey(algorithm, true, ['sign', 'verify'])) as CryptoKeyPair;
  signingKey = pair.privateKey;
  otherKey = other.privateKey;
  publicJwk = await crypto.subtle.exportKey('jwk', pair.publicKey);
});

const base64url = (data: string | ArrayBuffer) =>
  Buffer.from(typeof data === 'string' ? data : new Uint8Array(data)).toString('base64url');

/** A Firebase ID token as Firebase Auth issues it for a signed-in Studio member. */
async function idToken(
  claims: Record<string, unknown> = {},
  { key = signingKey, kid = KID }: { key?: CryptoKey; kid?: string } = {},
): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const header = base64url(JSON.stringify({ alg: 'RS256', kid, typ: 'JWT' }));
  const payload = base64url(
    JSON.stringify({
      iss: `https://securetoken.google.com/${PROJECT}`,
      aud: PROJECT,
      sub: 'author-uid',
      iat: now - 10,
      auth_time: now - 10,
      exp: now + 3600,
      ...claims,
    }),
  );
  const signature = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(`${header}.${payload}`));
  return `${header}.${payload}.${base64url(signature)}`;
}

/** A token as the Firebase Auth emulator issues it: not signed. */
function emulatorToken(project: string): string {
  const now = Math.floor(Date.now() / 1000);
  const header = base64url(JSON.stringify({ alg: 'none', typ: 'JWT' }));
  const payload = base64url(
    JSON.stringify({ iss: `https://securetoken.google.com/${project}`, aud: project, sub: 'author-uid', iat: now, auth_time: now, exp: now + 3600 }),
  );
  return `${header}.${payload}.`;
}

/** The smallest PNG: a valid signature and a little more. */
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46]);

/** The Worker with an empty bucket; `members`: the uids of the team members not removed. */
function setup(project = PROJECT, members = ['author-uid']) {
  const bucket = memoryBucket();
  const env: Env = { IMAGES: bucket, PROJECT_ID: project, PUBLIC_URL: 'https://images.example.org/' };
  const team: Team = {
    signingKey: async (kid) => (kid === KID ? publicJwk : undefined),
    isMember: async (uid) => members.includes(uid),
  };
  const send = (request: Request) => handle(request, env, team);
  return { bucket, send };
}

function upload(body: BodyInit, token?: string, contentType = 'image/png'): Request {
  const headers: Record<string, string> = { 'Content-Type': contentType };
  if (token !== undefined) headers.Authorization = `Bearer ${token}`;
  return new Request('https://worker.example.org/images', { method: 'POST', headers, body });
}

const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');

describe('uploading an image', () => {
  it('rejects an upload without a token', async () => {
    const { bucket, send } = setup();
    const response = await send(upload(PNG));
    expect(response.status).toBe(401);
    expect(bucket.size).toBe(0);
  });

  it('rejects tokens that are not a valid Studio sign-in', async () => {
    const { bucket, send } = setup();
    const refused = [
      'not-a-token',
      await idToken({}, { key: otherKey }),
      await idToken({}, { kid: 'unknown-key' }),
      await idToken({ exp: Math.floor(Date.now() / 1000) - 60 }),
      await idToken({ aud: 'another-project' }),
      await idToken({ iss: 'https://securetoken.google.com/another-project' }),
      await idToken({ sub: '' }),
      await idToken({ iat: Math.floor(Date.now() / 1000) + 3600 }),
      emulatorToken(PROJECT),
    ];
    for (const token of refused) {
      const response = await send(upload(PNG, token));
      expect(response.status, token).toBe(401);
    }
    expect(bucket.size).toBe(0);
  });

  it('refuses a valid sign-in of an account that is not a team member, or was removed', async () => {
    const { bucket, send } = setup(PROJECT, ['someone-else']);
    const response = await send(upload(PNG, await idToken()));
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: 'Only Studio team members can upload images.' });
    expect(bucket.size).toBe(0);
  });

  it('stores the image and returns its public URL and hash for a signed-in Author', async () => {
    const { bucket, send } = setup();
    const response = await send(upload(PNG, await idToken()));

    expect(response.status).toBe(201);
    const body = await response.json();
    const hash = sha256(PNG);
    expect(body).toEqual({ url: `https://images.example.org/${hash}.png`, sha256: hash });
    const stored = bucket.stored(`${hash}.png`);
    expect(stored?.contentType).toBe('image/png');
    expect(new Uint8Array(stored!.bytes)).toEqual(PNG);
  });

  it('decides the image type from the file itself, not the Studio', async () => {
    const { bucket, send } = setup();
    const response = await send(upload(JPEG, await idToken(), 'image/png'));

    expect(response.status).toBe(201);
    const { url } = await response.json();
    expect(url).toMatch(/\.jpg$/);
    expect(bucket.stored(`${sha256(JPEG)}.jpg`)?.contentType).toBe('image/jpeg');
  });

  it('refuses a file that is not a PNG, JPEG, WebP or GIF image', async () => {
    const { bucket, send } = setup();
    const page = new TextEncoder().encode('<html><script>alert(1)</script></html>');
    const response = await send(upload(page, await idToken(), 'image/png'));
    expect(response.status).toBe(415);
    expect(bucket.size).toBe(0);
  });

  it('refuses an image larger than the limit', async () => {
    const { bucket, send } = setup();
    const big = new Uint8Array(MAX_IMAGE_BYTES + 1);
    big.set(PNG);
    const response = await send(upload(big, await idToken()));
    expect(response.status).toBe(413);
    expect(bucket.size).toBe(0);
  });

  it('accepts the Auth emulator’s unsigned tokens only for a demo project', async () => {
    const { send } = setup('demo-72h');
    expect((await send(upload(PNG, emulatorToken('demo-72h')))).status).toBe(201);
    expect((await send(upload(PNG, emulatorToken('demo-other')))).status).toBe(401);
  });

  it('lets the Studio call it from the browser', async () => {
    const { send } = setup();
    const preflight = await send(
      new Request('https://worker.example.org/images', {
        method: 'OPTIONS',
        headers: { Origin: 'https://studio.example.org', 'Access-Control-Request-Method': 'POST' },
      }),
    );
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get('Access-Control-Allow-Origin')).toBe('*');
    expect(preflight.headers.get('Access-Control-Allow-Headers')).toMatch(/authorization/i);

    const response = await send(upload(PNG, await idToken()));
    expect(response.headers.get('Access-Control-Allow-Origin')).toBe('*');
  });

  it('answers anything else with 404', async () => {
    const { send } = setup();
    expect((await send(new Request('https://worker.example.org/images'))).status).toBe(404);
    expect((await send(new Request('https://worker.example.org/other', { method: 'POST' }))).status).toBe(404);
  });
});
