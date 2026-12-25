import tailwind from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { siteFiles } from './vite.siteFiles.ts';

export default defineConfig({
  // siteFiles: /.well-known (links that open the phone app, D52) and /sw.js (browser push, D53)
  plugins: [react(), tailwind(), siteFiles()],
  // Shared audio (and future art) lives in the repo-level assets/ folder, served at /sounds, /music.
  publicDir: '../../assets',
  // One copy of each of these for the app and the shared client core (packages/client).
  resolve: { dedupe: ['react', 'react-dom', 'three', '@react-three/fiber', 'zustand', 'i18next', 'react-i18next'] },
  server: { port: 5173, host: true },
  preview: { port: 4173, host: true },
  build: { target: 'es2022', chunkSizeWarningLimit: 2000 },
});
