import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';
import { basicAuth } from 'hono/basic-auth';
import { bodyLimit } from 'hono/body-limit';
import * as health from '../api/health.js';
import * as match from '../api/match.js';
import * as spotifyPlaylist from '../api/spotify/playlist.js';
import type { ServerConfig } from './config.js';

type Handler = (request: Request) => Response | Promise<Response>;

const HEALTH_PATH = '/api/health';

/** Toda rota nova em `api/` precisa entrar aqui (há um teste que confere). */
export const API_ROUTES: Readonly<Record<string, Readonly<Record<string, Handler>>>> = {
  [HEALTH_PATH]: health,
  '/api/match': match,
  '/api/spotify/playlist': spotifyPlaylist,
};

/** Folga sobre o maior corpo válido: um lote de 5 faixas com todos os campos no limite. */
const MAX_BODY_BYTES = 512 * 1024;

const CLIENT_ID_META = '<meta name="google-client-id" content="" />';

function renderIndexHtml(distDir: string, googleClientId: string | undefined): string {
  const html = readFileSync(join(distDir, 'index.html'), 'utf8');
  if (googleClientId === undefined) return html;
  if (!html.includes(CLIENT_ID_META)) throw new Error('index.html sem a meta google-client-id.');
  return html.replace(CLIENT_ID_META, () => `<meta name="google-client-id" content="${googleClientId}" />`);
}

export type AppOptions = Omit<ServerConfig, 'port'> & { distDir: string };

/**
 * Servidor de produção: arquivos do front e rotas de `api/` na mesma origem.
 * Não enviar `Cross-Origin-Opener-Policy: same-origin`: isso quebra o popup de login do Google.
 */
export function createApp({ distDir, googleClientId, auth }: AppOptions): Hono {
  const indexHtml = renderIndexHtml(distDir, googleClientId);
  const app = new Hono();

  if (auth) {
    const requireAuth = basicAuth({ ...auth, realm: 'Spotube' });
    // O healthcheck do container não tem como mandar a senha.
    app.use((c, next) => (c.req.path === HEALTH_PATH ? next() : requireAuth(c, next)));
  }

  app.use('/api/*', bodyLimit({ maxSize: MAX_BODY_BYTES }));
  for (const [path, handlers] of Object.entries(API_ROUTES)) {
    app.all(path, (c) => {
      const handler = Object.hasOwn(handlers, c.req.method) ? handlers[c.req.method] : undefined;
      return handler ? handler(c.req.raw) : c.text('Método não permitido', 405);
    });
  }
  app.all('/api/*', (c) => c.text('Rota não encontrada', 404));

  for (const path of ['/', '/index.html']) {
    app.get(path, (c) => c.html(indexHtml, 200, { 'cache-control': 'no-cache' }));
  }
  app.use(
    serveStatic({
      root: distDir,
      onFound: (_path, c) => {
        // Só `/assets` tem hash no nome do arquivo.
        const hashed = c.req.path.startsWith('/assets/');
        c.header('cache-control', hashed ? 'public, max-age=31536000, immutable' : 'no-cache');
      },
    }),
  );
  app.notFound((c) => c.text('Página não encontrada', 404));

  return app;
}
