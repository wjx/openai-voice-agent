import { defineConfig } from 'vite';

// The client is a plain Vite app. During dev it proxies the `/ws` WebSocket
// to the Fastify server so the browser only ever talks to one origin.
export default defineConfig({
  root: 'client',
  server: {
    // The browser-facing port — open http://localhost:3000.
    port: 3000,
    strictPort: true,
    // Allow access through a proxy/tunnel domain (Vite blocks unknown Hosts by
    // default). Add other domains here, or set `allowedHosts: true` to allow all.
    allowedHosts: ['dev.fujirockfans.club'],
    proxy: {
      '/ws': {
        // Internal Fastify backend (see server/index.ts).
        target: 'ws://localhost:3001',
        ws: true,
      },
    },
  },
});
