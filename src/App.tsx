import { useEffect, useState } from 'react';
import { getHealth } from './lib/api';

type ApiStatus = 'checking' | 'ok' | 'offline';

export function App() {
  const [apiStatus, setApiStatus] = useState<ApiStatus>('checking');

  useEffect(() => {
    getHealth()
      .then(() => setApiStatus('ok'))
      .catch(() => setApiStatus('offline'));
  }, []);

  return (
    <main className="container">
      <h1>Spotube</h1>
      <p>Cole o link de uma playlist do Spotify para criar a playlist no YouTube.</p>

      <form className="url-form" onSubmit={(e) => e.preventDefault()}>
        <input
          type="url"
          placeholder="https://open.spotify.com/playlist/..."
          aria-label="Link da playlist do Spotify"
        />
        <button type="submit" disabled>
          Converter
        </button>
      </form>

      <p className="api-status" data-status={apiStatus}>
        API: {apiStatus === 'checking' ? 'verificando…' : apiStatus === 'ok' ? 'online' : 'offline (use pnpm dlx vercel dev)'}
      </p>
    </main>
  );
}
