import { describe, expect, it } from 'vitest';
import type { Track } from './types.js';
import { buildSearchQuery, cleanTitle, normalizeText, splitArtistNames } from './normalize.js';

const faixa = (title: string, artists: string[] = ['Artista']): Track => ({
  title,
  artists,
  durationMs: 0,
});

describe('normalizeText', () => {
  it('remove acentos e põe em minúsculas', () => {
    expect(normalizeText('Crème Brûlée')).toBe('creme brulee');
    expect(normalizeText('Legião Urbana')).toBe('legiao urbana');
  });

  it('remove apóstrofos sem virar espaço', () => {
    expect(normalizeText("Don't Stop")).toBe('dont stop');
    expect(normalizeText('Taylor’s Version')).toBe('taylors version');
  });

  it('troca pontuação e & por espaço, colapsa e apara', () => {
    expect(normalizeText('Rock & Roll')).toBe('rock roll');
    expect(normalizeText('  Olá,   mundo!  ')).toBe('ola mundo');
  });

  it('preserva dakuten do japonês', () => {
    expect(normalizeText('ばんど')).toBe('ばんど');
    expect(normalizeText('ダンスパーティー')).toBe('ダンスパーティー');
  });

  it('não esvazia nem corrompe texto japonês e coreano', () => {
    expect(normalizeText('東京')).toBe('東京');
    expect(normalizeText('사랑해')).toBe('사랑해');
    expect(normalizeText('사랑해 (Remix)')).toBe('사랑해 remix');
  });
});

describe('cleanTitle', () => {
  describe('feat. em parênteses e colchetes', () => {
    it.each([
      ['Música (feat. Fulano)', 'Música'],
      ['Música [ft. Fulano]', 'Música'],
      ['Música (featuring Fulano)', 'Música'],
      ['Música (with Fulano)', 'Música'],
    ])('remove %s', (entrada, esperado) => {
      expect(cleanTitle(entrada)).toBe(esperado);
    });
  });

  describe('feat. como sufixo', () => {
    it.each([
      ['Música feat. Fulano', 'Música'],
      ['Música ft. Fulano', 'Música'],
      ['Música featuring Fulano', 'Música'],
    ])('remove o sufixo de %s', (entrada, esperado) => {
      expect(cleanTitle(entrada)).toBe(esperado);
    });

    it('não remove "with" fora de parênteses', () => {
      expect(cleanTitle('Song with Friend')).toBe('Song with Friend');
    });
  });

  describe('ruído de vídeo', () => {
    it.each([
      ['Song (Official Video)', 'Song'],
      ['Song (Official Music Video)', 'Song'],
      ['Song [Official Audio]', 'Song'],
      ['Song (Lyric Video)', 'Song'],
      ['Song (Official Lyric Video)', 'Song'],
      ['Song (Lyrics)', 'Song'],
      ['Song (HD)', 'Song'],
      ['Song [4K]', 'Song'],
      ['Música (Clipe Oficial)', 'Música'],
      ['Música (Video Oficial)', 'Música'],
      ['Música (Vídeo Oficial)', 'Música'],
      ['Música (Áudio Oficial)', 'Música'],
    ])('remove o ruído de %s', (entrada, esperado) => {
      expect(cleanTitle(entrada)).toBe(esperado);
    });
  });

  describe('marcadores de versão em parênteses', () => {
    it.each([
      ['Song (2009 Remaster)', 'Song'],
      ['Música (Ao Vivo)', 'Música'],
      ['Song (US Remix)', 'Song'],
    ])('remove %s', (entrada, esperado) => {
      expect(cleanTitle(entrada)).toBe(esperado);
    });
  });

  describe('sufixos após " - "', () => {
    it.each([
      ['Hungry Like the Wolf - 2009 Remaster', 'Hungry Like the Wolf'],
      ['Song - Remastered 2011', 'Song'],
      ['Song - Radio Edit', 'Song'],
      ['Música - Ao Vivo', 'Música'],
      ['Song - Single Version', 'Song'],
      ['Song - Official Video', 'Song'],
      ['Song - From "Filme" Soundtrack', 'Song'],
      ['Song - From “Filme”', 'Song'],
      ['Song - Original Soundtrack', 'Song'],
    ])('remove o sufixo de %s', (entrada, esperado) => {
      expect(cleanTitle(entrada)).toBe(esperado);
    });

    it('remove vários sufixos do fim para o começo', () => {
      expect(cleanTitle('Song - Live - 2009 Remaster')).toBe('Song');
      expect(cleanTitle('Song - Official Video - Remastered 2011')).toBe('Song');
    });

    it('para no primeiro sufixo que não é removível', () => {
      expect(cleanTitle('Song - Parte 2 - Ao Vivo')).toBe('Song - Parte 2');
      expect(cleanTitle('Índios - Legião Urbana')).toBe('Índios - Legião Urbana');
    });

    it('nunca remove o primeiro segmento', () => {
      expect(cleanTitle('Radio Edit')).toBe('Radio Edit');
      expect(cleanTitle('Remastered 2011 - Radio Edit')).toBe('Remastered 2011');
    });
  });

  describe('mantém parênteses que fazem parte do título', () => {
    it.each([
      ['(I Just) Died In Your Arms', '(I Just) Died In Your Arms'],
      ['P.Y.T. (Pretty Young Thing)', 'P.Y.T. (Pretty Young Thing)'],
      ['Song (Night Version)', 'Song (Night Version)'],
    ])('mantém %s', (entrada, esperado) => {
      expect(cleanTitle(entrada)).toBe(esperado);
    });
  });

  it('preserva maiúsculas e acentos e colapsa espaços', () => {
    expect(cleanTitle('  Música   Tranquila  (Official Video) ')).toBe('Música Tranquila');
  });

  it('mantém títulos que começam com palavras de versão', () => {
    expect(cleanTitle('Live Forever')).toBe('Live Forever');
  });

  it('devolve o título original aparado quando o resultado fica vazio', () => {
    expect(cleanTitle('  (Official Video)  ')).toBe('(Official Video)');
  });
});

