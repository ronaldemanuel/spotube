import { useId } from 'react';
import type { PauseReason, PlaylistJob } from '../../lib/job-types';

export type CreateProgressProps = {
  job: PlaylistJob;
  pauseReason?: PauseReason;
  onPause: () => void;
  onResume: () => void;
  onRestart: () => void;
};

const PAUSE_NOTICES: Record<PauseReason, { message: string; action: string }> = {
  auth: {
    message:
      'Você precisa reconectar sua conta Google. Se o popup não abriu, permita popups para este site.',
    action: 'Reconectar',
  },
  quota: {
    message:
      'A cota diária do YouTube acabou. Volte amanhã, depois da meia-noite no horário do Pacífico: o progresso fica salvo neste navegador.',
    action: 'Continuar',
  },
  network: {
    message: 'O YouTube não respondeu depois de várias tentativas.',
    action: 'Tentar de novo',
  },
  cancelled: {
    message: 'Você pausou a criação.',
    action: 'Continuar',
  },
};

function formatNumber(value: number): string {
  return value.toLocaleString('pt-BR');
}

export function CreateProgress({ job, pauseReason, onPause, onResume, onRestart }: CreateProgressProps) {
  const headingId = useId();
  const total = job.items.length;
  const done = job.nextIndex;
  const fraction = total === 0 ? 0 : done / total;
  const skippedCount = job.skipped.length;
  const current = job.items[job.nextIndex];
  const notice = pauseReason ? PAUSE_NOTICES[pauseReason] : undefined;
  const countText = `${formatNumber(done)} de ${formatNumber(total)} faixas`;

  return (
    <section className="card progress-panel" aria-labelledby={headingId}>
      <h2 id={headingId}>{pauseReason ? 'Criação pausada' : 'Criando a playlist'}</h2>
      <p className="muted">{job.draft.title}</p>

      <div
        className="progress"
        role="progressbar"
        aria-label="Faixas inseridas"
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={done}
        aria-valuetext={countText}
      >
        <div className="progress-bar" style={{ transform: `scaleX(${fraction})` }} />
      </div>
      <p className="progress-count" role="status">
        {countText}
      </p>

      {skippedCount > 0 && (
        <p className="muted">
          {skippedCount === 1 ? '1 pulada até agora' : `${formatNumber(skippedCount)} puladas até agora`}
        </p>
      )}

      {!notice && current && <p className="muted">{`Agora: ${current.label}`}</p>}

      {notice ? (
        <>
          <div className="notice notice-warning" role="alert">
            <p className="notice-body">{notice.message}</p>
          </div>
          <div className="actions">
            <button type="button" className="btn-primary" onClick={onResume}>
              {notice.action}
            </button>
            <button type="button" className="btn-quiet" onClick={onRestart}>
              Começar de novo
            </button>
          </div>
        </>
      ) : (
        <div className="actions">
          <button type="button" className="btn-quiet" onClick={onPause}>
            Pausar
          </button>
        </div>
      )}
    </section>
  );
}
