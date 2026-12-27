import type { ApiErrorCode, PlaylistResponse } from '../../shared/api.js';
import { playlistRequestSchema, playlistResponseSchema } from '../../shared/api.js';
import { parseSpotifyPlaylistId } from '../../shared/spotify-url.js';
import { errorResponse } from '../_lib/http.js';
import { SpotifyEmbedError, parseSpotifyEmbed } from '../_lib/spotify-embed.js';

const EMBED_TIMEOUT_MS = 10_000;

// User-agent genérico de navegador: não identifica o projeto nem o usuário.
const BROWSER_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';

/** Mensagens em português: vão direto para a tela. */
const MESSAGES: Record<ApiErrorCode, string> = {
  bad_request: 'Envie o link da playlist do Spotify para continuarmos.',
  invalid_url:
    'Este não é um link de playlist do Spotify. Use o formato https://open.spotify.com/playlist/...',
  not_found:
    'Playlist não encontrada ou privada. Torne-a pública no Spotify e tente de novo.',
  upstream_blocked:
    'O Spotify recusou as requisições no momento. Aguarde alguns minutos e tente novamente.',
  upstream_unavailable:
    'Não foi possível falar com o Spotify agora. Tente novamente em instantes.',
  upstream_changed:
    'O Spotify mudou o formato da resposta, e o aplicativo precisa ser atualizado.',
  internal: 'Ocorreu um erro inesperado. Tente novamente.',
};

function fail(code: ApiErrorCode): Response {
  return errorResponse(code, MESSAGES[code]);
}

/** Falha já mapeada para um código de erro da API; lançada por `fetchEmbedHtml` e tratada em `POST`. */
class ApiFailure extends Error {
  readonly code: ApiErrorCode;

  constructor(code: ApiErrorCode) {
    super(code);
    this.name = 'ApiFailure';
    this.code = code;
  }
}

function statusToCode(status: number): ApiErrorCode {
  if (status === 404) {
    return 'not_found';
  }
  if (status === 403 || status === 429) {
    return 'upstream_blocked';
  }
  return 'upstream_unavailable';
}

async function fetchEmbedHtml(id: string): Promise<string> {
  let response: Response;
  try {
    response = await fetch(`https://open.spotify.com/embed/playlist/${id}`, {
      headers: { 'user-agent': BROWSER_USER_AGENT },
      signal: AbortSignal.timeout(EMBED_TIMEOUT_MS),
    });
  } catch {
    throw new ApiFailure('upstream_unavailable');
  }

  if (!response.ok) {
    throw new ApiFailure(statusToCode(response.status));
  }

  try {
    return await response.text();
  } catch {
    throw new ApiFailure('upstream_unavailable');
  }
}

export async function POST(request: Request): Promise<Response> {
  try {
    let json: unknown;
    try {
      json = await request.json();
    } catch {
      return fail('bad_request');
    }

    const body = playlistRequestSchema.safeParse(json);
    if (!body.success) {
      return fail('bad_request');
    }

    const id = parseSpotifyPlaylistId(body.data.url);
    if (id === null) {
      return fail('invalid_url');
    }

    const html = await fetchEmbedHtml(id);

    let playlist: PlaylistResponse;
    try {
      playlist = parseSpotifyEmbed(html);
    } catch (erro) {
      if (erro instanceof SpotifyEmbedError) {
        return fail(erro.code);
      }
      throw erro;
    }

    return Response.json(playlistResponseSchema.parse(playlist), { status: 200 });
  } catch (erro) {
    if (erro instanceof ApiFailure) {
      return fail(erro.code);
    }
    console.error('Falha inesperada em POST /api/spotify/playlist', erro);
    return fail('internal');
  }
}
