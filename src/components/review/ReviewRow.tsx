import { memo, useId, useRef, useState } from 'react';
import type { MatchResult } from '../../../shared/types';
import { reviewStatus, type ReviewStatus } from '../../state/review-status';
import { CandidatePicker } from './CandidatePicker';
import { formatDuration } from './format';

export type ReviewRowProps = {
  index: number;
  result: MatchResult;
  removed: boolean;
  retrying: boolean;
  onSelectCandidate: (index: number, videoId: string) => void;
  onToggleRemoved: (index: number) => void;
  onRetryErrors: () => void;
};

const STATUS_LABEL: Record<ReviewStatus, string> = {
  user: 'Escolhido por você',
  high: 'Alta',
  medium: 'Conferir',
  low: 'Baixa',
  none: 'Sem vídeo',
  error: 'Erro',
};

export const ReviewRow = memo(function ReviewRow({
  index,
  result,
  removed,
  retrying,
  onSelectCandidate,
  onToggleRemoved,
  onRetryErrors,
}: ReviewRowProps) {
  const [pickerOpen, setPickerOpen] = useState(false);
  const swapButtonRef = useRef<HTMLButtonElement>(null);
  const pickerId = useId();

  const { track, best, candidates } = result;
  const status = reviewStatus(result);
  const canSwap = !removed && status !== 'error' && candidates.length > 0;
  const showPercent = !removed && (status === 'high' || status === 'medium' || status === 'low');

  const closePicker = () => {
    setPickerOpen(false);
    swapButtonRef.current?.focus();
  };

  return (
    <li
      className={removed ? 'review-row is-removed' : 'review-row'}
      data-index={index}
      data-status={status}
    >
      <div className="track-original">
        <span className="track-title">{track.title}</span>
        <span className="track-artists">{track.artists.join(', ')}</span>
        <span className="track-duration">{formatDuration(track.durationMs)}</span>
      </div>

      <div className="splice">
        <span className="splice-label">
          <span className="sr-only">Confiança: </span>
          {removed ? 'Removida' : STATUS_LABEL[status]}
          {showPercent && ` ${Math.round(result.confidence * 100)}%`}
        </span>
      </div>

      <div className="video-side">
        {status === 'error' ? (
          <div className="video-info">{result.error}</div>
        ) : best ? (
          <>
            {best.thumbnailUrl ? (
              <img
                className="video-thumb"
                src={best.thumbnailUrl}
                alt={`Miniatura de ${best.title}`}
                width={80}
                height={45}
                loading="lazy"
                decoding="async"
                referrerPolicy="no-referrer"
              />
            ) : (
              <span className="video-thumb" aria-hidden="true" />
            )}
            <div className="video-info">
              <a
                className="video-title"
                href={`https://www.youtube.com/watch?v=${encodeURIComponent(best.videoId)}`}
                target="_blank"
                rel="noopener noreferrer"
              >
                {best.title}
              </a>
              <span className="track-artists">{best.artists.join(', ')}</span>
              <span className="track-duration">{formatDuration(best.durationMs)}</span>
            </div>
          </>
        ) : (
          <div className="video-info">Nenhum vídeo encontrado para esta faixa.</div>
        )}
      </div>

      <div className="row-actions">
        {best && status === 'low' && !removed && (
          <button
            type="button"
            className="btn-primary"
            aria-label={`Confirmar este vídeo para ${track.title}`}
            onClick={() => {
              onSelectCandidate(index, best.videoId);
              // Este botão some após confirmar; sem isto o foco do teclado se perderia.
              swapButtonRef.current?.focus();
            }}
          >
            Confirmar este vídeo
          </button>
        )}
        {canSwap && (
          <button
            type="button"
            ref={swapButtonRef}
            aria-expanded={pickerOpen}
            aria-controls={pickerOpen ? pickerId : undefined}
            aria-label={`Trocar vídeo de ${track.title}`}
            onClick={() => setPickerOpen((open) => !open)}
          >
            Trocar vídeo
          </button>
        )}
        {status === 'error' && !removed && (
          <button
            type="button"
            disabled={retrying}
            aria-label={`Tentar de novo ${track.title}`}
            onClick={onRetryErrors}
          >
            Tentar de novo
          </button>
        )}
        <button
          type="button"
          aria-label={`${removed ? 'Restaurar' : 'Remover'} ${track.title}`}
          onClick={() => onToggleRemoved(index)}
        >
          {removed ? 'Restaurar' : 'Remover'}
        </button>
      </div>

      {canSwap && pickerOpen && (
        <div
          className="candidate-picker"
          id={pickerId}
          onKeyDown={(event) => {
            if (event.key === 'Escape') closePicker();
          }}
        >
          <CandidatePicker
            candidates={candidates}
            selectedId={best?.videoId}
            onSelect={(videoId) => {
              onSelectCandidate(index, videoId);
              closePicker();
            }}
          />
        </div>
      )}
    </li>
  );
});
