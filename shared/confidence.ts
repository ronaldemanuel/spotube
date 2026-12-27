/** Limiares de docs/planejamento.md, seção 4. */
export const ACCEPT_THRESHOLD = 0.8;
export const REVIEW_THRESHOLD = 0.6;

/** high: aceito; medium: aceito, mas destacado; low: precisa de escolha manual. */
export type ConfidenceLevel = 'high' | 'medium' | 'low';

export function confidenceLevel(confidence: number): ConfidenceLevel {
  if (confidence >= ACCEPT_THRESHOLD) return 'high';
  if (confidence >= REVIEW_THRESHOLD) return 'medium';
  return 'low';
}
