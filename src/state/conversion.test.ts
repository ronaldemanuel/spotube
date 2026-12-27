import { describe, expect, it } from 'vitest';
import type { PlaylistResponse } from '../../shared/api';
import type { Candidate, MatchResult, Track } from '../../shared/types';
import type { JobOutcome, PlaylistJob } from '../lib/job-types';
import {
  conversionReducer,
  initialState,
  selectCounts,
  selectErrorIndices,
  selectIncluded,
  toJobItems,
  type ConversionAction,
  type ConversionState,
} from './conversion';

function candidate(videoId: string, score: number, artists = ['Artista']): Candidate {
  return { videoId, title: `Título ${videoId}`, artists, kind: 'song', score };
}

function track(title: string, artists: string[] = ['Artista'], spotifyUri?: string): Track {
  const base: Track = { title, artists, durationMs: 180_000 };
  return spotifyUri === undefined ? base : { ...base, spotifyUri };
}

/** Resultado com confiança alta, escolhido pelo score. */
function result(name: string, overrides: Partial<MatchResult> = {}): MatchResult {
  const best = candidate(`${name}-best`, 0.95);
  return {
    track: track(name),
    best,
    confidence: 0.95,
    candidates: [best, candidate(`${name}-alt`, 0.5)],
    resolvedBy: 'score',
    ...overrides,
  };
}

function playlist(titles: string[] = ['Faixa 1', 'Faixa 2']): PlaylistResponse {
  return {
    id: 'pl1',
    name: 'Minha playlist',
    tracks: titles.map((title) => track(title)),
    possiblyTruncated: false,
  };
}

function job(nextIndex = 0): PlaylistJob {
  return {
    version: 1,
    createdAt: '2026-01-01T00:00:00.000Z',
    draft: { title: 'Título', description: '', privacy: 'private' },
    items: [{ videoId: 'v1', label: 'Artista – Faixa' }],
    nextIndex,
    skipped: [],
  };
}

function reviewState(results: MatchResult[], removed: number[] = [], retrying = false): ConversionState {
  return {
    step: 'review',
    playlist: playlist(),
    results,
    removed: new Set(removed),
    retrying,
  };
}

function run(state: ConversionState, actions: ConversionAction[]): ConversionState {
  return actions.reduce((current, action) => conversionReducer(current, action), state);
}

describe('fluxo principal', () => {
  it('percorre input, loading, matching, review, creating e done', () => {
    const pl = playlist();
    const results = [result('a'), result('b')];
    const outcome: JobOutcome = { status: 'done', job: job(1) };

    let state = conversionReducer(initialState, { type: 'loadStarted', url: 'https://open.spotify.com/playlist/x' });
    expect(state).toEqual({ step: 'loading', url: 'https://open.spotify.com/playlist/x' });

    state = conversionReducer(state, { type: 'playlistLoaded', playlist: pl });
    expect(state).toEqual({ step: 'matching', playlist: pl, completed: 0 });

    state = conversionReducer(state, { type: 'matchProgress', completed: 1 });
    expect(state).toMatchObject({ step: 'matching', completed: 1 });

    state = conversionReducer(state, { type: 'matchCompleted', results });
    expect(state).toMatchObject({ step: 'review', retrying: false });
    if (state.step !== 'review') throw new Error('esperava review');
    expect(state.removed.size).toBe(0);
    expect(state.results).toEqual(results);

    state = conversionReducer(state, { type: 'creationStarted', job: job() });
    expect(state).toEqual({ step: 'creating', job: job() });

    state = conversionReducer(state, { type: 'jobSettled', outcome });
    expect(state).toEqual({ step: 'done', outcome });
  });

  it('copia o array de resultados ao concluir o casamento', () => {
    const results = [result('a')];
    const state = run(initialState, [
      { type: 'loadStarted', url: 'u' },
      { type: 'playlistLoaded', playlist: playlist() },
      { type: 'matchCompleted', results },
    ]);
    expect(state.step === 'review' && state.results).not.toBe(results);
  });
});

