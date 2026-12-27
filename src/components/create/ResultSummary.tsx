import { useEffect, useId, useRef } from 'react';
import type { JobOutcome } from '../../lib/job-types';

export type ResultSummaryProps = {
  outcome: Extract<JobOutcome, { status: 'done' | 'failed' }>;
  onRestart: () => void;
  onRetry?: () => void;
};

function formatNumber(value: number): string {
  return value.toLocaleString('pt-BR');
}

export function ResultSummary({ outcome, onRestart, onRetry }: ResultSummaryProps) {
  const headingId = useId();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const { job } = outcome;
  const total = job.items.length;
  const entered = Math.max(0, job.nextIndex - job.skipped.length);

  // Leva o foco para o resultado, para quem usa leitor de tela ouvir o desfecho.
  useEffect(() => {
    headingRef.current?.focus();
  }, []);

  return (
    <section className="card result-summary" aria-labelledby={headingId}>
      <h2 id={headingId} ref={headingRef} tabIndex={-1}>
        {outcome.status === 'failed' ? 'Não deu para terminar' : 'Playlist criada'}
      </h2>

      {outcome.status === 'failed' && (
        <div className="notice notice-error" role="alert">
          <p className="notice-body">{outcome.message}</p>
        </div>
      )}

      <p>{`${formatNumber(entered)} de ${formatNumber(total)} faixas entraram em “${job.draft.title}”.`}</p>

      {job.skipped.length > 0 && (
        <>
          <h3>Puladas</h3>
          <ul className="skipped-list">
            {job.skipped.map((item, index) => (
              <li key={index}>{`${item.label}: ${item.reason}`}</li>
            ))}
          </ul>
        </>
      )}

      <div className="actions">
        {job.playlistId && (
          <a
            className="btn btn-primary"
            href={`https://www.youtube.com/playlist?list=${encodeURIComponent(job.playlistId)}`}
            target="_blank"
            rel="noopener noreferrer"
          >
            Abrir no YouTube
          </a>
        )}
        {outcome.status === 'failed' && onRetry && (
          <button type="button" className="btn-primary" onClick={onRetry}>
            Tentar de novo
          </button>
        )}
        <button type="button" className="btn-quiet" onClick={onRestart}>
          Converter outra playlist
        </button>
      </div>
    </section>
  );
}
