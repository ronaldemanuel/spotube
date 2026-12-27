import { z } from 'zod';

/** Contrato HTTP entre o front (`src/`) e as functions (`api/`). */

export const MATCH_BATCH_SIZE = 5;

/** O embed do Spotify devolve no máximo esta quantidade de faixas. */
export const SPOTIFY_EMBED_TRACK_LIMIT = 100;

export const trackSchema = z.object({
  title: z.string().min(1).max(500),
  artists: z.array(z.string().min(1).max(300)).max(50),
  durationMs: z.number().int().nonnegative(),
  spotifyUri: z.string().max(200).optional(),
});

export const candidateSchema = z.object({
  videoId: z.string().min(1),
  title: z.string(),
  artists: z.array(z.string()),
  durationMs: z.number().nonnegative().optional(),
  kind: z.enum(['song', 'video']),
  thumbnailUrl: z.string().optional(),
  album: z.string().optional(),
  score: z.number(),
});

export const matchResultSchema = z.object({
  track: trackSchema,
  best: candidateSchema.optional(),
  confidence: z.number().min(0).max(1),
  candidates: z.array(candidateSchema),
  resolvedBy: z.enum(['score', 'llm', 'user']),
  error: z.string().optional(),
});

/** POST /api/spotify/playlist */
export const playlistRequestSchema = z.object({ url: z.string().min(1).max(500) });
export const playlistResponseSchema = z.object({
  id: z.string(),
  name: z.string(),
  coverUrl: z.string().optional(),
  tracks: z.array(trackSchema),
  /** true quando a playlist bateu no limite do embed e pode ter mais faixas. */
  possiblyTruncated: z.boolean(),
});
export type PlaylistRequest = z.infer<typeof playlistRequestSchema>;
export type PlaylistResponse = z.infer<typeof playlistResponseSchema>;

/** POST /api/match: `results` vem na mesma ordem de `tracks`. */
export const matchRequestSchema = z.object({
  tracks: z.array(trackSchema).min(1).max(MATCH_BATCH_SIZE),
});
export const matchResponseSchema = z.object({ results: z.array(matchResultSchema) });
export type MatchRequest = z.infer<typeof matchRequestSchema>;
export type MatchResponse = z.infer<typeof matchResponseSchema>;

export const apiErrorCodeSchema = z.enum([
  'bad_request', // 400: body inválido
  'invalid_url', // 400: não é link de playlist do Spotify
  'not_found', // 404: playlist inexistente ou privada
  'upstream_changed', // 502: a resposta externa mudou de formato
  'upstream_blocked', // 502: o serviço externo recusou as requisições
  'upstream_unavailable', // 502: rede, timeout ou 5xx externo
  'internal', // 500
]);
export type ApiErrorCode = z.infer<typeof apiErrorCodeSchema>;

/** Toda resposta não-2xx tem este formato; `message` é em português e pode ir direto para a tela. */
export const apiErrorSchema = z.object({
  error: z.object({ code: apiErrorCodeSchema, message: z.string() }),
});
export type ApiError = z.infer<typeof apiErrorSchema>;