describe('splitArtistNames', () => {
  it.each([
    ['Ana, Bia', ['Ana', 'Bia']],
    ['Calvin Harris & Dua Lipa', ['Calvin Harris', 'Dua Lipa']],
    ['Anitta x Iza', ['Anitta', 'Iza']],
    ['Anitta X Iza', ['Anitta', 'Iza']],
    ['Artista feat. Outro', ['Artista', 'Outro']],
    ['Artista ft. Outro', ['Artista', 'Outro']],
    ['Tyler, The Creator', ['Tyler', 'The Creator']],
  ])('divide %s', (entrada, esperado) => {
    expect(splitArtistNames(entrada)).toEqual(esperado);
  });

  it('não divide por "e" nem "and"', () => {
    expect(splitArtistNames('Simon and Garfunkel')).toEqual(['Simon and Garfunkel']);
    expect(splitArtistNames('Ed Sheeran e Ana')).toEqual(['Ed Sheeran e Ana']);
  });

  it('não divide "x" colado em nomes', () => {
    expect(splitArtistNames('Alex')).toEqual(['Alex']);
  });

  it('apara e remove vazios', () => {
    expect(splitArtistNames(' Ana ,, Bia ')).toEqual(['Ana', 'Bia']);
  });

  it('devolve o nome inteiro quando nada sobra', () => {
    expect(splitArtistNames(',')).toEqual([',']);
  });
});

describe('buildSearchQuery', () => {
  it('usa o artista inteiro, sem dividir, e o título limpo', () => {
    expect(buildSearchQuery(faixa('Song', ['Tyler, The Creator']))).toBe(
      'Tyler, The Creator Song',
    );
  });

  it('adiciona "ao vivo" para título com "Ao Vivo"', () => {
    expect(buildSearchQuery(faixa('Tempo Perdido - Ao Vivo', ['Legião Urbana']))).toBe(
      'Legião Urbana Tempo Perdido ao vivo',
    );
  });

  it('adiciona "live" para live sem "ao vivo" no título', () => {
    expect(buildSearchQuery(faixa('Song (Live)'))).toBe('Artista Song live');
  });

  it('ignora remaster no título', () => {
    expect(buildSearchQuery(faixa('Hungry Like the Wolf - 2009 Remaster', ['Duran Duran']))).toBe(
      'Duran Duran Hungry Like the Wolf',
    );
  });

  it('ignora radio edit no título', () => {
    expect(buildSearchQuery(faixa('Song - Radio Edit'))).toBe('Artista Song');
  });

  it('adiciona "remix"', () => {
    expect(buildSearchQuery(faixa('Song (US Remix)', ['DJ X']))).toBe('DJ X Song remix');
  });

  it('adiciona "acoustic" e "acústico" conforme o título', () => {
    expect(buildSearchQuery(faixa('Song (Acoustic)'))).toBe('Artista Song acoustic');
    expect(buildSearchQuery(faixa('Música (Acústico)'))).toBe('Artista Música acústico');
  });

  it.each([
    ['Song (Sped Up)', 'sped up'],
    ['Song (Slowed)', 'slowed'],
    ['Song (Instrumental)', 'instrumental'],
    ['Song (Cover)', 'cover'],
    ['Song (Karaoke)', 'karaoke'],
    ['Song (Demo)', 'demo'],
  ])('adiciona o marcador de %s', (titulo, marcador) => {
    expect(buildSearchQuery(faixa(titulo))).toBe(`Artista Song ${marcador}`);
  });

  it('não repete marcador que já está no título limpo', () => {
    expect(buildSearchQuery(faixa('Remix Song (Remix)'))).toBe('Artista Remix Song');
  });

  it('não coloca espaço sobrando sem artistas', () => {
    expect(buildSearchQuery(faixa('Song', []))).toBe('Song');
    expect(buildSearchQuery(faixa('Song', ['']))).toBe('Song');
  });

  it('mantém "Live Forever" intacto', () => {
    expect(buildSearchQuery(faixa('Live Forever', ['Oasis']))).toBe('Oasis Live Forever');
  });
});

it('cleanTitle remove a trilha sonora entre parênteses', () => {
  expect(cleanTitle('Skyfall (From "Skyfall" Soundtrack)')).toBe('Skyfall');
});

it("mantém Taylor's Version na busca", () => {
  const track = { title: "Shake It Off (Taylor's Version)", artists: ['Taylor Swift'], durationMs: 0 };
  expect(buildSearchQuery(track)).toBe("Taylor Swift Shake It Off Taylor's Version");
});
