import { fileURLToPath } from 'node:url';
import { serve } from '@hono/node-server';
import { createApp } from './app.js';
import { readServerConfig, type ServerConfig } from './config.js';

function loadConfig(): ServerConfig {
  try {
    return readServerConfig(process.env);
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  }
}

const { port, ...options } = loadConfig();
// `server/` e `dist-server/` ficam no mesmo nível de `dist/`.
const app = createApp({ ...options, distDir: fileURLToPath(new URL('../dist', import.meta.url)) });

const server = serve({ fetch: app.fetch, port }, () => {
  console.log(`Spotube na porta ${port} (senha ${options.auth ? 'ligada' : 'desligada'})`);
  if (!options.googleClientId) console.warn('GOOGLE_CLIENT_ID não definido: não será possível criar playlists.');
});

function shutdown(): void {
  server.close(() => process.exit(0));
  // Conexões abertas não podem segurar o encerramento até o Docker matar o processo.
  setTimeout(() => process.exit(0), 3_000).unref();
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
