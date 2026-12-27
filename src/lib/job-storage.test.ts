import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createJobStorage } from './job-storage';
import type { PlaylistJob } from './job-types';

const KEY = 'spotube:job:v1';

function jobValido(overrides: Partial<PlaylistJob> = {}): PlaylistJob {
  return {
    version: 1,
    createdAt: '2026-12-27T10:00:00.000Z',
    draft: { title: 'Minha playlist', description: 'Descrição', privacy: 'private' },
    items: [
      { videoId: 'abc123', label: 'Artista – Música' },
      { videoId: 'def456', label: 'Outro – Faixa' },
    ],
    nextIndex: 1,
    skipped: [{ index: 0, label: 'Ruim – Faixa', reason: 'não encontrado' }],
    ...overrides,
  };
}

function storageQueLanca(): Storage {
  return {
    length: 0,
    clear: () => undefined,
    key: () => null,
    getItem: () => {
      throw new Error('acesso negado');
    },
    setItem: () => {
      throw new Error('acesso negado');
    },
    removeItem: () => {
      throw new Error('acesso negado');
    },
  };
}

describe('createJobStorage', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('devolve o mesmo job após salvar e carregar', () => {
    const storage = createJobStorage();
    const job = jobValido();

    storage.save(job);

    expect(storage.load()).toEqual(job);
  });

  it('preserva playlistId quando ele existe', () => {
    const storage = createJobStorage();
    const job = jobValido({ playlistId: 'PL123' });

    storage.save(job);

    expect(storage.load()).toEqual(job);
  });

  it('grava usando exatamente a chave spotube:job:v1', () => {
    const storage = createJobStorage();

    storage.save(jobValido());

    expect(localStorage.getItem(KEY)).not.toBeNull();
    expect(localStorage.length).toBe(1);
    expect(localStorage.key(0)).toBe(KEY);
  });

  it('retorna null quando não há nada salvo', () => {
    expect(createJobStorage().load()).toBeNull();
  });

  it('retorna null quando o conteúdo não é JSON válido', () => {
    localStorage.setItem(KEY, '{não é json');

    expect(createJobStorage().load()).toBeNull();
  });

  it('retorna null quando a versão é diferente de 1', () => {
    localStorage.setItem(KEY, JSON.stringify(jobValido({ version: 2 as unknown as 1 })));

    expect(createJobStorage().load()).toBeNull();
  });

  it('retorna null quando nextIndex é negativo', () => {
    localStorage.setItem(KEY, JSON.stringify(jobValido({ nextIndex: -1 })));

    expect(createJobStorage().load()).toBeNull();
  });

  it('retorna null quando nextIndex passa de items.length', () => {
    localStorage.setItem(KEY, JSON.stringify(jobValido({ nextIndex: 3 })));

    expect(createJobStorage().load()).toBeNull();
  });

  it('retorna null quando nextIndex não é inteiro', () => {
    localStorage.setItem(KEY, JSON.stringify(jobValido({ nextIndex: 1.5 })));

    expect(createJobStorage().load()).toBeNull();
  });

  it('aceita nextIndex igual a items.length (job concluído)', () => {
    const job = jobValido({ nextIndex: 2 });
    localStorage.setItem(KEY, JSON.stringify(job));

    expect(createJobStorage().load()).toEqual(job);
  });

  it('retorna null quando falta um campo obrigatório', () => {
    const semDraft: Partial<PlaylistJob> = jobValido();
    delete semDraft.draft;
    localStorage.setItem(KEY, JSON.stringify(semDraft));

    expect(createJobStorage().load()).toBeNull();
  });

  it('remove o job salvo com clear', () => {
    const storage = createJobStorage();
    storage.save(jobValido());

    storage.clear();

    expect(localStorage.getItem(KEY)).toBeNull();
    expect(storage.load()).toBeNull();
  });

  it('não lança e carrega null quando o Storage informado lança em todas as operações', () => {
    const storage = createJobStorage(storageQueLanca());

    expect(() => storage.save(jobValido())).not.toThrow();
    expect(() => storage.clear()).not.toThrow();
    expect(storage.load()).toBeNull();
  });

  it('não lança quando o acesso ao localStorage padrão lança', () => {
    vi.spyOn(window, 'localStorage', 'get').mockImplementation(() => {
      throw new Error('modo privado');
    });
    const storage = createJobStorage();

    expect(() => storage.save(jobValido())).not.toThrow();
    expect(() => storage.clear()).not.toThrow();
    expect(storage.load()).toBeNull();
  });
});
