export type ReviewToolbarProps = {
  included: number;
  total: number;
  attention: number;
  errors: number;
  onlyDoubtful: boolean;
  onOnlyDoubtfulChange: (value: boolean) => void;
  retrying: boolean;
  onRetryErrors: () => void;
};

export function ReviewToolbar({
  included,
  total,
  attention,
  errors,
  onlyDoubtful,
  onOnlyDoubtfulChange,
  retrying,
  onRetryErrors,
}: ReviewToolbarProps) {
  return (
    <div className="review-toolbar">
      <p className="review-counts" role="status">
        {included} de {total} faixas entram na playlist
      </p>
      <label className="filter-toggle">
        <input
          type="checkbox"
          checked={onlyDoubtful}
          onChange={(event) => onOnlyDoubtfulChange(event.target.checked)}
        />{' '}
        Só duvidosas ({attention})
      </label>
      {errors > 0 && (
        <button type="button" disabled={retrying} onClick={onRetryErrors}>
          {retrying ? 'Buscando…' : `Tentar de novo (${errors})`}
        </button>
      )}
    </div>
  );
}
