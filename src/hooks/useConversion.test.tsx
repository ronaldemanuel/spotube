import { StrictMode, type ReactNode } from 'react';
import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { PlaylistResponse } from '../../shared/api';
import type { MatchResult, Track } from '../../shared/types';
import { ApiRequestError } from '../lib/api';
import type { GoogleAuth, JobStorage, PlaylistDraft, PlaylistJob, YouTubeClient } from '../lib/job-types';
import { createJob } from '../lib/playlist-job';
import { useConversion, type ConversionDeps } from './useConversion';

type Deferred<T> = {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason: unknown) => void;
};

/** Promessa controlada à mão: o teste decide quando ela resolve ou rejeita. */
function deferred<T>(): Deferred<T> {
  let resolveFn: ((value: T) => void) | undefined;
  let rejectFn: ((reason: unknown) => void) | undefined;
  const promise = new Promise<T>((resolve, reject) => {
    resolveFn = resolve;
    rejectFn = reject;
  });
  return {
    promise,
    resolve: (value) => resolveFn?.(value),
    reject: (reason) => rejectFn?.(reason),
  };
}

function track(title: string): Track {
  return { title, artists: ['Artista'], durationMs: 180_000 };
}

/** Resultado com confiança alta (entra na playlist sem revisão). */
function goodResult(item: Track): MatchResult {
  return {
    track: item,
    best: { videoId: `vid-${item.title}`, title: item.title, artists: item.artists, kind: 'song', score: 0.95 },
    confidence: 0.95,
    candidates: [],
    resolvedBy: 'score',
  };
}

/** Resultado de uma faixa cuja busca falhou. */
function errorResult(item: Track): MatchResult {
  return { track: item, confidence: 0, candidates: [], resolvedBy: 'score', error: 'Busca falhou.' };
}

const draft: PlaylistDraft = { title: 'Minha playlist', description: '', privacy: 'private' };

function playlistWith(tracks: Track[]): PlaylistResponse {
  return { id: 'spotify-1', name: 'Playlist', tracks, possiblyTruncated: false };
}

type FakeDeps = ConversionDeps & {
  fetchPlaylist: ReturnType<typeof vi.fn<ConversionDeps['fetchPlaylist']>>;
  matchTracks: ReturnType<typeof vi.fn<ConversionDeps['matchTracks']>>;
  auth: GoogleAuth & {
    preload: ReturnType<typeof vi.fn<GoogleAuth['preload']>>;
    getToken: ReturnType<typeof vi.fn<GoogleAuth['getToken']>>;
  };
  youtube: YouTubeClient & {
    createPlaylist: ReturnType<typeof vi.fn<YouTubeClient['createPlaylist']>>;
    insertItem: ReturnType<typeof vi.fn<YouTubeClient['insertItem']>>;
    listVideoIds: ReturnType<typeof vi.fn<YouTubeClient['listVideoIds']>>;
  };
  storage: JobStorage & {
    load: ReturnType<typeof vi.fn<JobStorage['load']>>;
    save: ReturnType<typeof vi.fn<JobStorage['save']>>;
    clear: ReturnType<typeof vi.fn<JobStorage['clear']>>;
  };
};

/** Dependências falsas. `stored` é o job que o storage devolve até ser limpo ou sobrescrito. */
function makeDeps(options: { stored?: PlaylistJob | null; tracks?: Track[] } = {}): FakeDeps {
  const tracks = options.tracks ?? [track('A'), track('B')];
  let stored: PlaylistJob | null = options.stored ?? null;

  return {
    fetchPlaylist: vi.fn<ConversionDeps['fetchPlaylist']>(async () => playlistWith(tracks)),
    matchTracks: vi.fn<ConversionDeps['matchTracks']>(async (batch) => batch.map(goodResult)),
    auth: {
      preload: vi.fn<GoogleAuth['preload']>(async () => undefined),
      getToken: vi.fn<GoogleAuth['getToken']>(async () => 'token-1'),
      invalidate: vi.fn<GoogleAuth['invalidate']>(),
    },
    youtube: {
      createPlaylist: vi.fn<YouTubeClient['createPlaylist']>(async () => 'PL1'),
      insertItem: vi.fn<YouTubeClient['insertItem']>(async () => undefined),
      listVideoIds: vi.fn<YouTubeClient['listVideoIds']>(async () => []),
    },
    storage: {
      load: vi.fn<JobStorage['load']>(() => stored),
      save: vi.fn<JobStorage['save']>((job) => {
        stored = job;
      }),
      clear: vi.fn<JobStorage['clear']>(() => {
        stored = null;
      }),
    },
  };
}

