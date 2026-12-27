import { globSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { API_ROUTES, createApp } from './app.js';

let root: string;
let distDir: string;

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'spotube-'));
  distDir = join(root, 'dist');
  mkdirSync(join(distDir, 'assets'), { recursive: true });
  // O index.html real garante que a meta trocada pelo servidor continua existindo.
  writeFileSync(join(distDir, 'index.html'), readFileSync('index.html', 'utf8'));
  writeFileSync(join(distDir, 'favicon.svg'), '<svg/>');
  writeFileSync(join(distDir, 'assets/index-abc.js'), 'console.log(1)');
  writeFileSync(join(root, 'segredo.txt'), 'segredo');
});

afterAll(() => rmSync(root, { recursive: true }));

describe('rotas de api/', () => {
  it('registra todos os arquivos de api/', () => {
    const files = globSync('api/**/*.ts')
      .filter((file) => !file.endsWith('.test.ts') && !file.includes('/_'))
      .map((file) => `/${file.replace(/\.ts$/, '')}`);
    expect(Object.keys(API_ROUTES).sort()).toEqual(files.sort());
  });

  it('executa a function', async () => {
    const res = await createApp({ distDir }).request('/api/health');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
  });

  it('repassa o corpo para a function', async () => {
    const res = await createApp({ distDir }).request('/api/spotify/playlist', {
      method: 'POST',
      body: JSON.stringify({ url: 'https://example.com' }),
    });
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ error: { code: 'invalid_url' } });
  });

  it('responde 405, 404 e 413', async () => {
    const app = createApp({ distDir });
    expect((await app.request('/api/match')).status).toBe(405);
    expect((await app.request('/api/nada')).status).toBe(404);
    const body = 'x'.repeat(600 * 1024);
    expect((await app.request('/api/match', { method: 'POST', body })).status).toBe(413);
  });
});

describe('front', () => {
  it.each(['/', '/index.html'])('%s traz o Client ID e não fica em cache', async (path) => {
    const res = await createApp({ distDir, googleClientId: 'meu-id' }).request(path);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/html');
    expect(res.headers.get('cache-control')).toBe('no-cache');
    expect(res.headers.get('cross-origin-opener-policy')).toBeNull();
    expect(await res.text()).toContain('<meta name="google-client-id" content="meu-id" />');
  });

  it('só guarda em cache longo os arquivos com hash', async () => {
    const app = createApp({ distDir });
    const asset = await app.request('/assets/index-abc.js');
    expect(asset.headers.get('content-type')).toContain('javascript');
    expect(asset.headers.get('cache-control')).toContain('immutable');
    expect(await asset.text()).toBe('console.log(1)');
    const icon = await app.request('/favicon.svg');
    expect(icon.headers.get('cache-control')).toBe('no-cache');
    await icon.text();
  });

  it.each(['/nada', '/../segredo.txt', '/%2e%2e/segredo.txt', '/..%2fsegredo.txt'])('%s dá 404', async (path) => {
    expect((await createApp({ distDir }).request(path)).status).toBe(404);
  });
});

describe('senha', () => {
  const auth = { username: 'ana', password: 'certa' };
  const basic = (user: string, password: string) => ({ authorization: `Basic ${btoa(`${user}:${password}`)}` });

  it.each(['/', '/assets/index-abc.js', '/api/match', '/api/nada'])('protege %s', async (path) => {
    const app = createApp({ distDir, auth });
    const res = await app.request(path);
    expect(res.status).toBe(401);
    expect(res.headers.get('www-authenticate')).toContain('Basic');
    expect((await app.request(path, { headers: basic('ana', 'errada') })).status).toBe(401);
  });

  it('libera com a senha certa', async () => {
    const res = await createApp({ distDir, auth }).request('/', { headers: basic('ana', 'certa') });
    expect(res.status).toBe(200);
  });

  it('não pede senha no healthcheck', async () => {
    expect((await createApp({ distDir, auth }).request('/api/health')).status).toBe(200);
  });
});
