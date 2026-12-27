import { describe, expect, it } from 'vitest';
import { parseSpotifyPlaylistId } from './spotify-url.js';

const ID = '37i9dQZF1DXcBWIGoYBM5M';

const casosAceitos: Array<[string, string]> = [
  ['URL padrão', `https://open.spotify.com/playlist/${ID}`],
  ['URL com query si', `https://open.spotify.com/playlist/${ID}?si=abc123`],
  ['URL com prefixo intl-pt', `https://open.spotify.com/intl-pt/playlist/${ID}`],
  ['URL com prefixo intl-xx', `https://open.spotify.com/intl-de/playlist/${ID}`],
  ['URL com prefixo intl-xx-YY', `https://open.spotify.com/intl-pt-BR/playlist/${ID}`],
  ['URL de embed', `https://open.spotify.com/embed/playlist/${ID}`],
  ['URL com barra final', `https://open.spotify.com/playlist/${ID}/`],
  ['URL com barra final e query', `https://open.spotify.com/playlist/${ID}/?si=x`],
  ['URL com fragmento', `https://open.spotify.com/playlist/${ID}#faixas`],
  ['URL com query e fragmento', `https://open.spotify.com/playlist/${ID}?si=x#faixas`],
  ['URL em http', `http://open.spotify.com/playlist/${ID}`],
  ['URL sem protocolo', `open.spotify.com/playlist/${ID}`],
  ['URI spotify:playlist', `spotify:playlist:${ID}`],
  ['URL com espaços nas pontas', `  https://open.spotify.com/playlist/${ID}  `],
  ['URL com quebras de linha nas pontas', `\n\nhttps://open.spotify.com/playlist/${ID}\n`],
];

const casosRecusados: Array<[string, string]> = [
  ['URL de álbum', 'https://open.spotify.com/album/4aawyAB9vmqN3uQ7FDsOD5'],
  ['URL de faixa', 'https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT'],
  ['URL de artista', 'https://open.spotify.com/artist/0OdUWJ0sBjDrqHygGUXeCF'],
  ['URI de faixa', 'spotify:track:4cOdK2wGLETKBW3PvgPWqT'],
  ['URI de álbum', 'spotify:album:4aawyAB9vmqN3uQ7FDsOD5'],
  ['host com sufixo malicioso', `https://open.spotify.com.evil.com/playlist/${ID}`],
  ['outro host', `https://evil.com/playlist/${ID}`],
  ['host no caminho de outro host', `evil.com/open.spotify.com/playlist/${ID}`],
  ['userinfo com host falso', `https://evil.com@open.spotify.com/playlist/${ID}`],
  ['userinfo com host falso sem barra', `https://open.spotify.com@evil.com/playlist/${ID}`],
  ['ID com 21 caracteres', 'https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5'],
  ['ID com 23 caracteres', 'https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5Mx'],
  ['ID com símbolo', 'https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM-'],
  ['ID com símbolo de sublinhado', 'https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYB_5M'],
  ['segmento extra após o ID', `https://open.spotify.com/playlist/${ID}/abc`],
  ['protocolo ftp', `ftp://open.spotify.com/playlist/${ID}`],
  ['texto qualquer', 'minha playlist legal'],
  ['string vazia', ''],
  ['somente espaços', '     '],
  ['URI de playlist com ID curto', 'spotify:playlist:37i9dQZF1DXcBWIGoYBM5'],
];

describe('parseSpotifyPlaylistId', () => {
  it.each(casosAceitos)('aceita %s e devolve o ID', (_descricao, entrada) => {
    expect(parseSpotifyPlaylistId(entrada)).toBe(ID);
  });

  it.each(casosRecusados)('recusa %s e devolve null', (_descricao, entrada) => {
    expect(parseSpotifyPlaylistId(entrada)).toBeNull();
  });
});