/** Leva a conversão de input até review, com um link qualquer. */
async function reachReview(
  result: { current: ReturnType<typeof useConversion> },
  url = 'https://open.spotify.com/playlist/abc',
): Promise<void> {
  act(() => result.current.submit(url));
  await waitFor(() => expect(result.current.state.step).toBe('review'));
}

describe('useConversion', () => {
  it('leva submit até review com as faixas casadas', async () => {
    const deps = makeDeps();
    const { result } = renderHook(() => useConversion(deps));

    await reachReview(result);

    expect(deps.fetchPlaylist).toHaveBeenCalledWith('https://open.spotify.com/playlist/abc', expect.any(AbortSignal));
    expect(deps.matchTracks).toHaveBeenCalledTimes(1);
    expect(result.current.state).toMatchObject({ step: 'review', retrying: false });
    expect(result.current.lastUrl).toBe('https://open.spotify.com/playlist/abc');
    expect(deps.auth.preload).toHaveBeenCalled();
  });

  it('erro do fetch com ApiRequestError vira state.error com código e mensagem', async () => {
    const deps = makeDeps();
    deps.fetchPlaylist.mockRejectedValueOnce(new ApiRequestError('not_found', 'Playlist não encontrada.'));
    const { result } = renderHook(() => useConversion(deps));

    act(() => result.current.submit('https://open.spotify.com/playlist/x'));

    await waitFor(() =>
      expect(result.current.state).toEqual({
        step: 'input',
        error: { code: 'not_found', message: 'Playlist não encontrada.' },
      }),
    );
  });

  it('erro genérico do fetch vira mensagem padrão em português', async () => {
    const deps = makeDeps();
    deps.fetchPlaylist.mockRejectedValueOnce(new Error('falha de rede bruta'));
    const { result } = renderHook(() => useConversion(deps));

    act(() => result.current.submit('https://open.spotify.com/playlist/x'));

    await waitFor(() =>
      expect(result.current.state).toEqual({
        step: 'input',
        error: { message: 'Algo deu errado. Tente de novo.' },
      }),
    );
  });

  it('cancel durante matching ignora a resposta atrasada e mantém lastUrl', async () => {
    const deps = makeDeps();
    const pendingMatch = deferred<MatchResult[]>();
    deps.matchTracks.mockReturnValueOnce(pendingMatch.promise);
    const { result } = renderHook(() => useConversion(deps));
    const url = 'https://open.spotify.com/playlist/cancel';

    act(() => result.current.submit(url));
    await waitFor(() => expect(result.current.state.step).toBe('matching'));
    const signal = deps.matchTracks.mock.calls[0]?.[1];

    act(() => result.current.cancel());

    expect(result.current.state).toEqual({ step: 'input' });
    expect(result.current.lastUrl).toBe(url);
    expect(signal?.aborted).toBe(true);

    await act(async () => {
      pendingMatch.resolve([goodResult(track('A')), goodResult(track('B'))]);
      await pendingMatch.promise;
    });

    expect(result.current.state).toEqual({ step: 'input' });
  });

  it('desmontar aborta o signal da conversão em andamento', async () => {
    const deps = makeDeps();
    const pendingFetch = deferred<PlaylistResponse>();
    deps.fetchPlaylist.mockReturnValueOnce(pendingFetch.promise);
    const { result, unmount } = renderHook(() => useConversion(deps));

    act(() => result.current.submit('https://open.spotify.com/playlist/unmount'));
    const signal = deps.fetchPlaylist.mock.calls[0]?.[1];
    expect(signal?.aborted).toBe(false);

    unmount();

    expect(signal?.aborted).toBe(true);
    pendingFetch.resolve(playlistWith([track('A')]));
  });

  it('funciona com StrictMode: chega a review e o unmount ainda aborta', async () => {
    const deps = makeDeps();
    const wrapper = ({ children }: { children: ReactNode }) => <StrictMode>{children}</StrictMode>;
    const { result, unmount } = renderHook(() => useConversion(deps), { wrapper });

    await reachReview(result);
    expect(result.current.state.step).toBe('review');

    const pendingFetch = deferred<PlaylistResponse>();
    deps.fetchPlaylist.mockReturnValueOnce(pendingFetch.promise);
    act(() => result.current.reset());
    act(() => result.current.submit('https://open.spotify.com/playlist/strict'));
    const signal = deps.fetchPlaylist.mock.calls[1]?.[1];

    unmount();

    expect(signal?.aborted).toBe(true);
    pendingFetch.resolve(playlistWith([track('A')]));
  });

  it('retryErrors só envia as faixas com erro e substitui apenas elas', async () => {
    const deps = makeDeps({ tracks: [track('A'), track('B'), track('C')] });
    deps.matchTracks.mockImplementationOnce(async (batch) => [
      goodResult(batch[0] ?? track('A')),
      errorResult(batch[1] ?? track('B')),
      goodResult(batch[2] ?? track('C')),
    ]);
    const { result } = renderHook(() => useConversion(deps));
    await reachReview(result);

    const retry = deferred<MatchResult[]>();
    deps.matchTracks.mockReturnValueOnce(retry.promise);

    act(() => result.current.retryErrors());

    expect(result.current.state).toMatchObject({ step: 'review', retrying: true });
    const sent = deps.matchTracks.mock.calls[1]?.[0];
    expect(sent?.map((item) => item.title)).toEqual(['B']);

    await act(async () => {
      retry.resolve([goodResult(track('B'))]);
      await retry.promise;
    });

    expect(result.current.state).toMatchObject({ step: 'review', retrying: false });
    if (result.current.state.step !== 'review') throw new Error('esperava review');
    expect(result.current.state.results.map((r) => r.error)).toEqual([undefined, undefined, undefined]);
  });

  it('create chama auth.getToken/runJob e chega em done', async () => {
    const deps = makeDeps();
    const { result } = renderHook(() => useConversion(deps));
    await reachReview(result);

    act(() => result.current.create(draft));

    await waitFor(() => expect(result.current.state).toMatchObject({ step: 'done', outcome: { status: 'done' } }));
    expect(deps.auth.getToken).toHaveBeenCalled();
    expect(deps.youtube.createPlaylist).toHaveBeenCalledWith('token-1', draft);
    expect(deps.youtube.insertItem).toHaveBeenCalledTimes(2);
    expect(deps.storage.clear).toHaveBeenCalled();
    expect(result.current.savedJob).toBeNull();
  });

  it('create é ignorado enquanto retrying', async () => {
    const deps = makeDeps({ tracks: [track('A'), track('B')] });
    deps.matchTracks.mockImplementationOnce(async (batch) => [goodResult(batch[0] ?? track('A')), errorResult(batch[1] ?? track('B'))]);
    const { result } = renderHook(() => useConversion(deps));
    await reachReview(result);

    deps.matchTracks.mockReturnValueOnce(deferred<MatchResult[]>().promise);
    act(() => result.current.retryErrors());
    expect(result.current.state).toMatchObject({ step: 'review', retrying: true });

    act(() => result.current.create(draft));

    expect(result.current.state).toMatchObject({ step: 'review', retrying: true });
    expect(deps.youtube.createPlaylist).not.toHaveBeenCalled();
    expect(deps.youtube.insertItem).not.toHaveBeenCalled();
  });

  it('pause seguido de resume com o insert ainda pendente NÃO inicia segundo runJob', async () => {
    const deps = makeDeps();
    const pendingInsert = deferred<undefined>();
    deps.youtube.insertItem.mockReturnValueOnce(pendingInsert.promise);
    const { result } = renderHook(() => useConversion(deps));
    await reachReview(result);

    act(() => result.current.create(draft));
    await waitFor(() => expect(deps.youtube.insertItem).toHaveBeenCalledTimes(1));

    act(() => {
      result.current.pause();
      result.current.resume();
    });

    expect(deps.youtube.createPlaylist).toHaveBeenCalledTimes(1);
    expect(deps.youtube.insertItem).toHaveBeenCalledTimes(1);

    await act(async () => {
      pendingInsert.resolve(undefined);
      await pendingInsert.promise;
    });

    await waitFor(() =>
      expect(result.current.state).toMatchObject({ step: 'creating', pauseReason: 'cancelled' }),
    );
    expect(deps.youtube.insertItem).toHaveBeenCalledTimes(1);
  });

  it('depois que o primeiro termina, resume insere cada faixa uma única vez', async () => {
    const deps = makeDeps();
    const pendingInsert = deferred<undefined>();
    deps.youtube.insertItem.mockReturnValueOnce(pendingInsert.promise);
    const { result } = renderHook(() => useConversion(deps));
    await reachReview(result);

    act(() => result.current.create(draft));
    await waitFor(() => expect(deps.youtube.insertItem).toHaveBeenCalledTimes(1));
    act(() => {
      result.current.pause();
      result.current.resume();
    });
    await act(async () => {
      pendingInsert.resolve(undefined);
      await pendingInsert.promise;
    });
    await waitFor(() => expect(result.current.state).toMatchObject({ step: 'creating', pauseReason: 'cancelled' }));

    act(() => result.current.resume());

    await waitFor(() => expect(result.current.state).toMatchObject({ step: 'done', outcome: { status: 'done' } }));
    expect(deps.youtube.createPlaylist).toHaveBeenCalledTimes(1);
    const inserted = deps.youtube.insertItem.mock.calls.map((call) => call[2]);
    expect(inserted).toEqual(['vid-A', 'vid-B']);
  });

  it('beforeunload é bloqueado enquanto a criação roda e liberado quando pausa', async () => {
    const deps = makeDeps();
    const pendingInsert = deferred<undefined>();
    deps.youtube.insertItem.mockReturnValueOnce(pendingInsert.promise);
    const { result } = renderHook(() => useConversion(deps));
    await reachReview(result);

    act(() => result.current.create(draft));
    await waitFor(() => expect(deps.youtube.insertItem).toHaveBeenCalledTimes(1));

    const blocked = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(blocked);
    expect(blocked.defaultPrevented).toBe(true);

    act(() => result.current.pause());
    await act(async () => {
      pendingInsert.resolve(undefined);
      await pendingInsert.promise;
    });
    await waitFor(() => expect(result.current.state).toMatchObject({ step: 'creating', pauseReason: 'cancelled' }));

    const released = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(released);
    expect(released.defaultPrevented).toBe(false);
  });

  it('resumeSaved retoma o job que está no storage', async () => {
    const items = [{ videoId: 'vid-X', label: 'Artista – X' }, { videoId: 'vid-Y', label: 'Artista – Y' }];
    const saved = createJob(draft, items);
    const deps = makeDeps({ stored: saved });
    const { result } = renderHook(() => useConversion(deps));

    expect(result.current.savedJob).toEqual(saved);

    act(() => result.current.resumeSaved());

    await waitFor(() => expect(result.current.state).toMatchObject({ step: 'done', outcome: { status: 'done' } }));
    expect(deps.youtube.createPlaylist).toHaveBeenCalledWith('token-1', draft);
    const inserted = deps.youtube.insertItem.mock.calls.map((call) => call[2]);
    expect(inserted).toEqual(['vid-X', 'vid-Y']);
    expect(result.current.savedJob).toBeNull();
  });

  it('discardSaved apaga o job do storage e zera savedJob', async () => {
    const saved = createJob(draft, [{ videoId: 'vid-X', label: 'X' }]);
    const deps = makeDeps({ stored: saved });
    const { result } = renderHook(() => useConversion(deps));
    expect(result.current.savedJob).toEqual(saved);

    act(() => result.current.discardSaved());

    expect(deps.storage.clear).toHaveBeenCalledTimes(1);
    expect(result.current.savedJob).toBeNull();
    expect(deps.storage.load()).toBeNull();
  });

  it('reset não apaga o job salvo', async () => {
    const saved = createJob(draft, [{ videoId: 'vid-X', label: 'X' }]);
    const deps = makeDeps({ stored: saved });
    const { result } = renderHook(() => useConversion(deps));
    await reachReview(result);

    act(() => result.current.reset());

    expect(result.current.state).toEqual({ step: 'input' });
    expect(result.current.lastUrl).toBe('');
    expect(deps.storage.clear).not.toHaveBeenCalled();
    expect(result.current.savedJob).toEqual(saved);
  });
});
