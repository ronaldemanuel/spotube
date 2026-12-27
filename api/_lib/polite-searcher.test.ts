import { describe, expect, it, vi } from 'vitest';
import { createPoliteSearcher } from './polite-searcher.js';
import { MusicSearchError, type MusicSearcher } from './ytmusic.js';

function setup(search: MusicSearcher['search'] = async () => []) {
  let time = 0;
  const starts: number[] = [];
  const inner = vi.fn<MusicSearcher['search']>((query, kind) => {
    starts.push(time);
    return search(query, kind);
  });
  const polite = createPoliteSearcher(
    { search: inner },
    {
      minIntervalMs: 1000,
      cooldownMs: 60_000,
      cacheTtlMs: 10_000,
      now: () => time,
      sleep: async (ms) => {
        time = Math.max(time, time + ms);
      },
    },
  );
  return { polite, inner, starts, advance: (ms: number) => (time += ms) };
}

const blocked = () => new MusicSearchError('upstream_blocked', 'bloqueado');

describe('createPoliteSearcher', () => {
  it('espaça o início das buscas', async () => {
    const { polite, starts } = setup();
    await polite.search('a', 'song');
    await polite.search('b', 'song');
    await polite.search('c', 'song');
    expect(starts).toEqual([0, 1000, 2000]);
  });

  it('reaproveita buscas iguais, prontas ou em andamento, até o cache vencer', async () => {
    const { polite, inner, advance } = setup();
    await Promise.all([polite.search('a', 'song'), polite.search('a', 'song')]);
    await polite.search('a', 'song');
    expect(inner).toHaveBeenCalledTimes(1);

    await polite.search('a', 'video');
    expect(inner).toHaveBeenCalledTimes(2);

    advance(20_000);
    await polite.search('a', 'song');
    expect(inner).toHaveBeenCalledTimes(3);
  });

  it('para de chamar o serviço depois de um bloqueio e volta após a espera', async () => {
    let fail = true;
    const { polite, inner, advance } = setup(async () => {
      if (fail) throw blocked();
      return [];
    });
    await expect(polite.search('a', 'song')).rejects.toMatchObject({ code: 'upstream_blocked' });
    await expect(polite.search('b', 'song')).rejects.toMatchObject({ code: 'upstream_blocked' });
    expect(inner).toHaveBeenCalledTimes(1);

    fail = false;
    advance(60_001);
    await expect(polite.search('b', 'song')).resolves.toEqual([]);
  });

  it('o que já está em cache continua disponível durante o bloqueio', async () => {
    const { polite } = setup(async (query) => {
      if (query === 'ruim') throw blocked();
      return [];
    });
    await polite.search('a', 'song');
    await expect(polite.search('ruim', 'song')).rejects.toThrow();
    await expect(polite.search('a', 'song')).resolves.toEqual([]);
  });

  it('falha comum não ativa a pausa nem entra no cache', async () => {
    let calls = 0;
    const { polite } = setup(async () => {
      if (++calls === 1) throw new MusicSearchError('upstream_unavailable', 'rede');
      return [];
    });
    await expect(polite.search('a', 'song')).rejects.toThrow();
    await expect(polite.search('a', 'song')).resolves.toEqual([]);
  });
});
