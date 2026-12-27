import { useId } from 'react';

export type MatchProgressProps = {
  playlistName: string;
  completed: number;
  total: number;
  onCancel: () => void;
};

export function MatchProgress({ playlistName, completed, total, onCancel }: MatchProgressProps) {
  const headingId = useId();
  // Com total 0 não há o que medir; a barra fica vazia em vez de dividir por zero.
  const fracao = total > 0 ? Math.min(1, Math.max(0, completed / total)) : 0;

  return (
    <section className="card progress-panel" aria-labelledby={headingId}>
      <h2 id={headingId}>Procurando no YouTube</h2>
      <p className="muted">{playlistName}</p>
      <div
        className="progress"
        role="progressbar"
        aria-label="Faixas buscadas"
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={completed}
        aria-valuetext={`${completed} de ${total} faixas`}
      >
        <div className="progress-bar" style={{ transform: `scaleX(${fracao})` }} />
      </div>
      <p className="progress-count" role="status">
        {completed} de {total} faixas
      </p>
      <div className="actions">
        <button type="button" onClick={onCancel}>
          Cancelar
        </button>
      </div>
    </section>
  );
}
