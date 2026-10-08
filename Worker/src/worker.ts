// The Image Worker: the Studio uploads Knowledge Base images through it into a
// publicly readable R2 bucket. It accepts an upload only with a valid Studio
// sign-in (a Firebase ID token) of a team member, so the R2 credentials never
// reach the browser.

/** The part of an R2 bucket the Worker uses. */
export interface ImageBucket {
  put(key: string, value: ArrayBuffer, options: { httpMetadata: { contentType: string } }): Promise<unknown>;
}

export interface Env {
  /** The R2 bucket holding the images, readable by anyone at `PUBLIC_URL`. */
  IMAGES: ImageBucket;
  /** The Studio's Firebase project id. A `demo-` project is the local emulators. */
  PROJECT_ID: string;
  /** Where the bucket is publicly readable, e.g. `https://images.example.org`. */
  PUBLIC_URL: string;
  /** Firestore's address; the emulator's in development. Default: `https://firestore.googleapis.com`. */
  FIRESTORE_URL?: string;
}

/** How the Worker tells a Studio team member's sign-in. */
export interface Team {
  /** The public key Firebase Auth signed a token with, by its key id. */
  signingKey(kid: string): Promise<JsonWebKey | undefined>;
  /** Whether the account is a team member a Publisher has not removed; asked with the account's own token. */
  isMember(uid: string, token: string): Promise<boolean>;
}

/** The largest image accepted; Citizens' phones store every image. */
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type',
  'Access-Control-Max-Age': '86400',
};

export default {
  fetch: (request: Request, env: Env) => handle(request, env, { signingKey: googleSigningKey, isMember: firestoreMember(env) }),
};

/**
 * `POST /images` with the image file as the body and `Authorization: Bearer <Firebase ID token>`.
 * Answers 201 `{ url, sha256 }`; 401 without a valid sign-in, 403 if it is not a team member's,
 * 413 too large, 415 not an image.
 */
export async function handle(request: Request, env: Env, team: Team): Promise<Response> {
  const { pathname } = new URL(request.url);
  if (pathname !== '/images') return reply(404, { error: 'Not found.' });
  // The Studio is a browser page on another origin; the token travels in a header, never a cookie.
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  if (request.method !== 'POST') return reply(404, { error: 'Not found.' });

  const token = bearer(request);
  const uid = token && (await signedInUser(token, env.PROJECT_ID, team));
  if (!token || !uid) return reply(401, { error: 'Sign in to the Studio to upload images.' });
  // Anyone can make an account in the project; only the team may fill the public bucket.
  if (!(await team.isMember(uid, token))) return reply(403, { error: 'Only Studio team members can upload images.' });
  if (Number(request.headers.get('Content-Length') ?? 0) > MAX_IMAGE_BYTES) return tooLarge();
  const bytes = await request.arrayBuffer();
  if (bytes.byteLength > MAX_IMAGE_BYTES) return tooLarge();
  // The type comes from the file itself: the bucket is public, so it must never serve a page or a script.
  const type = imageType(new Uint8Array(bytes));
  if (!type) return reply(415, { error: 'Only PNG, JPEG, WebP and GIF images can be uploaded.' });

  // Named by content: the same image uploaded twice is stored once, and a stored file never changes.
  const sha256 = hex(await crypto.subtle.digest('SHA-256', bytes));
  const key = `${sha256}.${type.extension}`;
  await env.IMAGES.put(key, bytes, { httpMetadata: { contentType: type.contentType } });
  return reply(201, { url: `${env.PUBLIC_URL.replace(/\/+$/, '')}/${key}`, sha256 });
}

function reply(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
}

function tooLarge(): Response {
  return reply(413, { error: `Images can be at most ${MAX_IMAGE_BYTES / 1024 / 1024} MB.` });
}

function bearer(request: Request): string | null {
  const match = /^Bearer (\S+)$/.exec(request.headers.get('Authorization') ?? '');
  return match ? match[1] : null;
}

/**
 * The user `token` signs in, if it is a Firebase ID token for the Studio's project, as Firebase documents verifying one:
 * RS256-signed by one of Google's current keys, issued for the project, to a user, not expired.
 * The Auth emulator's tokens are unsigned; they are accepted only for a `demo-` project, which only the emulators have.
 */
