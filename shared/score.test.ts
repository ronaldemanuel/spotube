import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { confidenceLevel } from './confidence.js';
import { rankCandidates, scoreCandidate } from './score.js';
import type { RawCandidate, Track } from './types.js';

const itemSchema = z.object({
  id: z.string(),
  title: z.string(),
  item_type: z.enum(['song', 'video']),
  artists: z.array(z.object({ name: z.string() })).optional(),
  authors: z.array(z.object({ name: z.string() })).optional(),
  duration: z.object({ seconds: z.number() }),
});

const fixtureSchema = z.object({
  songs: z.object({ contents: z.array(itemSchema) }),
  songsLive: z.object({ contents: z.array(itemSchema) }),
  videos: z.object({ contents: z.array(itemSchema) }),
});

type FixtureItem = z.infer<typeof itemSchema>;

function toCandidate(item: FixtureItem): RawCandidate {
  return {
    videoId: item.id,
    title: item.title,
    artists: (item.artists ?? item.authors ?? []).map((artist) => artist.name),
    durationMs: item.duration.seconds * 1000,
    kind: item.item_type,
  };
}

const raw: unknown = JSON.parse(
  readFileSync(new URL('../tests/fixtures/ytmusic-search.json', import.meta.url), 'utf8'),
);
const fixture = fixtureSchema.parse(raw);
const songs = fixture.songs.contents.map(toCandidate);
const songsLive = fixture.songsLive.contents.map(toCandidate);
const videos = fixture.videos.contents.map(toCandidate);

function requireById(list: RawCandidate[], videoId: string): RawCandidate {
  const found = list.find((candidate) => candidate.videoId === videoId);
  if (found === undefined) {
    throw new Error(`Candidato ${videoId} ausente na fixture`);
  }
  return found;
}

function track(title: string, artists: string[], durationMs: number): Track {
  return { title, artists, durationMs };
}

function candidate(overrides: Partial<RawCandidate>): RawCandidate {
  return {
    videoId: 'vid',
    title: '',
    artists: [],
    kind: 'song',
    ...overrides,
  };
}

describe('casos com a fixture do YouTube Music', () => {
  it('escolhe a versão remaster de "Hungry Like the Wolf" com confiança alta', () => {
    const result = rankCandidates(
      track('Hungry Like the Wolf - 2009 Remaster', ['Duran Duran'], 220626),
      songs,
    );

    expect(result.best?.videoId).toBe('DjcCQsRCHUs');
    expect(confidenceLevel(result.confidence)).toBe('high');
  });

  it('deixa a versão "US Remix" com confiança baixa', () => {
    const usRemix = requireById(songs, 'I3DZLdVMlhM');
    const score = scoreCandidate(track('Hungry Like the Wolf - 2009 Remaster', ['Duran Duran'], 220626), usRemix);

    expect(confidenceLevel(score)).toBe('low');
  });

  it('escolhe o ao vivo de "Tempo Perdido" da Legião Urbana, mesmo com o nome sem acento', () => {
    const result = rankCandidates(
      track('Tempo Perdido - Ao Vivo', ['Legião Urbana'], 251000),
      songsLive,
    );

    expect(result.best?.videoId).toBe('qFNYL-mHugU');
    expect(confidenceLevel(result.confidence)).toBe('high');
  });

  it('deixa o ao vivo de outro artista (Victor Cena) com confiança baixa', () => {
    const victorCena = requireById(songsLive, 'ex0RMFQbMTo');
    const score = scoreCandidate(track('Tempo Perdido - Ao Vivo', ['Legião Urbana'], 251000), victorCena);

    expect(confidenceLevel(score)).toBe('low');
  });

  it('não aceita versão ao vivo como a versão de estúdio de "Tempo Perdido"', () => {
    const liveOnly = songsLive.filter((candidate) => /ao vivo|live/i.test(candidate.title));
    const result = rankCandidates(track('Tempo Perdido', ['Legião Urbana'], 302000), liveOnly);

    expect(confidenceLevel(result.confidence)).toBe('low');
  });

  it('não escolhe "Lithium" para "About A Girl - Live" entre os vídeos', () => {
    const track1 = track('About A Girl - Live', ['Nirvana'], 217000);
    const lithium = requireById(videos, 'Z05qiPnLpMM');

    expect(confidenceLevel(scoreCandidate(track1, lithium))).not.toBe('high');
    const result = rankCandidates(track1, videos);
    expect(result.best?.videoId).not.toBe('Z05qiPnLpMM');
  });
});

