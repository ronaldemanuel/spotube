import { useState } from 'react';
import type { PlaylistJob } from '../../lib/job-types';

export type ResumeBannerProps = {
  job: PlaylistJob;
  onResume: () => void;
  onDiscard: () => void;
};

function formatNumber(value: number): string {
  return value.toLocaleString('pt-BR');
}

export function ResumeBanner({ job, onResume, onDiscard }: ResumeBannerProps) {
  const [confirming, setConfirming] = useState(false);
  const total = job.items.length;

  // Descartar apaga o progresso salvo, então pede um segundo clique.
  function handleDiscardClick() {
    if (confirming) {
      onDiscard();
      return;
    }
    setConfirming(true);
  }

  return (
    <aside className="resume-banner" aria-label="Criação não terminada">
      <p>
        {`A playlist “${job.draft.title}” ficou pela metade: ${formatNumber(job.nextIndex)} de ${formatNumber(total)} faixas.`}
      </p>
      <div className="actions">
        <button type="button" className="btn-primary" onClick={onResume}>
          Retomar
        </button>
        <button type="button" className="btn-quiet" onClick={handleDiscardClick}>
          {confirming ? 'Confirmar descarte' : 'Descartar'}
        </button>
      </div>
    </aside>
  );
}