describe('playlist vazia e falhas', () => {
  it('playlist sem faixas volta para input com mensagem', () => {
    const state = run(initialState, [
      { type: 'loadStarted', url: 'u' },
      { type: 'playlistLoaded', playlist: playlist([]) },
    ]);
    expect(state).toEqual({ step: 'input', error: { message: 'Essa playlist não tem faixas.' } });
  });

  it('failed em loading volta para input com o erro', () => {
    const error = { code: 'not_found' as const, message: 'Playlist não encontrada.' };
    const state = run(initialState, [{ type: 'loadStarted', url: 'u' }, { type: 'failed', error }]);
    expect(state).toEqual({ step: 'input', error });
  });

  it('failed em matching volta para input com o erro', () => {
    const error = { message: 'Falha na rede.' };
    const state = run(initialState, [
      { type: 'loadStarted', url: 'u' },
      { type: 'playlistLoaded', playlist: playlist() },
      { type: 'failed', error },
    ]);
    expect(state).toEqual({ step: 'input', error });
  });

  it('failed fora de loading e matching é ignorado', () => {
    const state: ConversionState = { step: 'input' };
    expect(conversionReducer(state, { type: 'failed', error: { message: 'x' } })).toBe(state);
  });
});

describe('ações ignoradas fora do passo permitido', () => {
  const inputState: ConversionState = { step: 'input' };
  const loadingState: ConversionState = { step: 'loading', url: 'u' };
  const matchingState: ConversionState = { step: 'matching', playlist: playlist(), completed: 0 };
  const reviewing = reviewState([result('a')]);
  const creating: ConversionState = { step: 'creating', job: job() };
  const done: ConversionState = { step: 'done', outcome: { status: 'done', job: job(2) } };

  it.each([
    ['playlistLoaded em input', inputState, { type: 'playlistLoaded', playlist: playlist() } as ConversionAction],
    ['loadStarted em loading', loadingState, { type: 'loadStarted', url: 'outra' } as ConversionAction],
    ['matchProgress em review', reviewing, { type: 'matchProgress', completed: 1 } as ConversionAction],
    ['matchCompleted em input', inputState, { type: 'matchCompleted', results: [] } as ConversionAction],
    ['candidateSelected em matching', matchingState, { type: 'candidateSelected', index: 0, videoId: 'a-best' } as ConversionAction],
    ['removalToggled em input', inputState, { type: 'removalToggled', index: 0 } as ConversionAction],
    ['retryStarted em creating', creating, { type: 'retryStarted' } as ConversionAction],
    ['creationStarted em loading', loadingState, { type: 'creationStarted', job: job() } as ConversionAction],
    ['jobProgress em review', reviewing, { type: 'jobProgress', job: job() } as ConversionAction],
    ['jobSettled em done', done, { type: 'jobSettled', outcome: { status: 'done', job: job() } } as ConversionAction],
    ['jobResumed em matching', matchingState, { type: 'jobResumed', job: job() } as ConversionAction],
  ])('%s devolve o mesmo objeto', (_name, state, action) => {
    expect(conversionReducer(state, action)).toBe(state);
  });

  it('jobResumed em creating sem pausa é ignorado', () => {
    const state: ConversionState = { step: 'creating', job: job() };
    expect(conversionReducer(state, { type: 'jobResumed', job: job(1) })).toBe(state);
  });

  it('jobResumed em done com sucesso é ignorado', () => {
    expect(conversionReducer(done, { type: 'jobResumed', job: job() })).toBe(done);
  });
});

describe('trocar candidato', () => {
  it('marca o resultado como escolhido pela pessoa e preserva as outras referências', () => {
    const results = [result('a'), result('b'), result('c')];
    const state = reviewState(results);
    const next = conversionReducer(state, { type: 'candidateSelected', index: 1, videoId: 'b-alt' });

    expect(next).not.toBe(state);
    if (next.step !== 'review' || state.step !== 'review') throw new Error('esperava review');
    expect(next.results[1]?.best?.videoId).toBe('b-alt');
    expect(next.results[1]?.resolvedBy).toBe('user');
    expect(next.results[1]?.confidence).toBe(0.5);
    expect(next.results[0]).toBe(results[0]);
    expect(next.results[2]).toBe(results[2]);
  });

  it('não muta o estado anterior', () => {
    const results = [result('a')];
    const state = reviewState(results);
    const next = conversionReducer(state, { type: 'candidateSelected', index: 0, videoId: 'a-alt' });

    expect(next).not.toBe(state);
    expect(state.step === 'review' && state.results[0]).toBe(results[0]);
    expect(results[0]?.best?.videoId).toBe('a-best');
    expect(results[0]?.resolvedBy).toBe('score');
    expect(results[0]?.confidence).toBe(0.95);
  });

  it('limita a confiança entre 0 e 1 usando o score do candidato', () => {
    const results = [result('a', { candidates: [candidate('a-big', 1.7)] })];
    const next = conversionReducer(reviewState(results), { type: 'candidateSelected', index: 0, videoId: 'a-big' });
    expect(next.step === 'review' && next.results[0]?.confidence).toBe(1);
  });

  it('ignora videoId que não está nos candidatos do índice', () => {
    const state = reviewState([result('a')]);
    expect(conversionReducer(state, { type: 'candidateSelected', index: 0, videoId: 'b-best' })).toBe(state);
  });

  it('ignora índice inválido', () => {
    const state = reviewState([result('a')]);
    expect(conversionReducer(state, { type: 'candidateSelected', index: 5, videoId: 'a-best' })).toBe(state);
    expect(conversionReducer(state, { type: 'candidateSelected', index: -1, videoId: 'a-best' })).toBe(state);
  });
});

