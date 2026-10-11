import { readFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { deleteApp, initializeApp, type FirebaseApp } from 'firebase/app';
import { doc, setDoc, type Firestore } from 'firebase/firestore';
import { devImageWorker } from '../../Worker/src/node';
import {
  addItem,
  deleteItem,
  describeImage,
  ImageInUseError,
  imageItemId,
  ImageUploadError,
  imageUsage,
  loadItem,
  loadKnowledgeBase,
  restoreVersion,
  saveItem,
  signOutOfStudio,
  signUp,
  draftCards,
  snapshotImages,
  connectStudio,
  uploadImage,
  type CardContent,
  type Studio,
} from '../src/core';

const projectId = 'demo-72h';
const apps: FirebaseApp[] = [];
let env: RulesTestEnvironment;
let worker: Server;
let workerUrl: string;

/** A fresh browser session on the Studio, talking to the emulators and a local Image Worker. */
function browser(): Studio {
  const app = initializeApp({ projectId, apiKey: 'demo-key' }, `images-browser-${apps.length}`);
  apps.push(app);
  return connectStudio(app, { emulators: true, imageWorker: workerUrl });
}

async function author(name = 'Jana'): Promise<Studio> {
  const invite = `invite-${Math.random().toString(36).slice(2)}`;
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore() as unknown as Firestore, 'invites', invite), { active: true, createdBy: 'console' });
  });
  const studio = browser();
  await signUp(studio, { invite, name, email: `${name.toLowerCase()}@example.com`, password: 'secret-123' });
  return studio;
}

const png = (marker: number) =>
  new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, marker])], { type: 'image/png' });

async function loadCard(studio: Studio, id: string): Promise<CardContent> {
  const { content } = await loadItem(studio, id);
  if (content.type !== 'card') throw new Error(`${id} is not a card`);
  return content;
}

beforeAll(async () => {
  env = await initializeTestEnvironment({ projectId, firestore: { rules: readFileSync('firestore.rules', 'utf8') } });
  worker = createServer(devImageWorker({ projectId, firestoreUrl: 'http://127.0.0.1:8080', publicUrl: () => workerUrl }));
  await new Promise<void>((resolve) => worker.listen(0, '127.0.0.1', resolve));
  workerUrl = `http://127.0.0.1:${(worker.address() as AddressInfo).port}`;
});
beforeEach(async () => {
  await env.clearFirestore();
  await fetch(`http://127.0.0.1:9099/emulator/v1/projects/${projectId}/accounts`, { method: 'DELETE' });
});
afterAll(async () => {
  await Promise.all(apps.map((a) => deleteApp(a)));
  await env.cleanup();
  await new Promise((resolve) => worker.close(resolve));
});

