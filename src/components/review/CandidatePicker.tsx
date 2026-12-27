import type { Candidate } from '../../../shared/types';
import { formatDuration } from './format';

export type CandidatePickerProps = {
  candidates: readonly Candidate[];
  selectedId?: string;
  onSelect: (videoId: string) => void;
};

export function CandidatePicker({ candidates, selectedId, onSelect }: CandidatePickerProps) {
  return (
    <ul className="candidate-list" aria-label="Outros vídeos">
      {candidates.map((candidate) => (
        <li className="candidate-option" key={candidate.videoId}>
          <button
            type="button"
            aria-pressed={candidate.videoId === selectedId}
            onClick={() => onSelect(candidate.videoId)}
          >
            {candidate.thumbnailUrl ? (
              <img
                className="video-thumb"
                src={candidate.thumbnailUrl}
                alt=""
                width={80}
                height={45}
                loading="lazy"
                decoding="async"
                referrerPolicy="no-referrer"
              />
            ) : (
              <span className="video-thumb" aria-hidden="true" />
            )}
            <span>
              {candidate.title}
              <span className="track-artists">
                {`${candidate.artists.join(', ')}, ${formatDuration(candidate.durationMs)}, ${Math.round(candidate.score * 100)}%`}
              </span>
            </span>
          </button>
          <a
            href={`https://www.youtube.com/watch?v=${encodeURIComponent(candidate.videoId)}`}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`Abrir ${candidate.title} no YouTube`}
          >
            Abrir
          </a>
        </li>
      ))}
    </ul>
  );
}
