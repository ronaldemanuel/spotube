import { useId, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import type { PlaylistDraft, Privacy } from '../../lib/job-types';

export type PlaylistFormProps = {
  defaultTitle: string;
  defaultDescription?: string;
  trackCount: number;
  estimatedUnits: number;
  dailyLimit: number;
  busy?: boolean;
  /** Uma nova busca de faixas está em andamento: não dá para criar ainda. */
  waiting?: boolean;
  onSubmit: (draft: PlaylistDraft) => void;
  onBack?: () => void;
};

const TITLE_MAX = 150;
const DESCRIPTION_MAX = 5000;
const FORBIDDEN_CHARS = /[<>]/;

const PRIVACY_OPTIONS: { value: Privacy; label: string }[] = [
  { value: 'private', label: 'Privada' },
  { value: 'unlisted', label: 'Não listada' },
  { value: 'public', label: 'Pública' },
];

type Errors = { title?: string; description?: string };

function validate(title: string, description: string): Errors {
  const errors: Errors = {};
  if (title === '') {
    errors.title = 'Dê um nome à playlist.';
  } else if (title.length > TITLE_MAX) {
    errors.title = 'O nome pode ter no máximo 150 caracteres.';
  } else if (FORBIDDEN_CHARS.test(title)) {
    errors.title = 'O YouTube não aceita os caracteres < e >.';
  }
  if (description.length > DESCRIPTION_MAX) {
    errors.description = 'A descrição pode ter no máximo 5.000 caracteres.';
  } else if (FORBIDDEN_CHARS.test(description)) {
    errors.description = 'O YouTube não aceita os caracteres < e >.';
  }
  return errors;
}

function formatNumber(value: number): string {
  return value.toLocaleString('pt-BR');
}

export function PlaylistForm({
  defaultTitle,
  defaultDescription = '',
  trackCount,
  estimatedUnits,
  dailyLimit,
  busy = false,
  waiting = false,
  onSubmit,
  onBack,
}: PlaylistFormProps) {
  const id = useId();
  const headingId = `${id}-heading`;
  const titleId = `${id}-title`;
  const titleErrorId = `${id}-title-error`;
  const descriptionId = `${id}-description`;
  const descriptionErrorId = `${id}-description-error`;

  const [title, setTitle] = useState(defaultTitle);
  const [description, setDescription] = useState(defaultDescription);
  const [privacy, setPrivacy] = useState<Privacy>('private');
  const [errors, setErrors] = useState<Errors>({});
  // Voltar descarta a revisão feita à mão, então pede um segundo clique.
  const [confirmingBack, setConfirmingBack] = useState(false);
  const titleRef = useRef<HTMLInputElement>(null);
  const descriptionRef = useRef<HTMLTextAreaElement>(null);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmedTitle = title.trim();
    const trimmedDescription = description.trim();
    const next = validate(trimmedTitle, trimmedDescription);
    setErrors(next);
    if (next.title) {
      titleRef.current?.focus();
      return;
    }
    if (next.description) {
      descriptionRef.current?.focus();
      return;
    }
    onSubmit({ title: trimmedTitle, description: trimmedDescription, privacy });
  }

  const overLimit = estimatedUnits > dailyLimit;
  const trackLabel = trackCount === 1 ? 'faixa' : 'faixas';

  return (
    <form className="card playlist-form" noValidate aria-labelledby={headingId} onSubmit={handleSubmit}>
      <h2 id={headingId}>Criar no YouTube</h2>

      <div className="field">
        <label className="field-label" htmlFor={titleId}>
          Nome
        </label>
        <input
          ref={titleRef}
          id={titleId}
          type="text"
          name="title"
          autoComplete="off"
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          aria-invalid={Boolean(errors.title)}
          aria-describedby={errors.title ? titleErrorId : undefined}
        />
        {errors.title && (
          <p className="field-error" id={titleErrorId}>
            {errors.title}
          </p>
        )}
      </div>

      <div className="field">
        <label className="field-label" htmlFor={descriptionId}>
          Descrição
        </label>
        <textarea
          ref={descriptionRef}
          id={descriptionId}
          name="description"
          rows={3}
          value={description}
          onChange={(event) => setDescription(event.target.value)}
          aria-invalid={Boolean(errors.description)}
          aria-describedby={errors.description ? descriptionErrorId : undefined}
        />
        {errors.description && (
          <p className="field-error" id={descriptionErrorId}>
            {errors.description}
          </p>
        )}
      </div>

      <fieldset>
        <legend>Privacidade</legend>
        <div className="radio-group">
          {PRIVACY_OPTIONS.map((option) => (
            <label key={option.value} className="radio-option">
              <input
                type="radio"
                name="privacy"
                value={option.value}
                checked={privacy === option.value}
                onChange={() => setPrivacy(option.value)}
              />
              {option.label}
            </label>
          ))}
        </div>
      </fieldset>

      <p className="estimate">
        {`${formatNumber(trackCount)} ${trackLabel}. Custo estimado: ${formatNumber(estimatedUnits)} de ${formatNumber(dailyLimit)} unidades diárias do YouTube.`}
      </p>

      {overLimit && (
        <div className="notice notice-warning" role="status">
          <p className="notice-body">
            Passa do limite diário. A criação vai pausar no meio e você continua depois da meia-noite no horário do
            Pacífico.
          </p>
        </div>
      )}

      {trackCount === 0 && <p className="field-hint">Nenhuma faixa selecionada.</p>}
      {waiting && <p className="field-hint">Aguarde a nova busca terminar.</p>}

      <div className="actions">
        <button type="submit" className="btn-primary" disabled={busy || waiting || trackCount === 0}>
          {busy ? 'Criando…' : 'Criar playlist'}
        </button>
        {onBack && (
          <button
            type="button"
            className="btn-quiet"
            onClick={() => (confirmingBack ? onBack() : setConfirmingBack(true))}
            onBlur={() => setConfirmingBack(false)}
          >
            {confirmingBack ? 'Descartar a revisão e começar de novo' : 'Começar de novo'}
          </button>
        )}
      </div>
    </form>
  );
}