describe('confiança baixa', () => {
  const lowResult = result('a', { confidence: 0.3, resolvedBy: 'score' });

  it('fica fora de selectIncluded até a pessoa confirmar o próprio best', () => {
    expect(selectIncluded([lowResult], new Set())).toEqual([]);

    const state = reviewState([lowResult]);
    const confirmed = conversionReducer(state, { type: 'candidateSelected', index: 0, videoId: 'a-best' });
    if (confirmed.step !== 'review') throw new Error('esperava review');

    expect(confirmed.results[0]?.resolvedBy).toBe('user');
    expect(selectIncluded(confirmed.results, confirmed.removed).map((t) => t.videoId)).toEqual(['a-best']);
  });
});

describe('remover e restaurar', () => {
  it('remove e depois restaura a faixa', () => {
    const state = reviewState([result('a'), result('b')]);

    const removedOnce = conversionReducer(state, { type: 'removalToggled', index: 0 });
    if (removedOnce.step !== 'review') throw new Error('esperava review');
    expect(removedOnce.removed.has(0)).toBe(true);
    expect(state.step === 'review' && state.removed.has(0)).toBe(false);
    expect(selectIncluded(removedOnce.results, removedOnce.removed).map((t) => t.index)).toEqual([1]);

    const restored = conversionReducer(removedOnce, { type: 'removalToggled', index: 0 });
    if (restored.step !== 'review') throw new Error('esperava review');
    expect(restored.removed.has(0)).toBe(false);
    expect(selectIncluded(restored.results, restored.removed).map((t) => t.index)).toEqual([0, 1]);
  });

  it('ignora índice inválido ao alternar remoção', () => {
    const state = reviewState([result('a')]);
    expect(conversionReducer(state, { type: 'removalToggled', index: 3 })).toBe(state);
  });
});

describe('faixa duplicada', () => {
  it('remover uma ocorrência mantém a outra, pois a identificação é pelo índice', () => {
    const dupUri = 'spotify:track:same';
    const first = result('a', { track: track('Mesma', ['Artista'], dupUri) });
    const second = result('a', { track: track('Mesma', ['Artista'], dupUri) });
    const state = reviewState([first, second]);

    const next = conversionReducer(state, { type: 'removalToggled', index: 0 });
    if (next.step !== 'review') throw new Error('esperava review');

    const included = selectIncluded(next.results, next.removed);
    expect(included.map((t) => t.index)).toEqual([1]);
    expect(selectCounts(next.results, next.removed)).toMatchObject({ total: 2, included: 1, removed: 1 });
  });
});

describe('retry', () => {
  it('retryStarted marca retrying e retryFinished substitui só as com erro', () => {
    const errored = result('a', { error: 'busca falhou', best: undefined, confidence: 0, candidates: [] });
    const ok = result('b');
    const fresh = result('a', { error: undefined });
    const state = reviewState([errored, ok]);

    const retrying = conversionReducer(state, { type: 'retryStarted' });
    if (retrying.step !== 'review') throw new Error('esperava review');
    expect(retrying.retrying).toBe(true);

    const finished = conversionReducer(retrying, {
      type: 'retryFinished',
      indices: [0, 1],
      results: [fresh, result('b-novo')],
    });
    if (finished.step !== 'review') throw new Error('esperava review');

    expect(finished.retrying).toBe(false);
    expect(finished.results[0]).toBe(fresh);
    expect(finished.results[1]).toBe(ok);
  });

  it('retryFinished com indices vazio só encerra o retry', () => {
    const state = reviewState([result('a')], [], true);
    const next = conversionReducer(state, { type: 'retryFinished', indices: [], results: [] });
    if (next.step !== 'review') throw new Error('esperava review');
    expect(next.retrying).toBe(false);
    expect(next.results).toEqual(state.step === 'review' ? state.results : []);
  });

  it('retryFinished fora de retrying é ignorado', () => {
    const state = reviewState([result('a')]);
    expect(conversionReducer(state, { type: 'retryFinished', indices: [], results: [] })).toBe(state);
  });

  it('creationStarted é ignorado durante o retry', () => {
    const state = reviewState([result('a')], [], true);
    expect(conversionReducer(state, { type: 'creationStarted', job: job() })).toBe(state);
  });
});

