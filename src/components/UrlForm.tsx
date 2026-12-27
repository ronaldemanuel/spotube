import { useId, useRef, useState } from 'react';
import type { ChangeEvent, FormEvent } from 'react';
import { parseSpotifyPlaylistId } from '../../shared/spotify-url';

export type UrlFormProps = {
  onSubmit: (url: string) => void;
  busy?: boolean;
  initialValue?: string;
};

const MSG_VAZIO = 'Cole o link de uma playlist do Spotify.';
const MSG_INVALIDO =
  'Esse link não é de uma playlist do Spotify. Copie o link em Compartilhar → Copiar link da playlist.';

export function UrlForm({ onSubmit, busy = false, initialValue = '' }: UrlFormProps) {
  const inputId = useId();
  const errorId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [value, setValue] = useState(initialValue);
  const [error, setError] = useState<string | null>(null);

  function handleChange(event: ChangeEvent<HTMLInputElement>) {
    setValue(event.target.value);
    // O erro some assim que a pessoa volta a digitar, sem esperar um novo envio.
    setError(null);
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) {
      return;
    }

    const texto = value.trim();
    if (texto === '') {
      setError(MSG_VAZIO);
      inputRef.current?.focus();
      return;
    }

    if (parseSpotifyPlaylistId(texto) === null) {
      setError(MSG_INVALIDO);
      inputRef.current?.focus();
      return;
    }

    onSubmit(texto);
  }

  return (
    <form className="url-form" noValidate onSubmit={handleSubmit}>
      <div className="field">
        <label className="field-label" htmlFor={inputId}>
          Link da playlist do Spotify
        </label>
        <div className="url-form-row">
          <input
            ref={inputRef}
            id={inputId}
            type="url"
            name="url"
            inputMode="url"
            autoComplete="off"
            spellCheck={false}
            placeholder="https://open.spotify.com/playlist/…"
            value={value}
            onChange={handleChange}
            aria-invalid={error === null ? undefined : 'true'}
            aria-describedby={error === null ? undefined : errorId}
          />
          <button type="submit" className="btn-primary" disabled={busy}>
            {busy ? 'Lendo…' : 'Converter'}
          </button>
        </div>
        {error !== null && (
          <p className="field-error" id={errorId}>
            {error}
          </p>
        )}
      </div>
      <p className="field-hint">A playlist precisa ser pública.</p>
    </form>
  );
}
