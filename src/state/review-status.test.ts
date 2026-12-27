import { describe, expect, it } from 'vitest';
import type { Candidate, MatchResult } from '../../shared/types';
import { isIncludable, needsAttention, reviewStatus } from './review-status';

const best: Candidate = { videoId: 'v', title: 'T', artists: ['A'], kind: 'song', score: 0.9 };
const base: MatchResult = {
  track: { title: 'T', artists: ['A'], durationMs: 1000 },
  best,
  confidence: 0.9,
  candidates: [best],
  resolvedBy: 'score',
};

describe('reviewStatus', () => {
  it.each([
    ['confiança alta', {}, 'high', true, false],
    ['confiança média', { confidence: 0.7 }, 'medium', true, true],
    ['confiança baixa', { confidence: 0.3 }, 'low', false, true],
    ['baixa mas escolhida pela pessoa', { confidence: 0.3, resolvedBy: 'user' }, 'user', true, false],
    ['sem candidato', { best: undefined, confidence: 0 }, 'none', false, true],
    ['erro na busca', { error: 'falhou' }, 'error', false, true],
  ] as const)('%s', (_name, patch, status, included, attention) => {
    const result = reviewStatus({ ...base, ...patch });
    expect(result).toBe(status);
    expect(isIncludable(result)).toBe(included);
    expect(needsAttention(result)).toBe(attention);
  });
});
