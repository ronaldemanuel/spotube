import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createServer, type ViteDevServer } from 'vite';
import { apiPlugin, resolveApiFile } from './vite-api-plugin.js';

describe('resolveApiFile', () => {
  it.each([
    ['/api/health', '/api/health.ts'],
    ['/api/spotify/playlist?x=1', '/api/spotify/playlist.ts'],
    ['/api/_lib/segredo', null],
    ['/api/health.test', null],
    ['/api/../package', null],
    ['/api', null],
  ])('%s → %s', (url, file) => {
    expect(resolveApiFile(url)).toBe(file);
  });
});

describe('apiPlugin', () => {
  let server: ViteDevServer;
  let base: string;

  beforeAll(async () => {
    server = await createServer({
      configFile: false,
      logLevel: 'silent',
      plugins: [apiPlugin()],
      server: { port: 0, host: '127.0.0.1', ws: false, watch: null },
      optimizeDeps: { noDiscovery: true },
    });
    await server.listen();
    const address = server.httpServer?.address();
    if (!address || typeof address === 'string') throw new Error('Servidor sem porta');
    base = `http://127.0.0.1:${address.port}`;
  });

  afterAll(() => server.close());

  it('executa a function', async () => {
    const res = await fetch(`${base}/api/health`);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
  });

  it('responde 405 para método não exportado', async () => {
    const res = await fetch(`${base}/api/health`, { method: 'POST', body: '{}' });
    expect(res.status).toBe(405);
  });

  it('responde 404 para rota inexistente', async () => {
    expect((await fetch(`${base}/api/nada`)).status).toBe(404);
  });
});
