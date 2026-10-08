import type { FirebaseApp } from 'firebase/app';
import { connectAuthEmulator, getAuth, type Auth } from 'firebase/auth';
import { connectFirestoreEmulator, getFirestore, type Firestore } from 'firebase/firestore';

/** The Studio's handle on Firebase: everything the core needs, nothing the UI owns. */
export interface Studio {
  auth: Auth;
  db: Firestore;
  /** The Image Worker's address, e.g. `https://images-worker.example.org`; images cannot be uploaded without it. */
  imageWorker?: string;
}

export const EMULATOR_HOST = '127.0.0.1';
export const AUTH_EMULATOR_PORT = 9099;
export const FIRESTORE_EMULATOR_PORT = 8080;

/** Connects the core to a Firebase app; with `emulators`, to the local Auth and Firestore emulators. */
export function connectStudio(app: FirebaseApp, options: { emulators?: boolean; imageWorker?: string } = {}): Studio {
  const auth = getAuth(app);
  const db = getFirestore(app);
  if (options.emulators) {
    connectAuthEmulator(auth, `http://${EMULATOR_HOST}:${AUTH_EMULATOR_PORT}`, { disableWarnings: true });
    connectFirestoreEmulator(db, EMULATOR_HOST, FIRESTORE_EMULATOR_PORT);
  }
  return { auth, db, imageWorker: options.imageWorker };
}
