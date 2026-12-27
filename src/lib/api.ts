import type { z } from 'zod';
import type { HealthResponse, MatchResult, Track } from '../../shared/types';
import {
  apiErrorSchema,
  matchResponseSchema,
  playlistResponseSchema,
  type ApiErrorCode,
  type PlaylistResponse,
} from '../../shared/api';

const UNAVAILABLE_MESSAGE = 'Não foi possível falar com o servidor. Verifique sua conexão e tente de novo.';
const UNEXPECTED_MESSAGE = 'O servidor respondeu de um jeito inesperado. Tente de novo em instantes.';

export class ApiRequestError extends Error {
  readonly code: ApiErrorCode;

  constructor(code: ApiErrorCode, message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'ApiRequestError';
    this.code = code;
  }
}

export async function getHealth(): Promise<HealthResponse> {
  const res = await fetch('/api/health');
  if (!res.ok) throw new Error(`Health check falhou: ${res.status}`);
  return (await res.json()) as HealthResponse;
}

export function fetchPlaylist(url: string, signal?: AbortSignal): Promise<PlaylistResponse> {
  return postJson('/api/spotify/playlist', { url }, playlistResponseSchema, signal);
}

export async function matchTracks(tracks: Track[], signal?: AbortSignal): Promise<MatchResult[]> {
  const body = await postJson('/api/match', { tracks }, matchResponseSchema, signal);
  return body.results;
}

/** Erro de abort deve chegar a quem chamou como veio, sem embrulhar. */
function isAbortError(error: unknown, signal?: AbortSignal): boolean {
  if (signal?.aborted) return true;
  return typeof error === 'object' && error !== null && 'name' in error && error.name === 'AbortError';
}

async function postJson<S extends z.ZodType>(
  path: string,
  body: unknown,
  schema: S,
  signal?: AbortSignal,
): Promise<z.output<S>> {
  let res: Response;
  try {
    res = await fetch(path, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal,
    });
  } catch (error) {
    if (isAbortError(error, signal)) throw error;
    throw new ApiRequestError('upstream_unavailable', UNAVAILABLE_MESSAGE, { cause: error });
  }

  let json: unknown;
  try {
    json = await readJson(res);
  } catch (error) {
    if (isAbortError(error, signal)) throw error;
    if (error instanceof ApiRequestError) throw error;
    throw new ApiRequestError('upstream_unavailable', UNAVAILABLE_MESSAGE, { cause: error });
  }

  if (!res.ok) {
    const parsedError = apiErrorSchema.safeParse(json);
    if (!parsedError.success) throw new ApiRequestError('internal', UNEXPECTED_MESSAGE);
    throw new ApiRequestError(parsedError.data.error.code, parsedError.data.error.message);
  }

  const parsed = schema.safeParse(json);
  if (!parsed.success) throw new ApiRequestError('internal', UNEXPECTED_MESSAGE, { cause: parsed.error });
  return parsed.data;
}

/** Lê o corpo como texto e faz o parse; corpo que não é JSON vira erro interno. */
async function readJson(res: Response): Promise<unknown> {
  const text = await res.text();
  try {
    return JSON.parse(text) as unknown;
  } catch (error) {
    throw new ApiRequestError('internal', UNEXPECTED_MESSAGE, { cause: error });
  }
}