async function signedInUser(token: string, project: string, team: Team): Promise<string | null> {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [headerPart, payloadPart, signaturePart] = parts;
  let header: { alg?: unknown; kid?: unknown };
  let claims: Record<string, unknown>;
  try {
    header = JSON.parse(text(base64url(headerPart)));
    claims = JSON.parse(text(base64url(payloadPart)));
  } catch {
    return null;
  }

  if (header.alg === 'none') {
    if (!project.startsWith('demo-') || signaturePart !== '') return null;
  } else {
    if (header.alg !== 'RS256' || typeof header.kid !== 'string') return null;
    const jwk = await team.signingKey(header.kid);
    if (!jwk) return null;
    try {
      const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
      const signed = new TextEncoder().encode(`${headerPart}.${payloadPart}`);
      if (!(await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, base64url(signaturePart), signed))) return null;
    } catch {
      return null;
    }
  }

  const now = Date.now() / 1000;
  const time = (claim: unknown) => (typeof claim === 'number' ? claim : NaN);
  const valid =
    claims.aud === project &&
    claims.iss === `https://securetoken.google.com/${project}` &&
    typeof claims.sub === 'string' &&
    claims.sub !== '' &&
    time(claims.exp) > now &&
    // A minute of leeway for clocks.
    time(claims.iat) <= now + 60 &&
    time(claims.auth_time) <= now + 60;
  return valid ? (claims.sub as string) : null;
}

const GOOGLE_KEYS = 'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';
type GoogleKey = JsonWebKey & { kid?: string };
let googleKeys: { keys: GoogleKey[]; until: number } | null = null;

/** Google's current Firebase Auth signing keys, kept for as long as Google says they stay valid. */
async function googleSigningKey(kid: string): Promise<JsonWebKey | undefined> {
  if (!googleKeys || googleKeys.until < Date.now() || !googleKeys.keys.some((k) => k.kid === kid)) {
    const response = await fetch(GOOGLE_KEYS);
    if (!response.ok) return undefined;
    const maxAge = Number(/max-age=(\d+)/.exec(response.headers.get('Cache-Control') ?? '')?.[1] ?? 0);
    googleKeys = { keys: ((await response.json()) as { keys: GoogleKey[] }).keys, until: Date.now() + maxAge * 1000 };
  }
  return googleKeys.keys.find((k) => k.kid === kid);
}

/** Reads the account's member profile from Firestore with its own token; the security rules let an account read only its own. */
export function firestoreMember(env: Env): Team['isMember'] {
  const firestore = (env.FIRESTORE_URL ?? 'https://firestore.googleapis.com').replace(/\/+$/, '');
  return async (uid, token) => {
    const url = `${firestore}/v1/projects/${env.PROJECT_ID}/databases/(default)/documents/members/${encodeURIComponent(uid)}`;
    const response = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
    if (!response.ok) return false;
    const profile = (await response.json()) as { fields?: { removed?: { booleanValue?: boolean } } };
    return profile.fields?.removed?.booleanValue === false;
  };
}

const IMAGE_TYPES = [
  { contentType: 'image/png', extension: 'png', starts: [[0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]] },
  { contentType: 'image/jpeg', extension: 'jpg', starts: [[0xff, 0xd8, 0xff]] },
  { contentType: 'image/gif', extension: 'gif', starts: [[0x47, 0x49, 0x46, 0x38, 0x37, 0x61], [0x47, 0x49, 0x46, 0x38, 0x39, 0x61]] },
];

/** The image type a file's first bytes show, or null if it is none the app can show. */
function imageType(bytes: Uint8Array): { contentType: string; extension: string } | null {
  const startsWith = (sig: number[], at = 0) => sig.every((b, i) => bytes[at + i] === b);
  // WebP: "RIFF", four bytes of size, "WEBP".
  if (startsWith([0x52, 0x49, 0x46, 0x46]) && startsWith([0x57, 0x45, 0x42, 0x50], 8)) {
    return { contentType: 'image/webp', extension: 'webp' };
  }
  return IMAGE_TYPES.find((t) => t.starts.some((sig) => startsWith(sig))) ?? null;
}

function base64url(value: string): Uint8Array<ArrayBuffer> {
  const base64 = value.replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(base64 + '='.repeat((4 - (base64.length % 4)) % 4)), (c) => c.charCodeAt(0));
}

function text(bytes: Uint8Array): string {
  return new TextDecoder().decode(bytes);
}

function hex(buffer: ArrayBuffer): string {
  return Array.from(new Uint8Array(buffer), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** An in-memory bucket for tests and local development. */
export function memoryBucket() {
  const objects = new Map<string, { bytes: ArrayBuffer; contentType: string }>();
  return {
    async put(key: string, value: ArrayBuffer, options: { httpMetadata: { contentType: string } }) {
      objects.set(key, { bytes: value, contentType: options.httpMetadata.contentType });
    },
    stored: (key: string) => objects.get(key),
    get size() {
      return objects.size;
    },
  };
}