describe('criação e pausa', () => {
  it('jobSettled paused deixa creating com o motivo; jobResumed volta sem motivo', () => {
    const creating: ConversionState = { step: 'creating', job: job() };
    const paused = conversionReducer(creating, {
      type: 'jobSettled',
      outcome: { status: 'paused', job: job(1), reason: 'quota' },
    });
    expect(paused).toEqual({ step: 'creating', job: job(1), pauseReason: 'quota' });

    const resumed = conversionReducer(paused, { type: 'jobResumed', job: job(1) });
    expect(resumed).toEqual({ step: 'creating', job: job(1) });
    expect(resumed).not.toHaveProperty('pauseReason');
  });

  it('jobProgress mantém o motivo da pausa', () => {
    const paused: ConversionState = { step: 'creating', job: job(), pauseReason: 'network' };
    const next = conversionReducer(paused, { type: 'jobProgress', job: job(1) });
    expect(next).toEqual({ step: 'creating', job: job(1), pauseReason: 'network' });
  });

  it('jobSettled failed vai para done e jobResumed volta para creating', () => {
    const creating: ConversionState = { step: 'creating', job: job() };
    const failedOutcome: JobOutcome = { status: 'failed', job: job(1), message: 'Erro inesperado.' };
    const done = conversionReducer(creating, { type: 'jobSettled', outcome: failedOutcome });
    expect(done).toEqual({ step: 'done', outcome: failedOutcome });

    const resumed = conversionReducer(done, { type: 'jobResumed', job: job(1) });
    expect(resumed).toEqual({ step: 'creating', job: job(1) });
  });

  it('jobResumed a partir de input retoma o job salvo', () => {
    const state = conversionReducer(initialState, { type: 'jobResumed', job: job(1) });
    expect(state).toEqual({ step: 'creating', job: job(1) });
  });
});

describe('reset', () => {
  it('volta para initialState de qualquer passo', () => {
    const states: ConversionState[] = [
      { step: 'loading', url: 'u' },
      { step: 'matching', playlist: playlist(), completed: 1 },
      reviewState([result('a')], [0], true),
      { step: 'creating', job: job(), pauseReason: 'auth' },
      { step: 'done', outcome: { status: 'done', job: job(2) } },
    ];
    for (const state of states) {
      expect(conversionReducer(state, { type: 'reset' })).toBe(initialState);
    }
  });
});

describe('seletores', () => {
  it('selectIncluded respeita status incluível, remoção e ordem', () => {
    const results = [
      result('a'),
      result('b', { confidence: 0.3 }),
      result('c', { error: 'falhou', best: undefined, confidence: 0 }),
      result('d', { confidence: 0.7 }),
    ];
    const included = selectIncluded(results, new Set([3]));
    expect(included.map((t) => t.index)).toEqual([0]);
    expect(included[0]?.videoId).toBe('a-best');
    expect(included[0]?.result).toBe(results[0]);
  });

  it('selectCounts conta total, incluídas, removidas, atenção e erros', () => {
    const results = [
      result('a'), // high
      result('b', { confidence: 0.7 }), // medium: atenção
      result('c', { confidence: 0.3 }), // low: atenção, fora
      result('d', { error: 'falhou', best: undefined, confidence: 0 }), // erro
      result('e'), // removida
    ];
    expect(selectCounts(results, new Set([4]))).toEqual({
      total: 5,
      included: 2,
      removed: 1,
      attention: 3,
      errors: 1,
    });
  });

  it('selectErrorIndices lista erros não removidos', () => {
    const results = [
      result('a', { error: 'x', best: undefined, confidence: 0 }),
      result('b', { error: 'y', best: undefined, confidence: 0 }),
      result('c'),
    ];
    expect(selectErrorIndices(results, new Set())).toEqual([0, 1]);
    expect(selectErrorIndices(results, new Set([0]))).toEqual([1]);
  });

  it('toJobItems monta rótulos "Artistas – Título" e usa só o título sem artistas', () => {
    const results = [
      result('a', { track: track('Faixa A', ['Eu', 'Você']) }),
      result('b', { track: track('Faixa B', []) }),
      result('c', { track: track('Faixa C', ['Outro']) }),
    ];
    expect(toJobItems(results, new Set([2]))).toEqual([
      { videoId: 'a-best', label: 'Eu, Você – Faixa A' },
      { videoId: 'b-best', label: 'Faixa B' },
    ]);
  });
});