describe('Images', () => {
  it('an uploaded image lands in the Images section, readable at its public URL', async () => {
    const jana = await author();
    const id = await uploadImage(jana, png(1), 'Recovery position.png');

    expect(id).toBe('recovery-position');
    const tree = await loadKnowledgeBase(jana);
    expect(tree.images).toEqual([
      { kind: 'image', id: imageItemId(id), imageId: id, name: 'Recovery position', url: expect.stringMatching(/\.png$/), description: {} },
    ]);
    const { content } = await loadItem(jana, imageItemId(id));
    expect(content).toMatchObject({ type: 'image', name: 'Recovery position', description: {} });
    const served = await fetch(tree.images[0].url);
    expect(served.status).toBe(200);
    expect(new Uint8Array(await served.arrayBuffer())).toEqual(new Uint8Array(await png(1).arrayBuffer()));
  });

  it('uploading the same picture again reuses the image already there', async () => {
    const jana = await author();
    const first = await uploadImage(jana, png(1), 'cpr.png');
    expect(await uploadImage(jana, png(1), 'resuscitation.jpg')).toBe(first);
    expect((await loadKnowledgeBase(jana)).images).toHaveLength(1);
  });

  it('uploading a deleted picture again brings the deleted image back', async () => {
    const jana = await author();
    const first = await uploadImage(jana, png(1), 'cpr.png');
    await describeImage(jana, first, 'cs', 'Masáž srdce');
    await deleteItem(jana, imageItemId(first));

    expect(await uploadImage(jana, png(1), 'resuscitation.png')).toBe(first);
    expect(await snapshotImages(jana)).toEqual([expect.objectContaining({ id: first, description: { cs: 'Masáž srdce' } })]);
  });

  it('a different picture with the same name gets its own image id', async () => {
    const jana = await author();
    expect(await uploadImage(jana, png(1), 'cpr.png')).toBe('cpr');
    expect(await uploadImage(jana, png(2), 'cpr.png')).toBe('cpr-2');
  });

  it('refuses an upload the Worker refuses, and stores nothing', async () => {
    const jana = await author();
    const page = new Blob(['<html></html>'], { type: 'image/png' });
    await expect(uploadImage(jana, page, 'page.png')).rejects.toThrow(ImageUploadError);
    await expect(uploadImage(jana, page, 'page.png')).rejects.toThrow('Only PNG, JPEG, WebP and GIF images can be uploaded.');

    await signOutOfStudio(jana);
    await expect(uploadImage(jana, png(1), 'cpr.png')).rejects.toThrow(ImageUploadError);

    // A removed Author's sign-in is still valid for a while, but the Worker refuses it.
    const eva = await author('Eva');
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore() as unknown as Firestore, 'members', eva.auth.currentUser!.uid), { removed: true }, { merge: true });
    });
    await expect(uploadImage(eva, png(1), 'cpr.png')).rejects.toThrow('Only Studio team members can upload images.');

    const adam = await author('Adam');
    expect((await loadKnowledgeBase(adam)).images).toEqual([]);
  });

  it('an image is attached to several cards and described once per language', async () => {
    const jana = await author();
    const image = await uploadImage(jana, png(1), 'cpr.png');
    const cards = [];
    for (const title of ['First aid', 'Unconscious person']) {
      const id = await addItem(jana, { type: 'card', folder: null, language: 'cs', title });
      await saveItem(jana, id, { ...(await loadCard(jana, id)), images: [image] }, 1);
      cards.push(id);
    }
    await describeImage(jana, image, 'cs', 'Masáž srdce');
    await describeImage(jana, image, 'en', 'Chest compressions');

    expect(await imageUsage(jana, image)).toEqual([
      { id: 'first-aid', title: 'First aid' },
      { id: 'unconscious-person', title: 'Unconscious person' },
    ]);
    const [entry] = await snapshotImages(jana);
    expect(entry.description).toEqual({ cs: 'Masáž srdce', en: 'Chest compressions' });

    await describeImage(jana, image, 'en', '');
    expect((await snapshotImages(jana))[0].description).toEqual({ cs: 'Masáž srdce' });
  });

  it('an image used by a card cannot be deleted; an unused one can, and comes back on restore', async () => {
    const jana = await author();
    const image = await uploadImage(jana, png(1), 'cpr.png');
    const card = await addItem(jana, { type: 'card', folder: null, language: 'cs', title: 'First aid' });
    await saveItem(jana, card, { ...(await loadCard(jana, card)), images: [image] }, 1);

    await expect(deleteItem(jana, imageItemId(image))).rejects.toThrow(ImageInUseError);

    await saveItem(jana, card, { ...(await loadCard(jana, card)), images: [] }, 2);
    await deleteItem(jana, imageItemId(image));
    expect((await loadKnowledgeBase(jana)).images).toEqual([]);
    expect(await snapshotImages(jana)).toEqual([]);

    // A card version restored from before the deletion does not point at a missing image.
    await restoreVersion(jana, card, 2);
    expect((await draftCards(jana))[0].images).toEqual([]);

    const { version } = await loadItem(jana, imageItemId(image));
    await restoreVersion(jana, imageItemId(image), version - 1);
    expect((await draftCards(jana))[0].images).toEqual([image]);
  });

  it('a card and its image written in the Studio have the fields of the snapshot contract', async () => {
    const fixture = JSON.parse(readFileSync('../contract/fixtures/valid/full.json', 'utf8'));
    const firstAid = fixture.cards.find((c: { id: string }) => c.id === 'first-aid');
    const recovery = fixture.images.find((i: { id: string }) => i.id === 'recovery-position');
    const jana = await author();
    const id = await uploadImage(jana, png(1), 'recovery-position.png');
    await describeImage(jana, id, 'cs', 'Stabilizovaná poloha');
    await describeImage(jana, id, 'en', 'Recovery position');
    const health = await addItem(jana, { type: 'folder', name: 'Health', parent: null });
    const folder = await addItem(jana, { type: 'folder', name: 'First aid', parent: health });
    const card = await addItem(jana, { type: 'card', folder, language: 'en', title: 'First aid' });
    await saveItem(jana, card, {
      ...(await loadCard(jana, card)),
      images: [id],
      versions: {
        cs: { title: 'První pomoc', body: '## Kroky\n\n1. Zavolej **155**.', keywords: ['první pomoc', 'zranění'] },
        en: { title: 'First aid', body: '## Steps\n\n1. Call **155**.', keywords: ['first aid', 'injury'] },
      },
    });

    // The Studio cannot write Sources, Verified on or Need texts yet.
    const { verifiedOn: _verifiedOn, ...studioFields } = firstAid;
    const versions = Object.fromEntries(
      Object.entries(firstAid.versions as Record<string, { needTexts: unknown }>).map(([l, { needTexts: _texts, ...v }]) => [l, v]),
    );
    expect(await draftCards(jana)).toEqual([{ ...studioFields, sources: [], versions }]);
    const [entry] = await snapshotImages(jana);
    expect(entry).toEqual({ ...recovery, url: entry.url, sha256: entry.sha256 });
    expect(entry.url).toMatch(/^https?:\/\//);
    expect(entry.sha256).toMatch(/^[0-9a-f]{64}$/);
  });
});
