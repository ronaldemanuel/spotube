import { afterEach, describe, expect, it, vi } from 'vitest';
import type { RawCandidate } from '../../shared/types.js';
import { MusicSearchError, createYtMusicSearcher, type YtMusicSession } from './ytmusic.js';

type SearchFn = YtMusicSession['music']['search'];

function sessionWith(search: SearchFn): YtMusicSession {
  return { music: { search } };
}

function emptySession(): YtMusicSession {
  return sessionWith(async () => ({}));
}

function items(count: number): { id: string; title: string }[] {
  return Array.from({ length: count }, (_, index) => ({ id: `a${index}`, title: 'T' }));
}

async function captureError(promise: Promise<unknown>): Promise<MusicSearchError> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof MusicSearchError) return error;
    throw error;
  }
  throw new Error('esperava um erro');
}

async function codeOfSearchFailing(error: unknown): Promise<string> {
  const searcher = createYtMusicSearcher({
    createSession: async () => sessionWith(() => Promise.reject(error)),
  });
  return (await captureError(searcher.search('q', 'song'))).code;
}

afterEach(() => {
  vi.useRealTimers();
});

describe('createYtMusicSearcher: busca', () => {
  it('song usa r.songs e passa { type: "song" }', async () => {
    const search = vi.fn<SearchFn>(async () => ({ songs: { contents: items(1) } }));
    const searcher = createYtMusicSearcher({ createSession: async () => sessionWith(search) });

    const result: RawCandidate[] = await searcher.search('Hello', 'song');

    expect(search).toHaveBeenCalledWith('Hello', { type: 'song' });
    expect(result).toEqual([expect.objectContaining({ videoId: 'a0', title: 'T', kind: 'song' })]);
  });

  it('video usa r.videos e passa { type: "video" }', async () => {
    const search = vi.fn<SearchFn>(async () => ({
      songs: { contents: items(3) },
      videos: { contents: items(2) },
    }));
    const searcher = createYtMusicSearcher({ createSession: async () => sessionWith(search) });

    const result = await searcher.search('Hello', 'video');

    expect(search).toHaveBeenCalledWith('Hello', { type: 'video' });
    expect(result).toHaveLength(2);
  });

  it('resultado sem songs/contents → []', async () => {
    const searcher = createYtMusicSearcher({
      createSession: async () => sessionWith(async () => ({ songs: {} })),
    });

    await expect(searcher.search('q', 'song')).resolves.toEqual([]);
  });

  it('devolve no máximo 10 candidatos', async () => {
    const searcher = createYtMusicSearcher({
      createSession: async () =>
        sessionWith(async () => ({ songs: { contents: items(15) } })),
    });

    const result = await searcher.search('q', 'song');

    expect(result).toHaveLength(10);
  });
});

describe('createYtMusicSearcher: sessão', () => {
  it('não cria a sessão antes da primeira busca', async () => {
    const createSession = vi.fn(async () => emptySession());

    createYtMusicSearcher({ createSession });

    expect(createSession).not.toHaveBeenCalled();
  });

  it('buscas concorrentes compartilham uma única criação de sessão', async () => {
    const createSession = vi.fn(async () => emptySession());
    const searcher = createYtMusicSearcher({ createSession });

    await Promise.all([
      searcher.search('a', 'song'),
      searcher.search('b', 'song'),
      searcher.search('c', 'song'),
    ]);

    expect(createSession).toHaveBeenCalledTimes(1);
  });

  it('se a criação falha, a chamada seguinte cria a sessão de novo', async () => {
    let attempts = 0;
    const createSession = async (): Promise<YtMusicSession> => {
      attempts += 1;
      if (attempts === 1) throw new Error('falha de rede');
      return emptySession();
    };
    const searcher = createYtMusicSearcher({ createSession });

    await expect(searcher.search('q', 'song')).rejects.toBeInstanceOf(MusicSearchError);
    await expect(searcher.search('q', 'song')).resolves.toEqual([]);
    expect(attempts).toBe(2);
  });
});

describe('createYtMusicSearcher: erros', () => {
  it.each([
    ['status code 403', new Error('Request to https://example.test/search?x=1 failed with status code 403')],
    ['status code 429', new Error('Request to https://example.test failed with status code 429')],
    ['Failed to retrieve session data: 429', new Error('Failed to retrieve session data: 429')],
    ['Sign in to confirm you’re not a bot', new Error('Sign in to confirm you’re not a bot')],
    ['info com captcha', Object.assign(new Error('Erro na resposta'), { info: 'captcha required' })],
  ])('%s → upstream_blocked', async (_label, error) => {
    await expect(codeOfSearchFailing(error)).resolves.toBe('upstream_blocked');
  });

  it.each([
    ['status code 500', new Error('Request to https://example.test failed with status code 500')],
    ['fetch failed', new Error('fetch failed')],
    ['rejeição que não é Error', { motivo: 'desconhecido' }],
  ])('%s → upstream_unavailable', async (_label, error) => {
    await expect(codeOfSearchFailing(error)).resolves.toBe('upstream_unavailable');
  });

  it('guarda a causa original no erro', async () => {
    const original = new Error('fetch failed');
    const searcher = createYtMusicSearcher({
      createSession: async () => sessionWith(() => Promise.reject(original)),
    });

    const error = await captureError(searcher.search('q', 'song'));

    expect(error.cause).toBe(original);
    expect(error.message).toBe('Não foi possível buscar no YouTube Music.');
  });
});

describe('createYtMusicSearcher: timeout', () => {
  it('busca que nunca resolve → upstream_unavailable após 10 segundos', async () => {
    vi.useFakeTimers();
    const searcher = createYtMusicSearcher({
      createSession: async () => sessionWith(() => new Promise(() => {})),
    });

    const pending = expect(searcher.search('q', 'song')).rejects.toMatchObject({
      code: 'upstream_unavailable',
    });
    await vi.advanceTimersByTimeAsync(10_000);

    await pending;
  });

  it('após uma busca bem-sucedida não sobra timer pendente', async () => {
    vi.useFakeTimers();
    const searcher = createYtMusicSearcher({ createSession: async () => emptySession() });

    await searcher.search('q', 'song');

    expect(vi.getTimerCount()).toBe(0);
  });
});