describe('scoreCandidate', () => {
  it('aceita "Live Forever" do Oasis com a mesma gravação', () => {
    const score = scoreCandidate(
      track('Live Forever', ['Oasis'], 277000),
      candidate({ videoId: 'lf', title: 'Live Forever', artists: ['Oasis'], durationMs: 277000 }),
    );

    expect(confidenceLevel(score)).toBe('high');
  });

  it('aceita "See You Again" com feat. no título do candidato', () => {
    const t = track('See You Again', ['Tyler, The Creator', 'Kali Uchis'], 180000);
    const withFeat = candidate({
      title: 'See You Again (feat. Kali Uchis)',
      artists: ['Tyler, The Creator'],
      durationMs: 180000,
    });

    expect(confidenceLevel(scoreCandidate(t, withFeat))).toBe('high');
  });

  it('deixa "see you again (sped up)" de outro artista com confiança baixa', () => {
    const t = track('See You Again', ['Tyler, The Creator', 'Kali Uchis'], 180000);
    const spedUp = candidate({
      title: 'see you again (sped up)',
      artists: ['Outro Artista'],
      durationMs: 180000,
    });

    expect(confidenceLevel(scoreCandidate(t, spedUp))).toBe('low');
  });

  it('aceita "In the Air Tonight" com marcador de remaster na faixa', () => {
    const score = scoreCandidate(
      track('In the Air Tonight - 2015 Remaster', ['Phil Collins'], 337000),
      candidate({ title: 'In the Air Tonight', artists: ['Phil Collins'], durationMs: 337000 }),
    );

    expect(confidenceLevel(score)).toBe('high');
  });

  it('deixa karaokê de outro artista com confiança baixa', () => {
    const score = scoreCandidate(
      track('Live Forever', ['Oasis'], 277000),
      candidate({
        title: 'Live Forever (Karaoke Version)',
        artists: ['Karaoke Allstars'],
        durationMs: 277000,
      }),
    );

    expect(confidenceLevel(score)).toBe('low');
  });

  it('aceita título e artista em japonês iguais', () => {
    const score = scoreCandidate(
      track('夜に駆ける', ['YOASOBI'], 258000),
      candidate({ title: '夜に駆ける', artists: ['YOASOBI'], durationMs: 258000 }),
    );

    expect(confidenceLevel(score)).toBe('high');
  });

  it('aceita vídeo "Nirvana - Lithium" de canal qualquer com o artista só no título', () => {
    const score = scoreCandidate(
      track('Lithium', ['Nirvana'], 254000),
      candidate({
        title: 'Nirvana - Lithium',
        artists: ['Canal Qualquer'],
        kind: 'video',
        durationMs: 254000,
      }),
    );

    expect(confidenceLevel(score)).toBe('high');
  });

  it.each([
    ['Live Forever', 'Oasis', 'Oasis - Live Forever (Official Video)'],
    ['Long Live', 'Taylor Swift', 'Taylor Swift - Long Live'],
  ])('não toma "%s" por versão ao vivo num vídeo', (title, artist, videoTitle) => {
    const score = scoreCandidate(
      track(title, [artist], 250000),
      candidate({ title: videoTitle, artists: ['Canal'], kind: 'video', durationMs: 250000 }),
    );

    expect(confidenceLevel(score)).toBe('high');
  });

  it('deixa artista totalmente diferente com mesmo título e duração com confiança baixa', () => {
    const score = scoreCandidate(
      track('Live Forever', ['Oasis'], 277000),
      candidate({ title: 'Live Forever', artists: ['Banda Diferente'], durationMs: 277000 }),
    );

    expect(confidenceLevel(score)).toBe('low');
  });

  it('deixa mesmo artista e duração, mas outra música, com confiança baixa', () => {
    const score = scoreCandidate(
      track('Hungry Like the Wolf', ['Duran Duran'], 220000),
      candidate({ title: 'Girls on Film', artists: ['Duran Duran'], durationMs: 220000 }),
    );

    expect(confidenceLevel(score)).toBe('low');
  });

  it('remaster de um só lado custa no máximo 0.03', () => {
    const withRemaster = scoreCandidate(
      track('Song - 2009 Remaster', ['Artist'], 200000),
      candidate({ title: 'Song', artists: ['Artist'], durationMs: 200000 }),
    );
    const withoutRemaster = scoreCandidate(
      track('Song', ['Artist'], 200000),
      candidate({ title: 'Song', artists: ['Artist'], durationMs: 200000 }),
    );

    expect(withoutRemaster - withRemaster).toBeGreaterThan(0);
    expect(withoutRemaster - withRemaster).toBeLessThanOrEqual(0.03);
  });

  it('fica sempre entre 0 e 1 para todos os candidatos da fixture', () => {
    const t = track('Hungry Like the Wolf - 2009 Remaster', ['Duran Duran'], 220626);
    for (const item of [...songs, ...songsLive, ...videos]) {
      const score = scoreCandidate(t, item);
      expect(score).toBeGreaterThanOrEqual(0);
      expect(score).toBeLessThanOrEqual(1);
    }
  });
});

