import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MatchResult, Track } from '../../shared/types';
import { ApiRequestError, fetchPlaylist, matchTracks } from './api';

const track: Track = { title: 'Faixa', artists: ['Artista'], durationMs: 180000 };

const playlistBody = {
  id: 'abc',
  name: 'Minha playlist',
  tracks: [track],
  possiblyTruncated: false,
};

const matchResult: MatchResult = {
  track,
  confidence: 0.9,
  candidates: [],
  resolvedBy: 'score',
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function htmlResponse(status = 200): Response {
  return new Response('<!DOCTYPE html><html><body>Erro</body></html>', {
    status,
    headers: { 'content-type': 'text/html' },
  });
}

describe('fetchPlaylist', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('envia POST com a URL no corpo e devolve a playlist validada', async () => {
    const fetchMock = vi.mocked(fetch);
    fetchMock.mockResolvedValue(jsonResponse(playlistBody));

    const result = await fetchPlaylist('https://open.spotify.com/playlist/abc');

    expect(result).toEqual(playlistBody);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe('/api/spotify/playlist');
    expect(init?.method).toBe('POST');
    expect(new Headers(init?.headers).get('content-type')).toBe('application/json');
    expect(JSON.parse(String(init?.body))).toEqual({ url: 'https://open.spotify.com/playlist/abc' });
  });

  it('repassa code e message do corpo de erro da API', async () => {
    vi.mocked(fetch).mockResolvedValue(
      jsonResponse({ error: { code: 'not_found', message: 'Playlist não encontrada.' } }, 404),
    );

    const error = await fetchPlaylist('https://open.spotify.com/playlist/x').catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ApiRequestError);
    expect(error).toMatchObject({ name: 'ApiRequestError', code: 'not_found', message: 'Playlist não encontrada.' });
  });

  it('trata rede fora como upstream_unavailable', async () => {
    vi.mocked(fetch).mockRejectedValue(new TypeError('Failed to fetch'));

    const error = await fetchPlaylist('https://open.spotify.com/playlist/x').catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ApiRequestError);
    expect(error).toMatchObject({
      code: 'upstream_unavailable',
      message: 'Não foi possível falar com o servidor. Verifique sua conexão e tente de novo.',
    });
  });

  it('trata resposta HTML como internal', async () => {
    vi.mocked(fetch).mockResolvedValue(htmlResponse());

    const error = await fetchPlaylist('https://open.spotify.com/playlist/x').catch((e: unknown) => e);

    expect(error).toMatchObject({
      code: 'internal',
      message: 'O servidor respondeu de um jeito inesperado. Tente de novo em instantes.',
    });
  });

  it('trata JSON fora do schema de sucesso como internal', async () => {
    vi.mocked(fetch).mockResolvedValue(jsonResponse({ id: 'abc' }));

    const error = await fetchPlaylist('https://open.spotify.com/playlist/x').catch((e: unknown) => e);

    expect(error).toMatchObject({ code: 'internal' });
  });

  it('trata erro não-ok com JSON fora do formato de erro como internal', async () => {
    vi.mocked(fetch).mockResolvedValue(jsonResponse({ algo: 'estranho' }, 500));

    const error = await fetchPlaylist('https://open.spotify.com/playlist/x').catch((e: unknown) => e);

    expect(error).toMatchObject({ code: 'internal' });
  });

  it('relança o erro de abort sem embrulhar', async () => {
    const controller = new AbortController();
    const abortError = new DOMException('Aborted', 'AbortError');
    vi.mocked(fetch).mockImplementation(() => {
      controller.abort();
      return Promise.reject(abortError);
    });

    const error = await fetchPlaylist('https://open.spotify.com/playlist/x', controller.signal).catch(
      (e: unknown) => e,
    );

    expect(error).toBe(abortError);
  });
});

describe('matchTracks', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('envia POST com as faixas no corpo e devolve results', async () => {
    const fetchMock = vi.mocked(fetch);
    fetchMock.mockResolvedValue(jsonResponse({ results: [matchResult] }));

    const results = await matchTracks([track]);

    expect(results).toEqual([matchResult]);
    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe('/api/match');
    expect(init?.method).toBe('POST');
    expect(JSON.parse(String(init?.body))).toEqual({ tracks: [track] });
  });

  it('repassa code e message de erro da API', async () => {
    vi.mocked(fetch).mockResolvedValue(
      jsonResponse({ error: { code: 'upstream_blocked', message: 'O YouTube Music recusou as buscas.' } }, 502),
    );

    const error = await matchTracks([track]).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ApiRequestError);
    expect(error).toMatchObject({ code: 'upstream_blocked', message: 'O YouTube Music recusou as buscas.' });
  });

  it('trata rede fora como upstream_unavailable', async () => {
    vi.mocked(fetch).mockRejectedValue(new TypeError('Failed to fetch'));

    const error = await matchTracks([track]).catch((e: unknown) => e);

    expect(error).toMatchObject({ code: 'upstream_unavailable' });
  });

  it('trata resposta HTML como internal', async () => {
    vi.mocked(fetch).mockResolvedValue(htmlResponse(502));

    const error = await matchTracks([track]).catch((e: unknown) => e);

    expect(error).toMatchObject({ code: 'internal' });
  });

  it('trata JSON fora do schema de sucesso como internal', async () => {
    vi.mocked(fetch).mockResolvedValue(jsonResponse({ results: [{ track: 'errado' }] }));

    const error = await matchTracks([track]).catch((e: unknown) => e);

    expect(error).toMatchObject({ code: 'internal' });
  });

  it('relança o erro de abort sem embrulhar', async () => {
    const controller = new AbortController();
    const abortError = new DOMException('Aborted', 'AbortError');
    vi.mocked(fetch).mockImplementation(() => {
      controller.abort();
      return Promise.reject(abortError);
    });

    const error = await matchTracks([track], controller.signal).catch((e: unknown) => e);

    expect(error).toBe(abortError);
  });

  it('relança o erro de abort quando a leitura do corpo é abortada', async () => {
    const controller = new AbortController();
    const abortError = new DOMException('Aborted', 'AbortError');
    const body = new ReadableStream<Uint8Array>({
      pull() {
        controller.abort();
        return Promise.reject(abortError);
      },
    });
    vi.mocked(fetch).mockResolvedValue(new Response(body, { status: 200 }));

    const error = await matchTracks([track], controller.signal).catch((e: unknown) => e);

    expect(error).toBe(abortError);
  });
});
