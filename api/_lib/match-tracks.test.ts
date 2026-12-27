import { beforeEach, describe, expect, it, vi } from 'vitest';
import { rankCandidates } from '../../shared/score.js';
import type { MatchResult, RawCandidate, Track } from '../../shared/types.js';
import { matchTracks } from './match-tracks.js';
import { MusicSearchError, type MusicSearcher } from './ytmusic.js';

vi.mock('../../shared/normalize.js', () => ({
  buildSearchQuery: vi.fn((track: Track) => track.title),
}));

vi.mock('../../shared/score.js', () => ({
  rankCandidates: vi.fn(),
}));

/** Nota de cada videoId, definida em cada teste. */
let scoreByVideoId: Record<string, number> = {};

function fakeRank(track: Track, candidates: RawCandidate[]): MatchResult {
  const ranked = candidates
    .map((candidate) => ({ ...candidate, score: scoreByVideoId[candidate.videoId] ?? 0 }))
    .sort((a, b) => b.score - a.score)
    .slice(0, 5);
  const best = ranked[0];
  if (!best) return { track, confidence: 0, candidates: [], resolvedBy: 'score' };
  return { track, best, confidence: best.score, candidates: ranked, resolvedBy: 'score' };
}

function track(title: string): Track {
  return { title, artists: ['Artista'], durationMs: 200_000 };
}

function candidate(videoId: string, kind: RawCandidate['kind'] = 'song'): RawCandidate {
  return { videoId, title: videoId, artists: ['Artista'], kind };
}

type Script = { song?: RawCandidate[] | Error; video?: RawCandidate[] | Error };

/** Searcher falso: a resposta de cada busca depende do título da faixa (a query é o título). */
function scriptedSearcher(byTitle: Record<string, Script>) {
  const search = vi.fn(async (query: string, kind: 'song' | 'video'): Promise<RawCandidate[]> => {
    const value = byTitle[query]?.[kind] ?? [];
    if (value instanceof Error) throw value;
    return value;
  });
  return { searcher: { search } satisfies MusicSearcher, search };
}

beforeEach(() => {
  scoreByVideoId = {};
  vi.mocked(rankCandidates).mockImplementation(fakeRank);
});