describe('rankCandidates', () => {
  it('devolve confiança 0 e sem best quando a lista está vazia', () => {
    const result = rankCandidates(track('Live Forever', ['Oasis'], 277000), []);

    expect(result.confidence).toBe(0);
    expect(result.candidates).toEqual([]);
    expect(result.best).toBeUndefined();
    expect('best' in result).toBe(false);
    expect(result.resolvedBy).toBe('score');
  });

  it('não repete videoId, mantendo a melhor nota', () => {
    const t = track('Live Forever', ['Oasis'], 277000);
    const good = candidate({ videoId: 'dup', title: 'Live Forever', artists: ['Oasis'], durationMs: 277000 });
    const bad = candidate({ videoId: 'dup', title: 'Outra', artists: ['Outro'], durationMs: 100000 });

    const result = rankCandidates(t, [bad, good]);

    expect(result.candidates).toHaveLength(1);
    expect(result.best?.title).toBe('Live Forever');
  });

  it('devolve no máximo 5 candidatos', () => {
    const t = track('Live Forever', ['Oasis'], 277000);
    const many = Array.from({ length: 7 }, (_, index) =>
      candidate({ videoId: `v${index}`, title: 'Live Forever', artists: ['Oasis'], durationMs: 277000 }),
    );

    expect(rankCandidates(t, many).candidates).toHaveLength(5);
  });

  it('desempata pela menor diferença de duração', () => {
    const t = track('Live Forever', ['Oasis'], 200000);
    const farther = candidate({ videoId: 'far', title: 'Live Forever', artists: ['Oasis'], durationMs: 202000 });
    const closer = candidate({ videoId: 'close', title: 'Live Forever', artists: ['Oasis'], durationMs: 198500 });

    const result = rankCandidates(t, [farther, closer]);

    expect(result.candidates.map((c) => c.videoId)).toEqual(['close', 'far']);
  });

  it('sem diferença de duração para desempatar, mantém a ordem original', () => {
    const t = track('Live Forever', ['Oasis'], 200000);
    const first = candidate({ videoId: 'first', title: 'Live Forever', artists: ['Oasis'] });
    const second = candidate({ videoId: 'second', title: 'Live Forever', artists: ['Oasis'] });

    const result = rankCandidates(t, [first, second]);

    expect(result.candidates.map((c) => c.videoId)).toEqual(['first', 'second']);
    expect(Number.isNaN(result.confidence)).toBe(false);
  });
});
