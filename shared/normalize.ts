import type { Track } from './types.js';
import { extractVersions } from './version.js';

// Ruído de vídeo sem significado musical, já normalizado (sem acento, minúsculo).
const NOISE = new Set(
  [
    'Official Video',
    'Official Music Video',
    'Official Audio',
    'Lyric Video',
    'Official Lyric Video',
    'Lyrics',
    'HD',
    '4K',
    'Clipe Oficial',
    'Video Oficial',
    'Vídeo Oficial',
    'Áudio Oficial',
  ].map(normalizeText),
);

const PAREN_GROUP = /\s*[([]([^()[\]]*)[)\]]/g;
const FEAT_PREFIX = /^(?:featuring|feat|ft|with)\b/i;
const FEAT_SUFFIX = /\s+(?:featuring|feat|ft)\b\.?\s+\S.*$/i;
const ARTIST_SEPARATOR = /\s*,\s*|\s*&\s*|\s+x\s+|\s*\b(?:feat|ft)\.\s*/i;

/**
 * Forma comparável de um texto: sem acento, minúsculo, só letras e números separados por espaço.
 * Diacríticos latinos saem antes do NFC, que recompõe kana com dakuten e hangul.
 */
export function normalizeText(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .normalize('NFC')
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^\p{L}\p{N}\p{M}]+/gu, ' ')
    .trim();
}

/**
 * Remove o que não faz parte do título da música (feat., ruído de vídeo, marcadores de versão),
 * mantendo parênteses que são parte do nome.
 */
export function cleanTitle(title: string): string {
  const original = title.trim();
  let text = original.replace(PAREN_GROUP, (match: string, content: string) =>
    isRemovableParen(content.trim()) ? '' : match,
  );
  text = text.trim();

  // Remove do fim para o começo e para no primeiro sufixo que não é removível.
  for (;;) {
    const dash = text.lastIndexOf(' - ');
    if (dash > 0) {
      const segment = text.slice(dash + 3).trim();
      if (segment !== '' && isRemovableSuffix(segment)) {
        text = text.slice(0, dash).trim();
        continue;
      }
    }
    const feat = FEAT_SUFFIX.exec(text);
    if (feat && feat.index > 0) {
      text = text.slice(0, feat.index).trim();
      continue;
    }
    break;
  }

  const cleaned = text.replace(/\s+/g, ' ').trim();
  return cleaned === '' ? original : cleaned;
}

function isRemovableParen(content: string): boolean {
  return (
    FEAT_PREFIX.test(content) ||
    /^from\s.*["“”]/i.test(content) ||
    NOISE.has(normalizeText(content)) ||
    /^single version$/i.test(content) ||
    extractVersions(`x (${content})`).size > 0
  );
}

function isRemovableSuffix(segment: string): boolean {
  if (NOISE.has(normalizeText(segment))) return true;
  if (/^single version$/i.test(segment)) return true;
  if (/^from\s/i.test(segment) && /["“”]/.test(segment)) return true;
  if (/soundtrack$/i.test(segment)) return true;
  return extractVersions(`x (${segment})`).size > 0;
}

/** Divide um campo de artistas em nomes. "e"/"and" não separam, para não partir nomes de bandas. */
export function splitArtistNames(name: string): string[] {
  const names = name
    .split(ARTIST_SEPARATOR)
    .map((part) => part.trim())
    .filter((part) => part !== '');
  return names.length > 0 ? names : [name];
}

/** Texto de busca no YouTube Music: artista principal inteiro, título limpo e marcador de versão. */
export function buildSearchQuery(track: Track): string {
  const artist = (track.artists[0] ?? '').trim();
  const title = cleanTitle(track.title);
  const lowerTitle = track.title.toLowerCase();
  const normalizedTitle = normalizeText(title);

  const markers: string[] = [];
  for (const version of extractVersions(track.title)) {
    const marker = versionMarker(version, lowerTitle);
    if (marker !== undefined && !normalizedTitle.includes(normalizeText(marker))) {
      markers.push(marker);
    }
  }

  return [artist, title, ...markers].filter((part) => part !== '').join(' ');
}

function versionMarker(version: string, lowerTitle: string): string | undefined {
  switch (version) {
    case 'live':
      return lowerTitle.includes('ao vivo') ? 'ao vivo' : 'live';
    case 'acoustic':
      return lowerTitle.includes('acústic') ? 'acústico' : 'acoustic';
    case 'remix':
      return 'remix';
    case 'sped_up':
      return 'sped up';
    case 'slowed':
      return 'slowed';
    case 'instrumental':
      return 'instrumental';
    case 'cover':
      return 'cover';
    case 'karaoke':
      return 'karaoke';
    case 'demo':
      return 'demo';
    case 're_recorded':
      return /taylor['’]?s version/.test(lowerTitle) ? "Taylor's Version" : 're-recorded';
    default:
      return undefined;
  }
}
