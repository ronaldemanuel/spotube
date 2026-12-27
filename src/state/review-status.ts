import { confidenceLevel } from '../../shared/confidence';
import type { MatchResult } from '../../shared/types';

export type ReviewStatus = 'user' | 'high' | 'medium' | 'low' | 'none' | 'error';

export function reviewStatus(result: MatchResult): ReviewStatus {
  if (result.error !== undefined) return 'error';
  if (!result.best) return 'none';
  if (result.resolvedBy === 'user') return 'user';
  return confidenceLevel(result.confidence);
}

/** Entra na playlist: low fica de fora até a pessoa escolher ou confirmar. */
export function isIncludable(status: ReviewStatus): boolean {
  return status === 'user' || status === 'high' || status === 'medium';
}

/** Aparece no filtro "só duvidosas". */
export function needsAttention(status: ReviewStatus): boolean {
  return status !== 'user' && status !== 'high';
}
