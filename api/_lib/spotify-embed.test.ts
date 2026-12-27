import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { SPOTIFY_EMBED_TRACK_LIMIT } from '../../shared/api.js';
import { SpotifyEmbedError, parseSpotifyEmbed } from './spotify-embed.js';

function fixture(nome: string): string {
  return readFileSync(new URL(`../../tests/fixtures/${nome}`, import.meta.url), 'utf8');
}

function capturarErro(fn: () => unknown): unknown {
  try {
    fn();
  } catch (erro) {
    return erro;
  }
  return undefined;
}

function htmlComNextData(conteudo: unknown): string {
  return `<!DOCTYPE html><html><body><div id="__next"></div><script id="__NEXT_DATA__" type="application/json">${JSON.stringify(conteudo)}</script></body></html>`;
}

function entidade(trackList: unknown[], extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    type: 'playlist',
    name: 'Playlist de teste',
    id: 'abc123',
    coverArt: { sources: [{ url: 'https://i.scdn.co/image/teste' }] },
    trackList,
    ...extra,
  };
}

function htmlComEntidade(entity: Record<string, unknown>): string {
  return htmlComNextData({ props: { pageProps: { state: { data: { entity } } } } });
}

function faixa(extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    uri: 'spotify:track:teste1',
    uid: 'uid1',
    title: 'Música',
    subtitle: 'Artista',
    duration: 180000,
    isPlayable: true,
    entityType: 'track',
    ...extra,
  };
}

function podcast(extra: Record<string, unknown> = {}): Record<string, unknown> {
  return faixa({ uri: 'spotify:episode:podcast1', title: 'Episódio', entityType: 'episode', ...extra });
}

describe('parseSpotifyEmbed com fixtures reais', () => {
  it('lê a playlist de 10 faixas', () => {
    const playlist = parseSpotifyEmbed(fixture('spotify-embed-playlist.html'));

    expect(playlist.id).toBe('37i9dQZF1DXcBWIGoYBM5M');
    expect(playlist.name).toBe('Today’s Top Hits');
    expect(playlist.coverUrl?.startsWith('https://i.scdn.co/')).toBe(true);
    expect(playlist.tracks).toHaveLength(10);
    expect(playlist.possiblyTruncated).toBe(false);
    expect(playlist.tracks[0]).toEqual({
      title: 'BbY WOW',
      artists: ['KAROL G', 'Judeline', 'rusowsky'],
      durationMs: 225834,
      spotifyUri: 'spotify:track:3h5T5JypYU7huFiVYhv1dr',
    });
  });

  it('lê a playlist de 100 faixas e marca como possivelmente truncada', () => {
    const playlist = parseSpotifyEmbed(fixture('spotify-embed-100-tracks.html'));

    expect(playlist.tracks).toHaveLength(100);
    expect(playlist.possiblyTruncated).toBe(true);

    const groove = playlist.tracks.find((faixaLida) => faixaLida.title === "Let's Groove");
    expect(groove?.artists).toEqual(['Earth, Wind & Fire']);

    const sweetDreams = playlist.tracks.find(
      (faixaLida) => faixaLida.title === 'Sweet Dreams (Are Made of This) - 2005 Remaster',
    );
    expect(sweetDreams?.artists).toEqual(['Eurythmics', 'Annie Lennox', 'Dave Stewart']);

    for (const faixaLida of playlist.tracks) {
      expect(faixaLida.title).not.toContain('\u00a0');
      for (const artista of faixaLida.artists) {
        expect(artista).not.toContain('\u00a0');
      }
    }
  });

  it('lança not_found quando a playlist não existe', () => {
    const erro = capturarErro(() => parseSpotifyEmbed(fixture('spotify-embed-not-found.html')));

    expect(erro).toBeInstanceOf(SpotifyEmbedError);
    expect(erro).toMatchObject({ code: 'not_found', name: 'SpotifyEmbedError' });
  });
});

describe('parseSpotifyEmbed com HTML inesperado', () => {
  it('lança upstream_changed quando o script não existe', () => {
    const erro = capturarErro(() => parseSpotifyEmbed('<html><body><div id="__next"></div></body></html>'));

    expect(erro).toBeInstanceOf(SpotifyEmbedError);
    expect(erro).toMatchObject({ code: 'upstream_changed' });
  });

  it('lança upstream_changed quando o JSON é inválido', () => {
    const html =
      '<html><body><script id="__NEXT_DATA__" type="application/json">{"props": {</script></body></html>';

    expect(capturarErro(() => parseSpotifyEmbed(html))).toMatchObject({ code: 'upstream_changed' });
  });

  it('lança upstream_changed quando o formato do JSON mudou', () => {
    const html = htmlComNextData({ props: { pageProps: { outraCoisa: true } } });

    expect(capturarErro(() => parseSpotifyEmbed(html))).toMatchObject({ code: 'upstream_changed' });
  });

  it('lança upstream_changed quando o tipo da entidade não é playlist', () => {
    const html = htmlComEntidade(entidade([faixa()], { type: 'album' }));

    expect(capturarErro(() => parseSpotifyEmbed(html))).toMatchObject({ code: 'upstream_changed' });
  });
});

