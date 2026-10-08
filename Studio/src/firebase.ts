import { initializeApp } from 'firebase/app';
import { connectStudio } from './core';

// `npm run dev` talks to the local emulators (project demo-72h); a build
// for a Release reads the real project's web config from .env.production.local.
const useEmulators = import.meta.env.DEV && import.meta.env.VITE_USE_EMULATORS !== 'false';

const app = initializeApp(
  useEmulators
    ? { projectId: 'demo-72h', apiKey: 'demo-key', authDomain: 'localhost' }
    : {
        apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
        authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
        projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
        appId: import.meta.env.VITE_FIREBASE_APP_ID,
      },
);

// In dev, Vite serves a local Image Worker (vite.config.ts); otherwise the deployed one (../Worker).
const imageWorker = useEmulators ? `${window.location.origin}/image-worker` : import.meta.env.VITE_IMAGE_WORKER_URL;

export const studio = connectStudio(app, { emulators: useEmulators, imageWorker });

/** Where Authors get the dev app: its Firebase App Distribution invite link. */
export const devAppUrl = import.meta.env.VITE_DEV_APP_URL || undefined;
