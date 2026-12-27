import { z } from 'zod';
import type { RawCandidate } from '../../shared/types.js';

/** Largura mínima preferida para a thumbnail; abaixo disso a imagem fica pixelada na lista. */
const MIN_THUMBNAIL_WIDTH = 120;

// Campos opcionais ficam `unknown` (e `.optional()`, pois no zod 4 chave `unknown` é obrigatória):
// cada um é validado isoladamente, para que um campo malformado não derrube o item inteiro.
const itemSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  artists: z.unknown().optional(),
  authors: z.unknown().optional(),
  duration: z.unknown().optional(),
  thumbnail: z.unknown().optional(),
  album: z.unknown().optional(),
});

const durationSchema = z.object({
  seconds: z.number().finite().nonnegative(),
});

const albumSchema = z.object({
  name: z.string().min(1),
});

const namedSchema = z.object({
  name: z.string(),
});

const thumbnailEntrySchema = z.object({
  url: z.string().min(1),
  width: z.number().finite(),
});

const thumbnailSchema = z.object({
  contents: z.array(z.unknown()),
});

/** Lê uma lista de `{ name }`, descartando entradas inválidas ou com nome vazio. */
function readNames(list: unknown): string[] {
  const entries = z.array(z.unknown()).safeParse(list);
  if (!entries.success) return [];

  return entries.data.flatMap((entry) => {
    const parsed = namedSchema.safeParse(entry);
    return parsed.success && parsed.data.name.trim() !== '' ? [parsed.data.name] : [];
  });
}

function readDurationMs(duration: unknown): number | undefined {
  const parsed = durationSchema.safeParse(duration);
  return parsed.success ? parsed.data.seconds * 1000 : undefined;
}

function readAlbum(album: unknown): string | undefined {
  const parsed = albumSchema.safeParse(album);
  return parsed.success ? parsed.data.name : undefined;
}

/**
 * Escolhe a menor thumbnail com largura >= 120px; se nenhuma atingir, a maior.
 * Entradas sem url ou sem largura numérica são ignoradas.
 */
function readThumbnailUrl(thumbnail: unknown): string | undefined {
  const parsed = thumbnailSchema.safeParse(thumbnail);
  if (!parsed.success) return undefined;

  const entries = parsed.data.contents.flatMap((entry) => {
    const result = thumbnailEntrySchema.safeParse(entry);
    return result.success ? [result.data] : [];
  });
  if (entries.length === 0) return undefined;

  const sorted = [...entries].sort((a, b) => a.width - b.width);
  const atLeastMin = sorted.find((entry) => entry.width >= MIN_THUMBNAIL_WIDTH);
  const chosen = atLeastMin ?? sorted[sorted.length - 1];
  return chosen?.url;
}

/**
 * Converte itens crus de uma busca do YouTube Music (youtubei.js) no tipo RawCandidate.
 * Itens sem `id` ou `title` válidos são pulados; campos opcionais malformados só são omitidos.
 */
export function mapSearchItems(items: unknown[], kind: 'song' | 'video'): RawCandidate[] {
  const mapped: RawCandidate[] = [];

  for (const item of items) {
    const parsed = itemSchema.safeParse(item);
    if (!parsed.success) continue;
    const raw = parsed.data;

    const candidate: RawCandidate = {
      videoId: raw.id,
      title: raw.title,
      artists: readNames(kind === 'song' ? raw.artists : raw.authors),
      kind,
    };

    const durationMs = readDurationMs(raw.duration);
    if (durationMs !== undefined) candidate.durationMs = durationMs;

    const thumbnailUrl = readThumbnailUrl(raw.thumbnail);
    if (thumbnailUrl !== undefined) candidate.thumbnailUrl = thumbnailUrl;

    if (kind === 'song') {
      const album = readAlbum(raw.album);
      if (album !== undefined) candidate.album = album;
    }

    mapped.push(candidate);
  }

  return mapped;
}