describe('parseSpotifyEmbed com playlists sintéticas', () => {
  it('ignora podcasts e itens sem título', () => {
    const html = htmlComEntidade(
      entidade([
        faixa({ title: 'Válida' }),
        podcast(),
        faixa({ title: '' }),
        faixa({ title: '   ' }),
      ]),
    );

    const playlist = parseSpotifyEmbed(html);

    expect(playlist.tracks.map((faixaLida) => faixaLida.title)).toEqual(['Válida']);
  });

  it('um item com formato inválido não derruba os outros', () => {
    const html = htmlComEntidade(
      entidade([faixa({ title: 'Primeira' }), faixa({ duration: 'longa' }), faixa({ title: 'Terceira' })]),
    );

    const playlist = parseSpotifyEmbed(html);

    expect(playlist.tracks.map((faixaLida) => faixaLida.title)).toEqual(['Primeira', 'Terceira']);
  });

  it('lança upstream_changed quando todos os itens têm formato inválido', () => {
    const html = htmlComEntidade(entidade([faixa({ duration: 'longa' }), faixa({ entityType: undefined })]));

    expect(capturarErro(() => parseSpotifyEmbed(html))).toMatchObject({ code: 'upstream_changed' });
  });

  it.each(['title', 'subtitle'])('lança upstream_changed quando o campo %s some de todas as faixas', (campo) => {
    const html = htmlComEntidade(entidade([faixa({ [campo]: undefined }), faixa({ [campo]: undefined })]));

    expect(capturarErro(() => parseSpotifyEmbed(html))).toMatchObject({ code: 'upstream_changed' });
  });

  it('aceita playlist vazia com tracks []', () => {
    const playlist = parseSpotifyEmbed(htmlComEntidade(entidade([])));

    expect(playlist.tracks).toEqual([]);
    expect(playlist.possiblyTruncated).toBe(false);
  });

  it('mantém faixas com isPlayable false', () => {
    const playlist = parseSpotifyEmbed(
      htmlComEntidade(entidade([faixa({ title: 'Indisponível', isPlayable: false })])),
    );

    expect(playlist.tracks.map((faixaLida) => faixaLida.title)).toEqual(['Indisponível']);
  });

  it('devolve tracks [] quando só há podcasts', () => {
    const playlist = parseSpotifyEmbed(htmlComEntidade(entidade([podcast(), podcast()])));

    expect(playlist.tracks).toEqual([]);
  });

  it('omite coverUrl quando não há capa', () => {
    const playlist = parseSpotifyEmbed(htmlComEntidade(entidade([faixa()], { coverArt: undefined })));

    expect(playlist).not.toHaveProperty('coverUrl');
    expect(playlist.tracks).toHaveLength(1);
  });

  it('marca possiblyTruncated com 100 itens mesmo quando alguns são podcasts', () => {
    const itens: Record<string, unknown>[] = [];
    for (let i = 0; i < SPOTIFY_EMBED_TRACK_LIMIT; i++) {
      itens.push(i % 10 === 0 ? podcast() : faixa({ title: `Faixa ${i}` }));
    }

    const playlist = parseSpotifyEmbed(htmlComEntidade(entidade(itens)));

    expect(playlist.tracks).toHaveLength(SPOTIFY_EMBED_TRACK_LIMIT - SPOTIFY_EMBED_TRACK_LIMIT / 10);
    expect(playlist.possiblyTruncated).toBe(true);
  });

  it('separa artistas só por vírgula + NBSP e normaliza NBSP nos textos', () => {
    const html = htmlComEntidade(
      entidade([faixa({ title: 'Título\u00a0com\u00a0espaço ', subtitle: 'Ana,\u00a0Bia, Earth & Fire,\u00a0 ' })]),
    );

    const [primeira] = parseSpotifyEmbed(html).tracks;

    expect(primeira).toEqual({
      title: 'Título com espaço',
      artists: ['Ana', 'Bia, Earth & Fire'],
      durationMs: 180000,
      spotifyUri: 'spotify:track:teste1',
    });
  });
});
