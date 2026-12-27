import type { Candidate, MatchResult, RawCandidate, Track } from './types.js';
import { cleanTitle, normalizeText, splitArtistNames } from './normalize.js';
import { durationScore, textSimilarity } from './similarity.js';
import { extractVersions } from './version.js';
import type { VersionTag } from './version.js';

const WEIGHT_TITLE = 0.44;
const WEIGHT_ARTIST = 0.34;
const WEIGHT_DURATION = 0.19;
const SONG_BONUS = 0.03;

// Acima disto dois nomes de artista são considerados o mesmo.
const ARTIST_MATCH_MIN = 0.85;
const MAIN_ARTIST_BASE = 0.85;
const MAIN_ARTIST_EXTRA = 0.15;
const OTHER_ARTIST_ONLY = 0.5;
// Canal de terceiros que só cita o artista no título: pode ser o certo, mas merece revisão.
const TITLE_ONLY_ARTIST_FACTOR = 0.75;

const TITLE_MIN = 0.6;

const VERSION_MISMATCH_FACTOR = 0.55;
const VERSION_ONE_SIDE_PENALTY = 0.02;
// Versões de mesma gravação que só mudam o masterizado não contam como diferença de versão.
const IGNORED_VERSION_TAGS: ReadonlySet<VersionTag> = new Set<VersionTag>(['remaster', 'radio_edit']);

const CAP_NO_ARTIST = 0.55;
const CAP_WEAK_TITLE = 0.55;
const CAP_DURATION_MISMATCH = 0.75;
const DURATION_MISMATCH_MIN = 0.1;

const TOP_N = 5;

// Finais soltos de vídeos do YouTube que não fazem parte do título da música.
const TRAILING_YOUTUBE_SUFFIXES: readonly RegExp[] = [
  /[\s/]*(\d{4}\s*\/\s*)?live (at|in|on) .*$/i,
  /\s+ao vivo$/i,
  /\s+(sped up|slowed( \+ reverb)?|karaoke( version)?)$/i,
];

/** Nota 0..1 de um candidato para a faixa. */
export function scoreCandidate(track: Track, candidate: RawCandidate): number {
  const title = titleScore(track, candidate);
  const artist = artistScore(track, candidate);
  const duration = durationScore(track.durationMs, candidate.durationMs);

  let score =
    WEIGHT_TITLE * title +
    WEIGHT_ARTIST * artist +
    WEIGHT_DURATION * duration +
    (candidate.kind === 'song' ? SONG_BONUS : 0);

  const trackVersions = extractVersions(track.title);
  const candidateVersions = extractVersions(candidate.title);
  if (
    !sameVersions(withoutIgnored(trackVersions), withoutIgnored(candidateVersions))
  ) {
    score *= VERSION_MISMATCH_FACTOR;
  } else if (
    [...IGNORED_VERSION_TAGS].some(
      (tag) => trackVersions.has(tag) !== candidateVersions.has(tag),
    )
  ) {
    score -= VERSION_ONE_SIDE_PENALTY;
  }

  if (artist === 0) {
    score = Math.min(score, CAP_NO_ARTIST);
  }
  if (title < TITLE_MIN) {
    // Outra música do mesmo artista não pode passar do limiar de revisão.
    score = Math.min(score, CAP_WEAK_TITLE);
  }
  if (
    candidate.durationMs !== undefined &&
    track.durationMs > 0 &&
    duration < DURATION_MISMATCH_MIN
  ) {
    score = Math.min(score, CAP_DURATION_MISMATCH);
  }

  return Math.min(1, Math.max(0, score));
}

/**
 * Ordena por nota e devolve o top 5 (sem videoId repetido).
 * `best` é o primeiro e `confidence` a nota dele; sem candidatos, `best` fica ausente e `confidence` é 0.
 */
export function rankCandidates(track: Track, candidates: RawCandidate[]): MatchResult {
  const scored: Candidate[] = candidates.map((candidate) => ({
    ...candidate,
    score: scoreCandidate(track, candidate),
  }));
  const sorted = [...scored].sort((a, b) => compareCandidates(track, a, b));

  const seen = new Set<string>();
  const top: Candidate[] = [];
  for (const candidate of sorted) {
    if (seen.has(candidate.videoId)) {
      continue;
    }
    seen.add(candidate.videoId);
    top.push(candidate);
    if (top.length === TOP_N) {
      break;
    }
  }

  const best = top[0];
  if (best === undefined) {
    return { track, confidence: 0, candidates: [], resolvedBy: 'score' };
  }
  return { track, best, confidence: best.score, candidates: top, resolvedBy: 'score' };
}

