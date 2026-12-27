import { MusicSearchError, type MusicSearcher } from './ytmusic.js';
import type { RawCandidate } from '../../shared/types.js';

export type PoliteSearcherOptions = {
  /** Intervalo mínimo entre o início de duas buscas. */
  minIntervalMs?: number;
  /** Depois de um bloqueio, quanto tempo ficar sem chamar o serviço. */
  cooldownMs?: number;
  cacheTtlMs?: number;
  cacheMaxEntries?: number;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
};

type CacheEntry = { expiresAt: number; results: RawCandidate[] };

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Limita o volume de buscas: rajadas fazem o YouTube Music recusar a rede do usuário (HTTP 403).
 * Espaça as buscas, reaproveita as já feitas e, se houver bloqueio, para de chamar por um tempo.
 */
export function createPoliteSearcher(
  inner: MusicSearcher,
  options: PoliteSearcherOptions = {},
): MusicSearcher {
  const {
    minIntervalMs = 1_000,
    cooldownMs = 5 * 60_000,
    cacheTtlMs = 6 * 60 * 60_000,
    cacheMaxEntries = 1_000,
    now = Date.now,
    sleep = defaultSleep,
  } = options;

  const cache = new Map<string, CacheEntry>();
  const inFlight = new Map<string, Promise<RawCandidate[]>>();
  let nextSlot = 0;
  let blockedUntil = 0;

  function assertNotBlocked(): void {
    if (now() < blockedUntil) {
      throw new MusicSearchError('upstream_blocked', 'O YouTube Music bloqueou as buscas.');
    }
  }

  async function run(key: string, query: string, kind: 'song' | 'video'): Promise<RawCandidate[]> {
    assertNotBlocked();
    const start = Math.max(now(), nextSlot);
    nextSlot = start + minIntervalMs;
    if (start > now()) await sleep(start - now());
    // O bloqueio pode ter chegado enquanto esta busca esperava a vez.
    assertNotBlocked();

    try {
      const results = await inner.search(query, kind);
      if (cache.size >= cacheMaxEntries) {
        const oldest = cache.keys().next();
        if (!oldest.done) cache.delete(oldest.value);
      }
      cache.set(key, { expiresAt: now() + cacheTtlMs, results });
      return results;
    } catch (error) {
      if (error instanceof MusicSearchError && error.code === 'upstream_blocked') {
        blockedUntil = now() + cooldownMs;
      }
      throw error;
    }
  }

  return {
    async search(query, kind) {
      const key = `${kind}:${query}`;
      const cached = cache.get(key);
      if (cached && now() < cached.expiresAt) return cached.results;

      const current = inFlight.get(key);
      if (current) return current;

      const pending = run(key, query, kind).finally(() => inFlight.delete(key));
      inFlight.set(key, pending);
      return pending;
    },
  };
}
