import type { IncomingMessage, ServerResponse } from 'node:http';
import { firestoreMember, handle, memoryBucket, type Env } from './worker';

/**
 * The Image Worker for local development and the Studio's tests, as a Node request listener:
 * images are kept in memory and served back at `publicUrl(request)`. Only the Auth emulator's tokens
 * for the `demo-` project `projectId` are accepted, so it never needs Google's keys; membership is
 * read from the Firestore emulator at `firestoreUrl`.
 */
export function devImageWorker({
  projectId,
  firestoreUrl,
  publicUrl,
}: {
  projectId: string;
  firestoreUrl: string;
  publicUrl: (req: IncomingMessage) => string;
}) {
  const bucket = memoryBucket();
  return async (req: IncomingMessage, res: ServerResponse) => {
    try {
      await serve(req, res);
    } catch (e) {
      if (!res.headersSent) res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: `The local Image Worker failed: ${(e as Error).message}` }));
    }
  };

  async function serve(req: IncomingMessage, res: ServerResponse) {
    const path = req.url ?? '/';
    if (req.method === 'GET') {
      const image = bucket.stored(path.slice(1));
      if (!image) {
        res.writeHead(404).end();
        return;
      }
      res.writeHead(200, { 'Content-Type': image.contentType, 'Access-Control-Allow-Origin': '*' }).end(Buffer.from(image.bytes));
      return;
    }
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    const headers = new Headers();
    for (const [name, value] of Object.entries(req.headers)) if (typeof value === 'string') headers.set(name, value);
    const hasBody = req.method !== 'OPTIONS' && req.method !== 'HEAD';
    const request = new Request(`http://localhost${path}`, {
      method: req.method,
      headers,
      body: hasBody ? Buffer.concat(chunks) : undefined,
    });
    const env: Env = { IMAGES: bucket, PROJECT_ID: projectId, PUBLIC_URL: publicUrl(req), FIRESTORE_URL: firestoreUrl };
    const response = await handle(request, env, { signingKey: async () => undefined, isMember: firestoreMember(env) });
    res.writeHead(response.status, Object.fromEntries(response.headers)).end(Buffer.from(await response.arrayBuffer()));
  }
}
