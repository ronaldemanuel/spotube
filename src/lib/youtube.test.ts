import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';
import { YouTubeError } from './job-types';
import type { PlaylistDraft, YouTubeErrorKind } from './job-types';
import { createYouTubeClient } from './youtube';

const draft: PlaylistDraft = { title: 'Minha playlist', description: 'Importada', privacy: 'unlisted' };

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function googleError(status: number, reasons: string[]): Response {
  return jsonResponse(
    {
      error: {
        code: status,
        message: 'mensagem do Google',
        errors: reasons.map((reason) => ({ reason })),
      },
    },
    status,
  );
}

function mockFetch(...responses: Response[]): Mock<typeof fetch> {
  const fetchFn = vi.fn<typeof fetch>();
  for (const response of responses) fetchFn.mockResolvedValueOnce(response);
  return fetchFn;
}

function callAt(fetchFn: Mock<typeof fetch>, index: number): { url: URL; init: RequestInit } {
  const call = fetchFn.mock.calls[index];
  if (!call) throw new Error(`Chamada ${index} não aconteceu`);
  const [input, init] = call;
  return { url: new URL(String(input)), init: init ?? {} };
}

async function errorOf(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    () => {
      throw new Error('a promessa deveria rejeitar');
    },
    (error: unknown) => error,
  );
}

