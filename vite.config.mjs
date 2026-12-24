import { defineConfig } from 'vite';
import { attach } from './api/relay.js';
// Lokaal draait hetzelfde doorgeefluik mee als op Vercel.
const relay = { name: 'relay', configureServer: s => { if (s.httpServer) attach(s.httpServer); }, configurePreviewServer: s => attach(s.httpServer) };
export default defineConfig({ plugins: [relay], build: { chunkSizeWarningLimit: 1200 } });