describe('matchTracks', () => {
  it('lista vazia devolve lista vazia sem buscar', async () => {
    const { searcher, search } = scriptedSearcher({});

    expect(await matchTracks([], searcher)).toEqual([]);
    expect(search).not.toHaveBeenCalled();
  });

  it.each([0.95, 0.8])('com confiança %s na busca de músicas não busca vídeos', async (confidence) => {
    scoreByVideoId = { s1: confidence };
    const { searcher, search } = scriptedSearcher({ A: { song: [candidate('s1')] } });

    const [result] = await matchTracks([track('A')], searcher);

    expect(result?.confidence).toBe(confidence);
    expect(search).toHaveBeenCalledTimes(1);
    expect(search).not.toHaveBeenCalledWith('A', 'video');
  });

  it('com confiança abaixo de 0.8 busca vídeos e fica com o melhor do conjunto unido', async () => {
    scoreByVideoId = { s1: 0.5, v1: 0.9 };
    const { searcher, search } = scriptedSearcher({
      A: { song: [candidate('s1')], video: [candidate('v1', 'video')] },
    });

    const [result] = await matchTracks([track('A')], searcher);

    expect(search).toHaveBeenCalledWith('A', 'video');
    expect(result?.best?.videoId).toBe('v1');
    expect(result?.confidence).toBe(0.9);
    expect(result?.candidates.map((c) => c.videoId)).toEqual(['v1', 's1']);
  });

  it('se a busca de vídeos falha mas há músicas, mantém as músicas sem erro', async () => {
    scoreByVideoId = { s1: 0.5 };
    const { searcher } = scriptedSearcher({
      A: { song: [candidate('s1')], video: new MusicSearchError('upstream_blocked', 'bloqueado') },
    });

    const [result] = await matchTracks([track('A')], searcher);

    expect(result?.best?.videoId).toBe('s1');
    expect(result?.confidence).toBe(0.5);
    expect(result).not.toHaveProperty('error');
  });

  it('se a busca de vídeos falha e não há músicas, a faixa conta como falha', async () => {
    scoreByVideoId = { b1: 0.9 };
    const { searcher } = scriptedSearcher({
      A: { song: [], video: new MusicSearchError('upstream_unavailable', 'rede') },
      B: { song: [candidate('b1')] },
    });

    const [result] = await matchTracks([track('A'), track('B')], searcher);

    expect(result?.error).toEqual(expect.any(String));
    expect(result?.error).not.toContain('rede');
    expect(result?.candidates).toEqual([]);
    expect(result?.confidence).toBe(0);
    expect(result).not.toHaveProperty('best');
  });

  it('uma faixa que falha não afeta as outras e a ordem é preservada', async () => {
    scoreByVideoId = { b1: 0.9 };
    const { searcher } = scriptedSearcher({
      A: { song: new MusicSearchError('upstream_unavailable', 'timeout') },
      B: { song: [candidate('b1')] },
    });

    const results = await matchTracks([track('A'), track('B')], searcher);

    expect(results).toHaveLength(2);
    expect(results[0]).toMatchObject({
      track: track('A'),
      confidence: 0,
      candidates: [],
      resolvedBy: 'score',
    });
    expect(results[0]?.error).toEqual(expect.any(String));
    expect(results[1]?.best?.videoId).toBe('b1');
    expect(results[1]).not.toHaveProperty('error');
  });

  it('mantém a ordem mesmo quando a primeira faixa termina por último', async () => {
    scoreByVideoId = { a1: 0.9, b1: 0.9 };
    let releaseA: () => void = () => {};
    const gateA = new Promise<void>((resolve) => {
      releaseA = resolve;
    });
    const delayedSearcher: MusicSearcher = {
      search: async (query, kind) => {
        if (query === 'A' && kind === 'song') {
          await gateA;
          return [candidate('a1')];
        }
        return query === 'B' && kind === 'song' ? [candidate('b1')] : [];
      },
    };

    const promise = matchTracks([track('A'), track('B')], delayedSearcher);
    await new Promise((resolve) => setTimeout(resolve, 0));
    releaseA();
    const results = await promise;

    expect(results.map((r) => r.track.title)).toEqual(['A', 'B']);
    expect(results[0]?.best?.videoId).toBe('a1');
    expect(results[1]?.best?.videoId).toBe('b1');
  });

  it('processa no máximo 3 faixas ao mesmo tempo', async () => {
    let active = 0;
    let maxActive = 0;
    const search = vi.fn(async (query: string, kind: 'song' | 'video'): Promise<RawCandidate[]> => {
      if (kind === 'video') return [];
      active++;
      maxActive = Math.max(maxActive, active);
      await new Promise((resolve) => setTimeout(resolve, 10));
      active--;
      return [candidate(`s-${query}`)];
    });
    scoreByVideoId = Object.fromEntries(['1', '2', '3', '4', '5'].map((n) => [`s-${n}`, 0.9]));

    const results = await matchTracks(['1', '2', '3', '4', '5'].map(track), { search });

    expect(maxActive).toBe(3);
    expect(search).toHaveBeenCalledTimes(5);
    expect(results.map((r) => r.track.title)).toEqual(['1', '2', '3', '4', '5']);
  });

  it('rejeita com upstream_unavailable quando todas as faixas falham sem bloqueio', async () => {
    const { searcher } = scriptedSearcher({
      A: { song: new MusicSearchError('upstream_unavailable', 'timeout') },
      B: { song: new Error('falha qualquer') },
    });

    const promise = matchTracks([track('A'), track('B')], searcher);

    await expect(promise).rejects.toBeInstanceOf(MusicSearchError);
    await expect(promise).rejects.toMatchObject({ code: 'upstream_unavailable' });
  });

  it('rejeita com upstream_blocked quando ao menos uma falha é bloqueio', async () => {
    const { searcher } = scriptedSearcher({
      A: { song: new MusicSearchError('upstream_unavailable', 'timeout') },
      B: { song: new MusicSearchError('upstream_blocked', 'bloqueado') },
    });

    await expect(matchTracks([track('A'), track('B')], searcher)).rejects.toMatchObject({
      code: 'upstream_blocked',
    });
  });

  it('sem nenhum candidato em nenhuma busca, confiança 0 e sem erro', async () => {
    const { searcher } = scriptedSearcher({ A: { song: [], video: [] } });

    const [result] = await matchTracks([track('A')], searcher);

    expect(result).toEqual({ track: track('A'), confidence: 0, candidates: [], resolvedBy: 'score' });
    expect(result).not.toHaveProperty('error');
  });
});
