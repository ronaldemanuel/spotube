import { ACCEPT_THRESHOLD } from '../../shared/confidence.js';
import { buildSearchQuery } from '../../shared/normalize.js';
import { rankCandidates } from '../../shared/score.js';
import type { MatchResult, RawCandidate, Track } from '../../shared/types.js';
import { MusicSearchError, type MusicSearcher } from './ytmusic.js';

/** Buscas em paralelo no YouTube Music; mais que isso aumenta o risco de bloqueio. */
const CONCURRENCY = 3;

const BLOCKED_MESSAGE = 'O YouTube Music recusou as buscas por excesso de volume. Espere um pouco e tente de novo.';
const UNAVAILABLE_MESSAGE = 'Não foi possível consultar o YouTube Music agora. Tente novamente.';

type Outcome = { ok: true; result: MatchResult } | { ok: false; track: Track; cause: unknown };

function isBlocked(cause: unknown): boolean {
  return cause instanceof MusicSearchError && cause.code === 'upstream_blocked';
}

function failedResult(track: Track, cause: unknown): MatchResult {
  return {
    track,
    confidence: 0,
    candidates: [],
    resolvedBy: 'score',
    error: isBlocked(cause) ? BLOCKED_MESSAGE : UNAVAILABLE_MESSAGE,
  };
}

async function matchOne(track: Track, searcher: MusicSearcher): Promise<Outcome> {
  const query = buildSearchQuery(track);

  let songs: RawCandidate[];
  try {
    songs = await searcher.search(query, 'song');
  } catch (cause) {
    return { ok: false, track, cause };
  }
  const fromSongs = rankCandidates(track, songs);
  if (fromSongs.confidence >= ACCEPT_THRESHOLD) return { ok: true, result: fromSongs };

  let videos: RawCandidate[];
  try {
    videos = await searcher.search(query, 'video');
  } catch (cause) {
    // Sem songs, a falha de vídeo é a única informação disponível: a faixa conta como falha.
    if (songs.length > 0) return { ok: true, result: fromSongs };
    return { ok: false, track, cause };
  }
  return { ok: true, result: rankCandidates(track, [...songs, ...videos]) };
}

/**
 * Casa cada faixa com um candidato do YouTube Music. Devolve os resultados na mesma ordem das faixas.
 * Lança `MusicSearchError` só quando todas as faixas falham.
 */
export async function matchTracks(tracks: Track[], searcher: MusicSearcher): Promise<MatchResult[]> {
  if (tracks.length === 0) return [];

  const outcomes: Outcome[] = [];
  // Iterador compartilhado: cada worker pega a próxima faixa assim que termina a anterior.
  const pending = tracks.entries();
  const worker = async (): Promise<void> => {
    for (const [index, track] of pending) {
      outcomes[index] = await matchOne(track, searcher);
    }
  };
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, tracks.length) }, worker));

  const results: MatchResult[] = [];
  let failed = 0;
  let blocked = false;
  for (const outcome of outcomes) {
    if (outcome.ok) {
      results.push(outcome.result);
      continue;
    }
    failed++;
    blocked ||= isBlocked(outcome.cause);
    results.push(failedResult(outcome.track, outcome.cause));
  }

  if (failed === tracks.length) {
    throw new MusicSearchError(
      blocked ? 'upstream_blocked' : 'upstream_unavailable',
      blocked ? BLOCKED_MESSAGE : UNAVAILABLE_MESSAGE,
    );
  }
  return results;
}