async function expectKind(promise: Promise<unknown>, kind: YouTubeErrorKind): Promise<void> {
  const error = await errorOf(promise);
  expect(error).toBeInstanceOf(YouTubeError);
  expect(error instanceof YouTubeError ? error.kind : undefined).toBe(kind);
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('createPlaylist', () => {
  it('envia POST com URL, headers e body exatos e devolve o id', async () => {
    const fetchFn = mockFetch(jsonResponse({ id: 'PL123' }));
    const client = createYouTubeClient(fetchFn);

    const id = await client.createPlaylist('token-abc', draft);

    expect(id).toBe('PL123');
    expect(fetchFn).toHaveBeenCalledTimes(1);
    const { url, init } = callAt(fetchFn, 0);
    expect(url.origin + url.pathname).toBe('https://www.googleapis.com/youtube/v3/playlists');
    expect(url.searchParams.get('part')).toBe('snippet,status');
    expect(init.method).toBe('POST');
    expect(new Headers(init.headers).get('Authorization')).toBe('Bearer token-abc');
    expect(new Headers(init.headers).get('Content-Type')).toBe('application/json');
    expect(JSON.parse(String(init.body))).toEqual({
      snippet: { title: 'Minha playlist', description: 'Importada' },
      status: { privacyStatus: 'unlisted' },
    });
  });

  it('resposta 2xx sem id válido vira other', async () => {
    const client = createYouTubeClient(mockFetch(jsonResponse({ outra: 'coisa' })));
    await expectKind(client.createPlaylist('t', draft), 'other');
  });
});

describe('insertItem', () => {
  it('envia POST com URL, headers e body exatos', async () => {
    const fetchFn = mockFetch(jsonResponse({ id: 'item1' }));
    const client = createYouTubeClient(fetchFn);

    await client.insertItem('token-abc', 'PL123', 'vid9');

    const { url, init } = callAt(fetchFn, 0);
    expect(url.origin + url.pathname).toBe('https://www.googleapis.com/youtube/v3/playlistItems');
    expect(url.searchParams.get('part')).toBe('snippet');
    expect(init.method).toBe('POST');
    expect(new Headers(init.headers).get('Authorization')).toBe('Bearer token-abc');
    expect(new Headers(init.headers).get('Content-Type')).toBe('application/json');
    expect(JSON.parse(String(init.body))).toEqual({
      snippet: { playlistId: 'PL123', resourceId: { kind: 'youtube#video', videoId: 'vid9' } },
    });
  });

  it('resposta 2xx sem id válido vira other', async () => {
    const client = createYouTubeClient(mockFetch(jsonResponse({ id: 42 })));
    await expectKind(client.insertItem('t', 'PL1', 'v1'), 'other');
  });
});

describe('listVideoIds', () => {
  it('pagina até não haver nextPageToken e devolve os ids em ordem', async () => {
    const fetchFn = mockFetch(
      jsonResponse({
        items: [{ contentDetails: { videoId: 'a' } }, { contentDetails: { videoId: 'b' } }],
        nextPageToken: 'PAGINA2',
      }),
      jsonResponse({ items: [{ contentDetails: { videoId: 'c' } }] }),
    );
    const client = createYouTubeClient(fetchFn);

    const ids = await client.listVideoIds('token-abc', 'PL123');

    expect(ids).toEqual(['a', 'b', 'c']);
    expect(fetchFn).toHaveBeenCalledTimes(2);

    const first = callAt(fetchFn, 0);
    expect(first.url.origin + first.url.pathname).toBe(
      'https://www.googleapis.com/youtube/v3/playlistItems',
    );
    expect(first.url.searchParams.get('part')).toBe('contentDetails');
    expect(first.url.searchParams.get('playlistId')).toBe('PL123');
    expect(first.url.searchParams.get('maxResults')).toBe('50');
    expect(first.url.searchParams.has('pageToken')).toBe(false);
    expect(first.init.method).toBe('GET');
    expect(new Headers(first.init.headers).get('Authorization')).toBe('Bearer token-abc');

    const second = callAt(fetchFn, 1);
    expect(second.url.searchParams.get('pageToken')).toBe('PAGINA2');
    expect(second.url.searchParams.get('part')).toBe('contentDetails');
    expect(second.url.searchParams.get('playlistId')).toBe('PL123');
    expect(second.url.searchParams.get('maxResults')).toBe('50');
  });

  it('playlist vazia devolve lista vazia', async () => {
    const client = createYouTubeClient(mockFetch(jsonResponse({ items: [] })));
    await expect(client.listVideoIds('t', 'PL1')).resolves.toEqual([]);
  });

  it('resposta 2xx com formato errado vira other', async () => {
    const client = createYouTubeClient(mockFetch(jsonResponse({ items: [{ sem: 'contentDetails' }] })));
    await expectKind(client.listVideoIds('t', 'PL1'), 'other');
  });
});

describe('mapeamento de erros pelo motivo (reason)', () => {
  it.each<[string, number, YouTubeErrorKind]>([
    ['quotaExceeded', 403, 'quota'],
    ['dailyLimitExceeded', 403, 'quota'],
    ['rateLimitExceeded', 403, 'transient'],
    ['userRateLimitExceeded', 403, 'transient'],
    ['youtubeSignupRequired', 401, 'no_channel'],
    ['channelNotFound', 404, 'no_channel'],
    ['videoNotFound', 404, 'video_unavailable'],
    ['videoNotAllowed', 403, 'video_unavailable'],
    ['videoForbidden', 403, 'video_unavailable'],
    ['videoUnavailable', 400, 'video_unavailable'],
    ['videoPrivate', 403, 'video_unavailable'],
    ['playlistNotFound', 404, 'playlist_not_found'],
  ])('reason %s com status %i vira %s', async (reason, status, kind) => {
    const client = createYouTubeClient(mockFetch(googleError(status, [reason])));
    await expectKind(client.createPlaylist('t', draft), kind);
  });

  it('reason conhecido decide mesmo quando o status sugeriria outro kind', async () => {
    const client = createYouTubeClient(mockFetch(googleError(401, ['quotaExceeded'])));
    await expectKind(client.createPlaylist('t', draft), 'quota');
  });

  it('o primeiro reason conhecido vence, mesmo que haja reasons desconhecidos antes', async () => {
    const client = createYouTubeClient(mockFetch(googleError(403, ['algoNovo', 'quotaExceeded'])));
    await expectKind(client.createPlaylist('t', draft), 'quota');
  });
});

describe('mapeamento de erros pelo status (sem reason conhecido)', () => {
  it('401 sem reason conhecido vira unauthorized', async () => {
    const client = createYouTubeClient(mockFetch(googleError(401, ['motivoDesconhecido'])));
    await expectKind(client.createPlaylist('t', draft), 'unauthorized');
  });

  it('401 sem corpo de erro vira unauthorized', async () => {
    const client = createYouTubeClient(mockFetch(new Response('', { status: 401 })));
    await expectKind(client.createPlaylist('t', draft), 'unauthorized');
  });

  it.each([409, 429, 500, 503])('status %i vira transient', async (status) => {
    const client = createYouTubeClient(mockFetch(googleError(status, [])));
    await expectKind(client.createPlaylist('t', draft), 'transient');
  });

  it('503 com corpo HTML não-JSON vira transient', async () => {
    const html = new Response('<html><body>Service Unavailable</body></html>', {
      status: 503,
      headers: { 'Content-Type': 'text/html' },
    });
    const client = createYouTubeClient(mockFetch(html));
    await expectKind(client.createPlaylist('t', draft), 'transient');
  });

  it('400 com reason desconhecido vira other e inclui status e mensagem do Google', async () => {
    const client = createYouTubeClient(
      mockFetch(
        jsonResponse(
          {
            error: {
              code: 400,
              message: 'YouTube Data API has not been used in project',
              errors: [{ reason: 'invalid' }],
            },
          },
          400,
        ),
      ),
    );

    const error = await errorOf(client.createPlaylist('t', draft));

    expect(error).toBeInstanceOf(YouTubeError);
    expect(error instanceof YouTubeError ? error.kind : undefined).toBe('other');
    expect(error instanceof Error ? error.message : '').toContain('400');
    expect(error instanceof Error ? error.message : '').toContain(
      'YouTube Data API has not been used in project',
    );
  });

  it('other sem corpo ainda informa o status', async () => {
    const client = createYouTubeClient(mockFetch(new Response('nada', { status: 418 })));

    const error = await errorOf(client.insertItem('t', 'PL1', 'v1'));

    expect(error instanceof YouTubeError ? error.kind : undefined).toBe('other');
    expect(error instanceof Error ? error.message : '').toContain('418');
  });
});

describe('falhas de rede e de corpo ilegível', () => {
  it('fetch que rejeita vira transient', async () => {
    const fetchFn = vi.fn<typeof fetch>().mockRejectedValueOnce(new TypeError('fetch failed'));
    const client = createYouTubeClient(fetchFn);
    await expectKind(client.createPlaylist('t', draft), 'transient');
  });

  it('2xx cujo corpo não é JSON vira transient', async () => {
    const client = createYouTubeClient(mockFetch(new Response('isto não é json', { status: 200 })));
    await expectKind(client.listVideoIds('t', 'PL1'), 'transient');
  });
});

describe('fetch padrão', () => {
  it('usa o fetch global quando nenhum fetchFn é passado', async () => {
    const globalFetch = vi.fn<typeof fetch>().mockResolvedValue(jsonResponse({ id: 'PL999' }));
    vi.stubGlobal('fetch', globalFetch);

    const client = createYouTubeClient();
    const id = await client.createPlaylist('t', draft);

    expect(id).toBe('PL999');
    expect(globalFetch).toHaveBeenCalledTimes(1);
  });
});
