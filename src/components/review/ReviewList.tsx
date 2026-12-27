import { useCallback, useLayoutEffect, useRef, useState } from 'react';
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
  const sectionRef = useRef<HTMLElement>(null);
  const listRef = useRef<HTMLOListElement>(null);
  // Linha em que a última ação ocorreu; usada só se a linha sumir da lista após o render.
  const pendingFocusRef = useRef<number | null>(null);

  const handleSelectCandidate = useCallback(
    (index: number, videoId: string) => {
      pendingFocusRef.current = index;
      onSelectCandidate(index, videoId);
    },
    [onSelectCandidate],
  );

  const handleToggleRemoved = useCallback(
    (index: number) => {
      pendingFocusRef.current = index;
      onToggleRemoved(index);
    },
    [onToggleRemoved],
  );

  // Quando a linha da ação some (filtro "só duvidosas"), o foco cairia no body.
  // Realoca o foco para a linha vizinha, ou para o filtro se a lista esvaziou.
  useLayoutEffect(() => {
    const index = pendingFocusRef.current;
    pendingFocusRef.current = null;
    if (index === null) return;

    const active = document.activeElement;
    if (active !== null && active !== document.body) return;

    const rows = Array.from(listRef.current?.querySelectorAll<HTMLLIElement>('li[data-index]') ?? []).map(
      (element) => ({ element, index: Number(element.dataset.index) }),
    );
    if (rows.some((row) => row.index === index)) return;

    const next = rows.find((row) => row.index > index);
    const previous = rows.filter((row) => row.index < index).at(-1);
    const target = next ?? previous;
    if (target) {
      target.element.querySelector('button')?.focus();
      return;
    }
    sectionRef.current?.querySelector<HTMLInputElement>('.filter-toggle input')?.focus();
  });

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
    <section className="review" aria-label="Revisão das faixas" ref={sectionRef}>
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
        <ol className="review-list" ref={listRef}>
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
                onSelectCandidate={handleSelectCandidate}
                onToggleRemoved={handleToggleRemoved}
                onRetryErrors={onRetryErrors}
              />
            );
          })}
        </ol>
      )}
    </section>
  );
}
