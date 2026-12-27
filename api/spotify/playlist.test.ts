import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ApiErrorCode } from '../../shared/api.js';
import { apiErrorSchema, playlistResponseSchema } from '../../shared/api.js';
import { POST } from './playlist.js';

function fixture(nome: string): string {
  return readFileSync(new URL(`../../tests/fixtures/${nome}`, import.meta.url), 'utf8');
}

const PLAYLIST_URL = 'https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M';
const EMBED_URL = 'https://open.spotify.com/embed/playlist/37i9dQZF1DXcBWIGoYBM5M';

function requisicao(corpo: unknown): Request {
  return new Request('http://localhost/api/spotify/playlist', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: typeof corpo === 'string' ? corpo : JSON.stringify(corpo),
  });
}

async function esperarErro(response: Response, status: number, code: ApiErrorCode): Promise<string> {
  expect(response.status).toBe(status);
  const parsed = apiErrorSchema.parse(await response.json());
  expect(parsed.error.code).toBe(code);
  return parsed.error.message;
}

function fetchComHtml(html: string, status = 200): ReturnType<typeof vi.fn> {
  return vi.fn(() => Promise.resolve(new Response(html, { status })));
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('POST /api/spotify/playlist', () => {
  it('retorna a playlist com 200 e chama o embed com URL, user-agent e signal', async () => {
    const fetchMock = fetchComHtml(fixture('spotify-embed-playlist.html'));
    vi.stubGlobal('fetch', fetchMock);

    const response = await POST(requisicao({ url: PLAYLIST_URL }));

    expect(response.status).toBe(200);
    const corpo = playlistResponseSchema.parse(await response.json());
    expect(corpo.id).toBe('37i9dQZF1DXcBWIGoYBM5M');
    expect(corpo.tracks).toHaveLength(10);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(EMBED_URL);
    const headers = new Headers(init.headers);
    expect(headers.get('user-agent')).toBeTruthy();
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it('marca possiblyTruncated quando a playlist tem 100 faixas', async () => {
    vi.stubGlobal('fetch', fetchComHtml(fixture('spotify-embed-100-tracks.html')));

    const response = await POST(requisicao({ url: PLAYLIST_URL }));

    expect(response.status).toBe(200);
    const corpo = playlistResponseSchema.parse(await response.json());
    expect(corpo.tracks).toHaveLength(100);
    expect(corpo.possiblyTruncated).toBe(true);
  });

  it('responde bad_request quando o body não é JSON', async () => {
    const fetchMock = fetchComHtml('');
    vi.stubGlobal('fetch', fetchMock);

    const response = await POST(requisicao('isto não é json'));

    await esperarErro(response, 400, 'bad_request');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('responde bad_request quando o body não tem url', async () => {
    const fetchMock = fetchComHtml('');
    vi.stubGlobal('fetch', fetchMock);

    const response = await POST(requisicao({ outro: 'campo' }));

    await esperarErro(response, 400, 'bad_request');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('responde bad_request quando a url é vazia', async () => {
    const fetchMock = fetchComHtml('');
    vi.stubGlobal('fetch', fetchMock);

    const response = await POST(requisicao({ url: '' }));

    await esperarErro(response, 400, 'bad_request');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('responde invalid_url para link de álbum sem chamar o Spotify', async () => {
    const fetchMock = fetchComHtml('');
    vi.stubGlobal('fetch', fetchMock);

    const response = await POST(requisicao({ url: 'https://open.spotify.com/album/4aawyAB9vmqN3uQ7FjRGTy' }));

    const mensagem = await esperarErro(response, 400, 'invalid_url');
    expect(mensagem).toContain('https://open.spotify.com/playlist/');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('responde not_found com mensagem pedindo para tornar a playlist pública quando o embed diz 404', async () => {
    vi.stubGlobal('fetch', fetchComHtml(fixture('spotify-embed-not-found.html')));

    const response = await POST(requisicao({ url: PLAYLIST_URL }));

    const mensagem = await esperarErro(response, 404, 'not_found');
    expect(mensagem).toContain('pública');
  });

  it('responde not_found quando o HTTP é 404', async () => {
    vi.stubGlobal('fetch', fetchComHtml('', 404));

    const response = await POST(requisicao({ url: PLAYLIST_URL }));

    const mensagem = await esperarErro(response, 404, 'not_found');
    expect(mensagem).toContain('pública');
  });

  it.each([403, 429])('responde upstream_blocked quando o HTTP é %s', async (status) => {
    vi.stubGlobal('fetch', fetchComHtml('', status));

    const response = await POST(requisicao({ url: PLAYLIST_URL }));

    await esperarErro(response, 502, 'upstream_blocked');
  });

  it('responde upstream_unavailable quando o HTTP é 500', async () => {
    vi.stubGlobal('fetch', fetchComHtml('', 500));

    const response = await POST(requisicao({ url: PLAYLIST_URL }));

    await esperarErro(response, 502, 'upstream_unavailable');
  });

  it('responde upstream_unavailable quando o fetch rejeita com TypeError', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new TypeError('fetch failed'))));

    const response = await POST(requisicao({ url: PLAYLIST_URL }));

    await esperarErro(response, 502, 'upstream_unavailable');
  });

  it('responde upstream_unavailable quando o fetch estoura o timeout (DOMException TimeoutError)', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new DOMException('The operation timed out.', 'TimeoutError'))),
    );

    const response = await POST(requisicao({ url: PLAYLIST_URL }));

    await esperarErro(response, 502, 'upstream_unavailable');
  });

  it('responde upstream_unavailable quando a leitura do corpo falha', async () => {
    const respostaComCorpoQuebrado = new Response('', { status: 200 });
    vi.spyOn(respostaComCorpoQuebrado, 'text').mockRejectedValue(new DOMException('timeout', 'TimeoutError'));
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(respostaComCorpoQuebrado)));

    const response = await POST(requisicao({ url: PLAYLIST_URL }));

    await esperarErro(response, 502, 'upstream_unavailable');
  });

  it('responde upstream_changed quando o HTML não tem __NEXT_DATA__', async () => {
    vi.stubGlobal('fetch', fetchComHtml('<!DOCTYPE html><html><body>nada aqui</body></html>'));

    const response = await POST(requisicao({ url: PLAYLIST_URL }));

    await esperarErro(response, 502, 'upstream_changed');
  });
});