function compareCandidates(track: Track, a: Candidate, b: Candidate): number {
  if (a.score !== b.score) {
    return b.score - a.score;
  }
  // Infinity - Infinity daria NaN; comparar com < evita isso.
  const gapA = durationGap(track, a);
  const gapB = durationGap(track, b);
  if (gapA !== gapB) {
    return gapA < gapB ? -1 : 1;
  }
  return 0;
}

function durationGap(track: Track, candidate: RawCandidate): number {
  if (candidate.durationMs === undefined) {
    return Infinity;
  }
  return Math.abs(track.durationMs - candidate.durationMs);
}

function titleScore(track: Track, candidate: RawCandidate): number {
  const target = cleanTitle(track.title);
  let best = 0;
  for (const variant of titleVariants(track, candidate)) {
    best = Math.max(best, textSimilarity(target, variant));
  }
  return best;
}

function titleVariants(track: Track, candidate: RawCandidate): string[] {
  const cleaned = cleanTitle(candidate.title);
  const variants = [cleaned, stripTrailingSuffixes(cleaned)];

  // Vídeos tipo "Artista - Música": o lado que não é o artista também é candidato a título.
  if (candidate.kind === 'video' && candidate.title.includes(' - ')) {
    const trackArtists = track.artists.flatMap(artistOptions);
    const sides = candidate.title
      .split(' - ')
      .map((side) => side.trim())
      .filter((side) => side !== '')
      .map((side) => ({
        side,
        isArtist: trackArtists.some(
          (artist) => textSimilarity(side, artist) >= ARTIST_MATCH_MIN,
        ),
      }));
    if (sides.some((entry) => entry.isArtist)) {
      for (const entry of sides) {
        if (!entry.isArtist) {
          variants.push(cleanTitle(entry.side));
        }
      }
    }
  }

  return variants.filter((variant) => variant !== '');
}

function stripTrailingSuffixes(title: string): string {
  let stripped = title;
  for (const pattern of TRAILING_YOUTUBE_SUFFIXES) {
    stripped = stripped.replace(pattern, '');
  }
  return stripped.trim();
}

function artistScore(track: Track, candidate: RawCandidate): number {
  const names = track.artists.map((name) => name.trim()).filter((name) => name !== '');
  const [main, ...others] = names;
  if (main === undefined) {
    return 0;
  }

  const candidateOptions = candidateArtistOptions(candidate.artists);
  // Só vídeos trazem o artista no título (canal genérico, "Artista - Música").
  const videoTitle = candidate.kind === 'video' ? candidate.title : undefined;
  const mainMatches = artistMatches(main, candidateOptions, videoTitle);
  const channelFactor =
    mainMatches && !artistMatches(main, candidateOptions, undefined) ? TITLE_ONLY_ARTIST_FACTOR : 1;

  if (others.length === 0) {
    return mainMatches ? channelFactor : 0;
  }

  const othersMatched = others.filter((name) =>
    artistMatches(name, candidateOptions, videoTitle),
  ).length;
  if (mainMatches) {
    return channelFactor * (MAIN_ARTIST_BASE + MAIN_ARTIST_EXTRA * (othersMatched / others.length));
  }
  return othersMatched > 0 ? OTHER_ARTIST_ONLY : 0;
}

function artistOptions(name: string): string[] {
  return [name, ...splitArtistNames(name)]
    .map((option) => option.trim())
    .filter((option) => option !== '');
}

function candidateArtistOptions(names: string[]): string[] {
  return names.flatMap((name) =>
    artistOptions(name.replace(/\s+-\s+Topic$/i, '').replace(/\s*VEVO$/i, '').trim()),
  );
}

function artistMatches(
  name: string,
  candidateOptions: string[],
  videoTitle: string | undefined,
): boolean {
  const matchesName = artistOptions(name).some((option) =>
    candidateOptions.some(
      (candidateOption) => textSimilarity(option, candidateOption) >= ARTIST_MATCH_MIN,
    ),
  );
  if (matchesName || videoTitle === undefined) {
    return matchesName;
  }

  const needle = normalizeText(name);
  return needle !== '' && ` ${normalizeText(videoTitle)} `.includes(` ${needle} `);
}

function withoutIgnored(versions: Set<VersionTag>): Set<VersionTag> {
  return new Set([...versions].filter((tag) => !IGNORED_VERSION_TAGS.has(tag)));
}

function sameVersions(a: Set<VersionTag>, b: Set<VersionTag>): boolean {
  return a.size === b.size && [...a].every((tag) => b.has(tag));
}
