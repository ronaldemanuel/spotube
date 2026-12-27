import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { mapSearchItems } from './ytmusic-map.js';

const fixtureSchema = z.object({
  songs: z.object({ contents: z.array(z.unknown()) }),
  songsLive: z.object({ contents: z.array(z.unknown()) }),
  videos: z.object({ contents: z.array(z.unknown()) }),
});

const fixture = fixtureSchema.parse(
  JSON.parse(readFileSync(new URL('../../tests/fixtures/ytmusic-search.json', import.meta.url), 'utf8')),
);

describe('mapSearchItems', () => {
  it('mapeia o primeiro song da fixture no candidato esperado', () => {
    const [first] = mapSearchItems(fixture.songs.contents, 'song');

    expect(first).toStrictEqual({
      videoId: 'qumO-vBey2Q',
      title: 'Hungry Like the Wolf',
      artists: ['Duran Duran'],
      durationMs: 210000,
      kind: 'song',
      album: 'Hungry Like the Wolf',
      thumbnailUrl:
        'https://yt3.googleusercontent.com/uXKK35cXD2s-R01LA8keANLGHZgNLVntHl7qjdjdGJwTd77BsZUDXCGdfzlcWYtE8RkUJ2cPIY3fJTot8w=w120-h120-l90-rj',
    });
  });

  it('mapeia o primeiro video da fixture usando authors, sem album e com thumbnail de 400px', () => {
    const [first] = mapSearchItems(fixture.videos.contents, 'video');

    expect(first).toStrictEqual({
      videoId: 'AhcttcXcRYY',
      title: 'About A Girl 1993/Live On MTV Unplugged',
      artists: ['Nirvana'],
      durationMs: 185000,
      kind: 'video',
      thumbnailUrl:
        'https://i.ytimg.com/vi/AhcttcXcRYY/hqdefault.jpg?sqp=-oaymwEWCJADEOEBIAQqCggAEOADGC0guwJIWg&rs=AMzJL3lNV_49FhP4H37g-HYdauH65hHgHw',
    });
    expect(first).not.toHaveProperty('album');
  });

  it('mapeia todos os itens de songs, songsLive e videos', () => {
    const songs = mapSearchItems(fixture.songs.contents, 'song');
    const songsLive = mapSearchItems(fixture.songsLive.contents, 'song');
    const videos = mapSearchItems(fixture.videos.contents, 'video');

    expect(songs).toHaveLength(fixture.songs.contents.length);
    expect(songsLive).toHaveLength(fixture.songsLive.contents.length);
    expect(videos).toHaveLength(fixture.videos.contents.length);
  });

  it('pula itens sem id, sem título, null, string e número, mantendo os válidos', () => {
    const items: unknown[] = [
      { title: 'Sem id' },
      { id: 'sem-titulo' },
      { id: '', title: 'Id vazio' },
      { id: 'sem-titulo-vazio', title: '' },
      null,
      'texto',
      42,
      { id: 'valido', title: 'Válida' },
    ];

    expect(mapSearchItems(items, 'song')).toStrictEqual([
      { videoId: 'valido', title: 'Válida', artists: [], kind: 'song' },
    ]);
  });

  it('mapeia item só com id e título sem chaves opcionais', () => {
    expect(mapSearchItems([{ id: 'abc', title: 'Título' }], 'video')).toStrictEqual([
      { videoId: 'abc', title: 'Título', artists: [], kind: 'video' },
    ]);
  });

  it('escolhe a menor thumbnail com largura >= 120', () => {
    const thumbs = (widths: number[]) => ({
      id: 'x',
      title: 'x',
      thumbnail: {
        contents: widths.map((width) => ({ url: `https://img/${width}`, width, height: width })),
      },
    });

    const [withMin] = mapSearchItems([thumbs([544, 60, 226])], 'song');
    expect(withMin?.thumbnailUrl).toBe('https://img/226');

    const [onlySmall] = mapSearchItems([thumbs([60, 90])], 'song');
    expect(onlySmall?.thumbnailUrl).toBe('https://img/90');
  });

  it('mantém o item quando duration, album e artists são malformados', () => {
    const items: unknown[] = [
      {
        id: 'malformado',
        title: 'Malformado',
        duration: { seconds: 'abc' },
        album: 'não é objeto',
        artists: [{ name: 5 }, {}, { name: '' }, { name: 'Artista válido' }, 'texto'],
      },
      {
        id: 'duracao-negativa',
        title: 'Duração negativa',
        duration: { seconds: -5 },
        artists: 'não é lista',
      },
    ];

    expect(mapSearchItems(items, 'song')).toStrictEqual([
      {
        videoId: 'malformado',
        title: 'Malformado',
        artists: ['Artista válido'],
        kind: 'song',
      },
      {
        videoId: 'duracao-negativa',
        title: 'Duração negativa',
        artists: [],
        kind: 'song',
      },
    ]);
  });
});
