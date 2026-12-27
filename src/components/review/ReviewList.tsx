import { useState } from 'react';
import type { MatchResult } from '../../../shared/types';
import { isIncludable, needsAttention, reviewStatus } from '../../state/review-status';
import { ReviewRow } from './ReviewRow';
import { ReviewToolbar } from './ReviewToolbar';

export type ReviewListProps = {
  results: readonly MatchResult[];
  removed: ReadonlySet<number>;
  retrying: boolean;
  onSelectCandidate: (index: number, videoId: string) => void;
  onToggleRemoved: (index: number) => void;
  onRetryErrors: () => void;
};

export function ReviewList({
  results,
  removed,
  retrying,
  onSelectCandidate,
  onToggleRemoved,
  onRetryErrors,
}: ReviewListProps) {
  const [onlyDoubtful, setOnlyDoubtful] = useState(false);

  let included = 0;
  let attention = 0;
  let errors = 0;
  const visible: number[] = [];

  results.forEach((result, index) => {
    const isRemoved = removed.has(index);
    const status = reviewStatus(result);
    if (!isRemoved) {
      if (isIncludable(status)) included += 1;
      if (needsAttention(status)) attention += 1;
      if (status === 'error') errors += 1;
    }
    // Filtro: removidas somem; os índices continuam os do array original.
    if (onlyDoubtful ? !isRemoved && needsAttention(status) : true) visible.push(index);
  });

  return (
    <section className="review" aria-label="Revisão das faixas">
      <ReviewToolbar
        included={included}
        total={results.length}
        attention={attention}
        errors={errors}
        onlyDoubtful={onlyDoubtful}
        onOnlyDoubtfulChange={setOnlyDoubtful}
        retrying={retrying}
        onRetryErrors={onRetryErrors}
      />
      {results.length === 0 ? (
        <p className="empty-state">Nenhuma faixa para revisar.</p>
      ) : visible.length === 0 ? (
        <p className="empty-state">Nenhuma faixa duvidosa. Pode criar a playlist.</p>
      ) : (
        <ol className="review-list">
          {visible.map((index) => {
            const result = results[index];
            if (result === undefined) return null;
            return (
              <ReviewRow
                key={index}
                index={index}
                result={result}
                removed={removed.has(index)}
                retrying={retrying}
                onSelectCandidate={onSelectCandidate}
                onToggleRemoved={onToggleRemoved}
                onRetryErrors={onRetryErrors}
              />
            );
          })}
        </ol>
      )}
    </section>
  );
}
