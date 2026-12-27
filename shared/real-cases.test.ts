import { describe, expect, it } from 'vitest';
import { confidenceLevel } from './confidence.js';
import { scoreCandidate } from './score.js';
import type { RawCandidate, Track } from './types.js';

/** Casamentos errados ou mal pontuados encontrados com playlists reais. */
const track = (title: string, artist: string, seconds: number): Track => ({
  title,
  artists: [artist],
  durationMs: seconds * 1000,
});
const song = (title: string, artist: string, seconds: number): RawCandidate => ({
  videoId: 'v',
  title,
  artists: [artist],
  durationMs: seconds * 1000,
  kind: 'song',
});
const level = (t: Track, c: RawCandidate) => confidenceLevel(scoreCandidate(t, c));

describe('casos reais', () => {
  it('regravação não passa como a gravação original', () => {
    const original = track('Total Eclipse of the Heart', 'Bonnie Tyler', 267);
    expect(level(original, song('Total Eclipse of the Heart (Re-Recorded)', 'Bonnie Tyler', 275))).toBe('low');
  });

  it("Taylor's Version só casa com Taylor's Version", () => {
    const original = track('Love Story', 'Taylor Swift', 235);
    const version = track("Love Story (Taylor's Version)", 'Taylor Swift', 235);
    expect(level(original, song("Love Story (Taylor's Version)", 'Taylor Swift', 235))).toBe('low');
    expect(level(version, song('Love Story', 'Taylor Swift', 235))).toBe('low');
    expect(level(version, song('Love Story (Taylor’s Version)', 'Taylor Swift', 235))).toBe('high');
  });

  it('vídeo de letra em canal de terceiros fica para conferir', () => {
    const t = track('Against All Odds (Take a Look at Me Now) - 2016 Remaster', 'Phil Collins', 206);
    const c: RawCandidate = {
      ...song('Phil Collins - Against All Odds (Lyrics)', 'Young Pilgrim Music', 206),
      kind: 'video',
    };
    expect(level(t, c)).toBe('medium');
  });

  it('"Single Version" em sufixo ou entre parênteses é equivalente', () => {
    const t = track('Smooth Operator - Single Version', 'Sade', 258);
    expect(scoreCandidate(t, song('Smooth Operator (Single Version)', 'Sade', 259))).toBeCloseTo(1);
  });
});
