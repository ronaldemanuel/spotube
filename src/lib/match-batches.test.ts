import { describe, expect, it, vi } from 'vitest';
import type { MatchResult, Track } from '../../shared/types';
import { ApiRequestError } from './api';
import { matchInBatches } from './match-batches';

function makeTracks(count: number): Track[] {
  return Array.from({ length: count }, (_, i) => ({
    title: `Faixa ${i}`,
    artists: ['Artista'],
    durationMs: 1000 * i,
  }));
}

function okResults(batch: Track[]): MatchResult[] {
  return batch.map((track) => ({
    track,
    confidence: 1,
    candidates: [],
    resolvedBy: 'score',
  }));
}

type Deferred<T> = { promise: Promise<T>; resolve: (value: T) => void; reject: (error: unknown) => void };

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** Espera o fim das microtarefas pendentes. */
async function flush(): Promise<void> {
  for (let i = 0; i < 10; i++) await Promise.resolve();
}

describe('matchInBatches', () => {
  it('devolve lista vazia sem chamar matchBatch', async () => {
    const matchBatch = vi.fn<(tracks: Track[]) => Promise<MatchResult[]>>();

    const results = await matchInBatches([], { matchBatch });

    expect(results).toEqual([]);
    expect(matchBatch).not.toHaveBeenCalled();
  });

  it('divide em lotes de MATCH_BATCH_SIZE (12 faixas → 5, 5, 2)', async () => {
    const tracks = makeTracks(12);
    const matchBatch = vi.fn((batch: Track[]) => Promise.resolve(okResults(batch)));

    await matchInBatches(tracks, { matchBatch });

    expect(matchBatch.mock.calls.map(([batch]) => batch.length)).toEqual([5, 5, 2]);
  });

  it('preserva a ordem mesmo quando os lotes terminam fora de ordem', async () => {
    const tracks = makeTracks(12);
    const pending: Deferred<MatchResult[]>[] = [];
    const matchBatch = vi.fn((batch: Track[]) => {
      const d = deferred<MatchResult[]>();
      pending.push(d);
      return d.promise.then((results) => results.map((r, i) => ({ ...r, track: batch[i] ?? r.track })));
    });

    const promise = matchInBatches(tracks, { matchBatch, concurrency: 3 });
    await flush();
    expect(pending).toHaveLength(3);

    // Termina o último lote primeiro, depois o do meio, depois o primeiro.
    pending[2]?.resolve(okResults(tracks.slice(10)));
    await flush();
    pending[1]?.resolve(okResults(tracks.slice(5, 10)));
    await flush();
    pending[0]?.resolve(okResults(tracks.slice(0, 5)));

    const results = await promise;
    expect(results.map((r) => r.track.title)).toEqual(tracks.map((t) => t.title));
  });

  it('respeita a concorrência máxima', async () => {
    const tracks = makeTracks(30);
    let inFlight = 0;
    let maxInFlight = 0;
    const matchBatch = vi.fn(async (batch: Track[]) => {
      inFlight++;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await new Promise((resolve) => setTimeout(resolve, 1));
      inFlight--;
      return okResults(batch);
    });

    await matchInBatches(tracks, { matchBatch, concurrency: 2 });

    expect(matchBatch).toHaveBeenCalledTimes(6);
    expect(maxInFlight).toBe(2);
  });

  it('usa concorrência 2 por padrão', async () => {
    const tracks = makeTracks(20);
    const pending: Deferred<MatchResult[]>[] = [];
    const matchBatch = vi.fn(() => {
      const d = deferred<MatchResult[]>();
      pending.push(d);
      return d.promise;
    });

    const promise = matchInBatches(tracks, { matchBatch });
    await flush();
    expect(pending).toHaveLength(2);

    pending[0]?.resolve(okResults(tracks.slice(0, 5)));
    await flush();
    expect(pending).toHaveLength(3);

    pending[1]?.resolve(okResults(tracks.slice(5, 10)));
    pending[2]?.resolve(okResults(tracks.slice(10, 15)));
    await flush();
    pending[3]?.resolve(okResults(tracks.slice(15, 20)));

    expect(await promise).toHaveLength(20);
  });

  it('informa o progresso em faixas após cada lote', async () => {
    const tracks = makeTracks(12);
    const onProgress = vi.fn();
    const matchBatch = vi.fn((batch: Track[]) => Promise.resolve(okResults(batch)));

    await matchInBatches(tracks, { matchBatch, onProgress, concurrency: 1 });

    expect(onProgress.mock.calls).toEqual([
      [5, 12],
      [10, 12],
      [12, 12],
    ]);
  });

  it('um lote com erro não impede os outros e vira resultados com error', async () => {
    const tracks = makeTracks(12);
    const matchBatch = vi.fn((batch: Track[]) => {
      if (batch[0]?.title === 'Faixa 5') return Promise.reject(new Error('rede'));
      return Promise.resolve(okResults(batch));
    });
    const onProgress = vi.fn();

    const results = await matchInBatches(tracks, { matchBatch, onProgress });

    expect(results).toHaveLength(12);
    expect(results.slice(0, 5).every((r) => r.error === undefined)).toBe(true);
    expect(results.slice(5, 10)).toEqual(
      tracks.slice(5, 10).map((track) => ({
        track,
        confidence: 0,
        candidates: [],
        resolvedBy: 'score',
        error: 'A busca desta faixa falhou.',
      })),
    );
    expect(results.slice(10).every((r) => r.error === undefined)).toBe(true);
    expect(onProgress).toHaveBeenLastCalledWith(12, 12);
  });

  it('usa a mensagem do ApiRequestError no lote com erro', async () => {
    const tracks = makeTracks(5);
    const matchBatch = vi.fn(() =>
      Promise.reject(new ApiRequestError('upstream_unavailable', 'Sem conexão com o serviço.')),
    );

    const results = await matchInBatches(tracks, { matchBatch });

    expect(results.every((r) => r.error === 'Sem conexão com o serviço.')).toBe(true);
  });

  it('trata lote com quantidade diferente de resultados como erro', async () => {
    const tracks = makeTracks(5);
    const matchBatch = vi.fn((batch: Track[]) => Promise.resolve(okResults(batch).slice(1)));

    const results = await matchInBatches(tracks, { matchBatch });

    expect(results.every((r) => r.error === 'A busca desta faixa falhou.')).toBe(true);
  });

  it('upstream_blocked para de disparar lotes e marca o restante', async () => {
    const tracks = makeTracks(20);
    const blockedMessage = 'O YouTube Music recusou as buscas.';
    const matchBatch = vi.fn((batch: Track[]) => {
      if (batch[0]?.title === 'Faixa 0') {
        return Promise.reject(new ApiRequestError('upstream_blocked', blockedMessage));
      }
      return Promise.resolve(okResults(batch));
    });
    const onProgress = vi.fn();

    const results = await matchInBatches(tracks, { matchBatch, onProgress, concurrency: 1 });

    expect(matchBatch).toHaveBeenCalledTimes(1);
    expect(results).toHaveLength(20);
    expect(results.every((r) => r.error === blockedMessage)).toBe(true);
    expect(onProgress).toHaveBeenLastCalledWith(20, 20);
  });

  it('upstream_blocked espera os lotes em voo terminarem antes de resolver', async () => {
    const tracks = makeTracks(15);
    const pending: Deferred<MatchResult[]>[] = [];
    const matchBatch = vi.fn(() => {
      if (pending.length === 0) {
        const d = deferred<MatchResult[]>();
        pending.push(d);
        return d.promise;
      }
      return Promise.reject(new ApiRequestError('upstream_blocked', 'Bloqueado.'));
    });

    const promise = matchInBatches(tracks, { matchBatch, concurrency: 2 });
    await flush();
    expect(matchBatch).toHaveBeenCalledTimes(2);

    pending[0]?.resolve(okResults(tracks.slice(0, 5)));
    const results = await promise;

    expect(matchBatch).toHaveBeenCalledTimes(2);
    expect(results.slice(0, 5).every((r) => r.error === undefined)).toBe(true);
    expect(results.slice(5).every((r) => r.error === 'Bloqueado.')).toBe(true);
  });

  it('rejeita com AbortError se o signal já estiver abortado', async () => {
    const controller = new AbortController();
    controller.abort();
    const matchBatch = vi.fn((batch: Track[]) => Promise.resolve(okResults(batch)));

    const error = await matchInBatches(makeTracks(5), { matchBatch, signal: controller.signal }).catch(
      (e: unknown) => e,
    );

    expect(error).toMatchObject({ name: 'AbortError' });
    expect(matchBatch).not.toHaveBeenCalled();
  });

  it('abort durante a execução rejeita com AbortError e para de disparar lotes', async () => {
    const controller = new AbortController();
    const pending: Deferred<MatchResult[]>[] = [];
    const matchBatch = vi.fn(() => {
      const d = deferred<MatchResult[]>();
      pending.push(d);
      return d.promise;
    });
    const onProgress = vi.fn();

    const promise = matchInBatches(makeTracks(20), {
      matchBatch,
      onProgress,
      signal: controller.signal,
      concurrency: 2,
    });
    await flush();
    controller.abort();

    const error = await promise.catch((e: unknown) => e);
    expect(error).toMatchObject({ name: 'AbortError' });

    pending[0]?.resolve(okResults(makeTracks(5)));
    await flush();
    expect(matchBatch).toHaveBeenCalledTimes(2);
    expect(onProgress).not.toHaveBeenCalled();
  });

  it('não chama onProgress depois do abort, mesmo que um lote em voo falhe', async () => {
    const controller = new AbortController();
    const pending: Deferred<MatchResult[]>[] = [];
    const matchBatch = vi.fn(() => {
      const d = deferred<MatchResult[]>();
      pending.push(d);
      return d.promise;
    });
    const onProgress = vi.fn();

    const promise = matchInBatches(makeTracks(10), {
      matchBatch,
      onProgress,
      signal: controller.signal,
      concurrency: 2,
    });
    await flush();
    controller.abort();
    pending[0]?.reject(new Error('falhou depois'));
    await flush();

    await expect(promise).rejects.toMatchObject({ name: 'AbortError' });
    expect(onProgress).not.toHaveBeenCalled();
  });
});
