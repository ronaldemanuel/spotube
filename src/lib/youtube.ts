import { z } from 'zod';
import { YouTubeError } from './job-types';
import type { PlaylistDraft, YouTubeClient, YouTubeErrorKind } from './job-types';

const BASE_URL = 'https://www.googleapis.com/youtube/v3';

// Motivos conhecidos da API do YouTube/Google. Quando algum aparece na resposta
// de erro, ele decide o kind; o status HTTP só vale se nenhum for conhecido.
const REASON_KIND = new Map<string, YouTubeErrorKind>([
  ['quotaExceeded', 'quota'],
  ['dailyLimitExceeded', 'quota'],
  ['rateLimitExceeded', 'transient'],
  ['userRateLimitExceeded', 'transient'],
  // youtubeSignupRequired chega com status 401, por isso o motivo precisa vir antes do status.
  ['youtubeSignupRequired', 'no_channel'],
  ['channelNotFound', 'no_channel'],
  ['videoNotFound', 'video_unavailable'],
  ['videoNotAllowed', 'video_unavailable'],
  ['videoForbidden', 'video_unavailable'],
  ['videoUnavailable', 'video_unavailable'],
  ['videoPrivate', 'video_unavailable'],
  ['playlistNotFound', 'playlist_not_found'],
]);

const MESSAGES: Record<YouTubeErrorKind, string> = {
  unauthorized: 'Sessão do Google expirada ou sem permissão. Reconecte sua conta.',
  quota: 'Cota diária da API do YouTube esgotada. Tente novamente amanhã.',
  video_unavailable: 'Um vídeo não está disponível no YouTube (removido, privado ou não permitido em playlists).',
  playlist_not_found: 'A playlist não foi encontrada no YouTube. Ela pode ter sido apagada.',
  no_channel: 'A conta do Google não tem um canal no YouTube.',
  transient: 'Falha temporária ao falar com o YouTube. Tente novamente.',
  other: 'Erro inesperado do YouTube.',
};

const googleErrorSchema = z.object({
  error: z
    .object({
      code: z.number().optional(),
      message: z.string().optional(),
      errors: z.array(z.object({ reason: z.string().optional() })).optional(),
    })
    .optional(),
});

const idResponseSchema = z.object({ id: z.string() });

const playlistItemsPageSchema = z.object({
  items: z.array(z.object({ contentDetails: z.object({ videoId: z.string() }) })),
  nextPageToken: z.string().optional(),
});

function authHeaders(token: string): Record<string, string> {
  return { Authorization: `Bearer ${token}` };
}

function postInit(token: string, body: unknown): RequestInit {
  return {
    method: 'POST',
    headers: { ...authHeaders(token), 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  };
}

function getInit(token: string): RequestInit {
  return { method: 'GET', headers: authHeaders(token) };
}

async function send(fetchFn: typeof fetch, url: string, init: RequestInit): Promise<Response> {
  try {
    return await fetchFn(url, init);
  } catch (cause) {
    throw new YouTubeError('transient', MESSAGES.transient, { cause });
  }
}

async function readErrorBody(res: Response): Promise<unknown> {
  try {
    return JSON.parse(await res.text());
  } catch {
    // Corpo pode ser HTML (ex.: página de erro de proxy); então não há motivo a extrair.
    return undefined;
  }
}

function kindFromStatus(status: number): YouTubeErrorKind {
  if (status === 401) return 'unauthorized';
  if (status === 409 || status === 429 || status >= 500) return 'transient';
  return 'other';
}

async function httpError(res: Response): Promise<YouTubeError> {
  const parsed = googleErrorSchema.safeParse(await readErrorBody(res));
  const error = parsed.success ? parsed.data.error : undefined;

  let kind: YouTubeErrorKind | undefined;
  for (const { reason } of error?.errors ?? []) {
    kind = reason === undefined ? undefined : REASON_KIND.get(reason);
    if (kind) break;
  }
  kind ??= kindFromStatus(res.status);

  if (kind !== 'other') return new YouTubeError(kind, MESSAGES[kind]);

  const googleMessage = error?.message ? `: ${error.message}` : '.';
  return new YouTubeError(
    'other',
    `Erro inesperado do YouTube (HTTP ${res.status})${googleMessage}`,
  );
}

async function requestJson<T>(
  fetchFn: typeof fetch,
  url: string,
  init: RequestInit,
  schema: z.ZodType<T>,
): Promise<T> {
  const res = await send(fetchFn, url, init);
  if (!res.ok) throw await httpError(res);

  let body: unknown;
  try {
    body = await res.json();
  } catch (cause) {
    // Um 2xx com corpo truncado ou não-JSON costuma ser instabilidade, então é tentável.
    throw new YouTubeError('transient', MESSAGES.transient, { cause });
  }

  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    throw new YouTubeError('other', 'Resposta inesperada do YouTube.', { cause: parsed.error });
  }
  return parsed.data;
}

/** Cliente da YouTube Data API v3. `fetchFn` é injetável nos testes. */
export function createYouTubeClient(
  fetchFn: typeof fetch = (input, init) => fetch(input, init),
): YouTubeClient {
  return {
    async createPlaylist(token: string, draft: PlaylistDraft): Promise<string> {
      const body = {
        snippet: { title: draft.title, description: draft.description },
        status: { privacyStatus: draft.privacy },
      };
      const data = await requestJson(
        fetchFn,
        `${BASE_URL}/playlists?part=snippet,status`,
        postInit(token, body),
        idResponseSchema,
      );
      return data.id;
    },

    async insertItem(token: string, playlistId: string, videoId: string): Promise<void> {
      const body = {
        snippet: { playlistId, resourceId: { kind: 'youtube#video', videoId } },
      };
      await requestJson(
        fetchFn,
        `${BASE_URL}/playlistItems?part=snippet`,
        postInit(token, body),
        idResponseSchema,
      );
    },

    async listVideoIds(token: string, playlistId: string): Promise<string[]> {
      const videoIds: string[] = [];
      let pageToken: string | undefined;
      do {
        const url = new URL(`${BASE_URL}/playlistItems`);
        url.searchParams.set('part', 'contentDetails');
        url.searchParams.set('playlistId', playlistId);
        url.searchParams.set('maxResults', '50');
        if (pageToken !== undefined) url.searchParams.set('pageToken', pageToken);

        const page = await requestJson(
          fetchFn,
          url.toString(),
          getInit(token),
          playlistItemsPageSchema,
        );
        for (const item of page.items) videoIds.push(item.contentDetails.videoId);
        pageToken = page.nextPageToken;
      } while (pageToken !== undefined);
      return videoIds;
    },
  };
}
