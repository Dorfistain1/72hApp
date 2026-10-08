import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { devImageWorker } from '../Worker/src/node';

export default defineConfig({
  plugins: [
    react(),
    {
      // `npm run dev`: the Image Worker runs inside Vite, keeping images in memory until it stops.
      name: 'dev-image-worker',
      apply: 'serve',
      configureServer(server) {
        const worker = devImageWorker({
          projectId: 'demo-72h',
          firestoreUrl: 'http://127.0.0.1:8080',
          // Image URLs point back at this dev server, at whatever address the Studio was opened.
          publicUrl: (req) => `http://${req.headers.host ?? 'localhost:5173'}/image-worker`,
        });
        server.middlewares.use('/image-worker', (req, res) => void worker(req, res));
      },
    },
  ],
});
