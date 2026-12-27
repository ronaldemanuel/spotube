// Aceita URL (http/https opcional, prefixo intl-xx[-YY], /embed/, barra final, query e fragmento)
// ou URI spotify:playlist:{id}. A âncora ^ no host impede "open.spotify.com.evil.com" e
// "evil.com/open.spotify.com/...", e $ impede segmentos extras no caminho.
const SPOTIFY_PLAYLIST_URL_RE =
  /^(?:https?:\/\/)?open\.spotify\.com\/(?:intl-[a-zA-Z]{2}(?:-[a-zA-Z]{2})?\/)?(?:embed\/)?playlist\/([A-Za-z0-9]{22})\/?(?:\?[^#\s]*)?(?:#\S*)?$/;

const SPOTIFY_PLAYLIST_URI_RE = /^spotify:playlist:([A-Za-z0-9]{22})$/;

export function parseSpotifyPlaylistId(input: string): string | null {
  const texto = input.trim();
  if (texto === '') {
    return null;
  }

  const porUrl = SPOTIFY_PLAYLIST_URL_RE.exec(texto);
  if (porUrl) {
    return porUrl[1] ?? null;
  }

  const porUri = SPOTIFY_PLAYLIST_URI_RE.exec(texto);
  if (porUri) {
    return porUri[1] ?? null;
  }

  return null;
}
