import { z } from 'zod';
import type { PlaylistResponse } from '../../shared/api.js';
import { SPOTIFY_EMBED_TRACK_LIMIT, trackSchema } from '../../shared/api.js';
import type { Track } from '../../shared/types.js';

export class SpotifyEmbedError extends Error {
  readonly code: 'not_found' | 'upstream_changed';

  constructor(code: 'not_found' | 'upstream_changed', message: string) {
    super(message);
    this.name = 'SpotifyEmbedError';
    this.code = code;
  }
}

const NEXT_DATA_PATTERN = /<script[^>]*\sid="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/;

const notFoundSchema = z.object({
  props: z.object({ pageProps: z.object({ status: z.literal(404) }) }),
});

const coverArtSchema = z
  .object({
    sources: z.array(z.object({ url: z.string() })).optional(),
  })
  .optional();

const entitySchema = z.object({
  type: z.literal('playlist'),
  name: z.string(),
  id: z.string(),
  coverArt: coverArtSchema,
  trackList: z.array(z.unknown()),
});

const nextDataSchema = z.object({
  props: z.object({
    pageProps: z.object({
      state: z.object({ data: z.object({ entity: entitySchema }) }),
    }),
  }),
});

const itemTypeSchema = z.object({ entityType: z.string() });

const trackItemSchema = z.object({
  uri: z.string().optional(),
  // Obrigatórios: se o Spotify renomear um campo, todas as faixas falham e o erro aparece.
  title: z.string(),
  subtitle: z.string(),
  duration: z.number(),
  entityType: z.literal('track'),
});

/** O embed usa NBSP dentro dos textos; o padrão do projeto é espaço comum. */
function normalizeText(value: string): string {
  return value.replace(/\u00a0/g, ' ').trim();
}

/** Artistas são separados só por vírgula + NBSP; "Earth, Wind & Fire" continua um nome só. */
function splitArtists(subtitle: string): string[] {
  return subtitle
    .split(',\u00a0')
    .map(normalizeText)
    .filter((name) => name.length > 0);
}

export function parseSpotifyEmbed(html: string): PlaylistResponse {
  const match = NEXT_DATA_PATTERN.exec(html);
  if (!match) {
    throw new SpotifyEmbedError('upstream_changed', 'Não encontramos os dados da playlist no Spotify.');
  }

  let json: unknown;
  try {
    json = JSON.parse(match[1] ?? '');
  } catch {
    throw new SpotifyEmbedError('upstream_changed', 'Os dados da playlist no Spotify vieram inválidos.');
  }

  if (notFoundSchema.safeParse(json).success) {
    throw new SpotifyEmbedError('not_found', 'Playlist não encontrada ou privada.');
  }

  const parsed = nextDataSchema.safeParse(json);
  if (!parsed.success) {
    throw new SpotifyEmbedError('upstream_changed', 'O formato da playlist no Spotify mudou.');
  }
  const entity = parsed.data.props.pageProps.state.data.entity;

  const tracks: Track[] = [];
  let invalidItems = 0;

  for (const item of entity.trackList) {
    const typed = itemTypeSchema.safeParse(item);
    if (!typed.success) {
      invalidItems++;
      continue;
    }
    if (typed.data.entityType !== 'track') {
      continue;
    }

    const trackItem = trackItemSchema.safeParse(item);
    if (!trackItem.success) {
      invalidItems++;
      continue;
    }

    const title = normalizeText(trackItem.data.title);
    if (title.length === 0) {
      continue;
    }

    const checked = trackSchema.safeParse({
      title,
      artists: splitArtists(trackItem.data.subtitle),
      durationMs: trackItem.data.duration,
      ...(trackItem.data.uri !== undefined ? { spotifyUri: trackItem.data.uri } : {}),
    });
    if (!checked.success) {
      invalidItems++;
      continue;
    }
    tracks.push(checked.data);
  }

  if (entity.trackList.length > 0 && tracks.length === 0 && invalidItems > 0) {
    throw new SpotifyEmbedError('upstream_changed', 'Nenhuma faixa da playlist pôde ser lida.');
  }

  const coverUrl = entity.coverArt?.sources?.[0]?.url;

  return {
    id: entity.id,
    name: entity.name,
    ...(coverUrl !== undefined ? { coverUrl } : {}),
    tracks,
    possiblyTruncated: entity.trackList.length >= SPOTIFY_EMBED_TRACK_LIMIT,
  };
}
