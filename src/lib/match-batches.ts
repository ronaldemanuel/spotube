import { MATCH_BATCH_SIZE } from '../../shared/api';
import type { MatchResult, Track } from '../../shared/types';
import { ApiRequestError } from './api';

export type MatchInBatchesOptions = {
  matchBatch: (tracks: Track[], signal?: AbortSignal) => Promise<MatchResult[]>;
  onProgress?: (completed: number, total: number) => void;
  signal?: AbortSignal;
  /** Máximo de lotes em voo ao mesmo tempo. */
  concurrency?: number;
};

// O servidor espaça as buscas; mais lotes em voo só aumentariam a fila e o risco de bloqueio.
const DEFAULT_CONCURRENCY = 1;
const GENERIC_ERROR = 'A busca desta faixa falhou.';

/**
 * Casa as faixas em lotes, com no máximo `concurrency` lotes em voo.
 * Devolve os resultados na mesma ordem de `tracks`.
 */
export function matchInBatches(tracks: Track[], options: MatchInBatchesOptions): Promise<MatchResult[]> {
  const { matchBatch, onProgress, signal, concurrency = DEFAULT_CONCURRENCY } = options;
  if (tracks.length === 0) return Promise.resolve([]);

  const limit = Math.max(1, concurrency);
  const batches: Track[][] = [];
  for (let start = 0; start < tracks.length; start += MATCH_BATCH_SIZE) {
    batches.push(tracks.slice(start, start + MATCH_BATCH_SIZE));
  }

  return new Promise<MatchResult[]>((resolve, reject) => {
    if (signal?.aborted) {
      reject(abortError());
      return;
    }

    /** Resultado de cada lote, no índice do lote; `undefined` enquanto não termina. */
    const perBatch: (MatchResult[] | undefined)[] = batches.map(() => undefined);
    let nextBatch = 0;
    let inFlight = 0;
    let completed = 0;
    let blockedMessage: string | undefined;
    let settled = false;

    const onAbort = () => {
      if (settled) return;
      settled = true;
      reject(abortError());
    };
    signal?.addEventListener('abort', onAbort, { once: true });

    const settle = () => {
      settled = true;
      signal?.removeEventListener('abort', onAbort);
    };

    const recordBatch = (index: number, results: MatchResult[]) => {
      if (settled) return;
      perBatch[index] = results;
      completed += batches[index]?.length ?? 0;
      onProgress?.(completed, tracks.length);
    };

    const pump = () => {
      if (settled) return;
      while (nextBatch < batches.length) {
        const index = nextBatch;
        const batch = batches[index] ?? [];
        if (blockedMessage !== undefined) {
          // Serviço bloqueado: lotes ainda não disparados nem tentam a busca.
          nextBatch++;
          recordBatch(index, failedResults(batch, blockedMessage));
          continue;
        }
        if (inFlight >= limit) break;
        nextBatch++;
        inFlight++;
        void run(index, batch);
      }
      if (inFlight === 0 && nextBatch >= batches.length) {
        settle();
        resolve(perBatch.flatMap((results) => results ?? []));
      }
    };

    const run = async (index: number, batch: Track[]) => {
      let results: MatchResult[];
      try {
        const response = await matchBatch(batch, signal);
        results = response.length === batch.length ? response : failedResults(batch, GENERIC_ERROR);
      } catch (error) {
        if (settled) return;
        if (error instanceof ApiRequestError && error.code === 'upstream_blocked') {
          blockedMessage = error.message;
        }
        results = failedResults(batch, error instanceof ApiRequestError ? error.message : GENERIC_ERROR);
      }
      if (settled) return;
      inFlight--;
      recordBatch(index, results);
      pump();
    };

    pump();
  });
}

function failedResults(batch: Track[], message: string): MatchResult[] {
  return batch.map((track) => ({
    track,
    confidence: 0,
    candidates: [],
    resolvedBy: 'score',
    error: message,
  }));
}

function abortError(): DOMException {
  return new DOMException('Busca cancelada.', 'AbortError');
}
