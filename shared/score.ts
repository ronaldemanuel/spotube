import type { MatchResult, RawCandidate, Track } from './types.js';

/** Nota 0..1 de um candidato para a faixa. */
export function scoreCandidate(track: Track, candidate: RawCandidate): number {
  throw new Error(`Não implementado (fase B): ${track.title} / ${candidate.title}`);
}

/**
 * Ordena por nota e devolve o top 5 (sem videoId repetido).
 * `best` é o primeiro e `confidence` a nota dele; sem candidatos, `best` fica ausente e `confidence` é 0.
 */
export function rankCandidates(track: Track, candidates: RawCandidate[]): MatchResult {
  throw new Error(`Não implementado (fase B): ${track.title} / ${candidates.length}`);
}
