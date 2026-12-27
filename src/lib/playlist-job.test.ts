import { describe, expect, it } from 'vitest';
import { AuthError, YouTubeError } from './job-types';
import type {
  GoogleAuth,
  JobItem,
  JobStorage,
  PlaylistDraft,
  PlaylistJob,
  RunJobDeps,
  YouTubeClient,
  YouTubeErrorKind,
} from './job-types';
import { createJob, runJob } from './playlist-job';

const draft: PlaylistDraft = { title: 'Minha lista', description: 'Convertida do Spotify', privacy: 'private' };
const PLAYLIST_ID = 'PL-1';

type Operation = 'createPlaylist' | 'insertItem' | 'listVideoIds';
type Scripted = { kind: YouTubeErrorKind; afterEffect: boolean };
/** `null` deixa a chamada passar; serve para intercalar sucessos entre falhas. */
type Plan = Scripted | null;
type Call = { operation: Operation; token: string; videoId?: string };

function itemsFor(...videoIds: string[]): JobItem[] {
  return videoIds.map((videoId) => ({ videoId, label: `Artista – ${videoId}` }));
}

function freshJob(...videoIds: string[]): PlaylistJob {
  return createJob(draft, itemsFor(...videoIds), new Date('2026-01-01T10:00:00.000Z'));
}

function resumedJob(videoIds: string[], overrides: Partial<PlaylistJob>): PlaylistJob {
  return { ...freshJob(...videoIds), playlistId: PLAYLIST_ID, ...overrides };
}

/** Congela o job e tudo o que ele contém: qualquer mutação lança TypeError. */
function freezeJob(job: PlaylistJob): PlaylistJob {
  job.items.forEach((item) => Object.freeze(item));
  job.skipped.forEach((skip) => Object.freeze(skip));
  Object.freeze(job.items);
  Object.freeze(job.skipped);
  Object.freeze(job.draft);
  return Object.freeze(job);
}

function tick(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

function scriptedError(plan: Scripted): YouTubeError {
  return new YouTubeError(plan.kind, `falha simulada: ${plan.kind}`);
}

function createFakeYouTube() {
  const script: Record<Operation, Plan[]> = { createPlaylist: [], insertItem: [], listVideoIds: [] };
  const state = {
    videoIds: [] as string[],
    calls: [] as Call[],
    drafts: [] as PlaylistDraft[],
    active: 0,
    maxActive: 0,
    onInsertStart: null as ((videoId: string) => void) | null,
  };
  const next = (operation: Operation): Plan => script[operation].shift() ?? null;

  const client: YouTubeClient = {
    async createPlaylist(token, playlistDraft) {
      state.calls.push({ operation: 'createPlaylist', token });
      await tick();
      const plan = next('createPlaylist');
      if (plan) throw scriptedError(plan);
      state.drafts.push(playlistDraft);
      return PLAYLIST_ID;
    },
    async insertItem(token, playlistId, videoId) {
      state.calls.push({ operation: 'insertItem', token, videoId });
      state.active += 1;
      state.maxActive = Math.max(state.maxActive, state.active);
      try {
        state.onInsertStart?.(videoId);
        await tick();
        if (playlistId !== PLAYLIST_ID) throw new YouTubeError('playlist_not_found', 'playlist inexistente');
        const plan = next('insertItem');
        // Falha antes do efeito: o vídeo não entrou.
        if (plan && !plan.afterEffect) throw scriptedError(plan);
        state.videoIds.push(videoId);
        // Falha depois do efeito: o vídeo entrou, mas a resposta se perdeu.
        if (plan) throw scriptedError(plan);
      } finally {
        state.active -= 1;
      }
    },
    async listVideoIds(token, playlistId) {
      state.calls.push({ operation: 'listVideoIds', token });
      await tick();
      if (playlistId !== PLAYLIST_ID) throw new YouTubeError('playlist_not_found', 'playlist inexistente');
      const plan = next('listVideoIds');
      if (plan) throw scriptedError(plan);
      return [...state.videoIds];
    },
  };

  return {
    client,
    state,
    fail: (operation: Operation, kind: YouTubeErrorKind, afterEffect = false): void => {
      script[operation].push({ kind, afterEffect });
    },
    pass: (operation: Operation): void => {
      script[operation].push(null);
    },
  };
}

function createFakeAuth() {
  const state = {
    generation: 0,
    getTokenCalls: 0,
    invalidateCalls: 0,
    errors: [] as AuthError[],
    onGetToken: null as (() => void) | null,
  };
  const auth: GoogleAuth = {
    preload: () => Promise.resolve(),
    getToken: async () => {
      state.getTokenCalls += 1;
      state.onGetToken?.();
      const error = state.errors.shift();
      if (error) throw error;
      return `token-${state.generation}`;
    },
    invalidate: () => {
      state.invalidateCalls += 1;
      state.generation += 1;
    },
  };
  return { auth, state };
}

function createFakeStorage() {
  const state = { saves: [] as PlaylistJob[], clears: 0, stored: null as PlaylistJob | null };
  const storage: JobStorage = {
    load: () => state.stored,
    save: (job) => {
      state.saves.push(job);
      state.stored = job;
    },
    clear: () => {
      state.clears += 1;
      state.stored = null;
    },
  };
  return { storage, state };
}

type EnvOptions = {
  signal?: AbortSignal;
  sleep?: (ms: number) => Promise<void>;
};

function createEnv(options: EnvOptions = {}) {
  const youtube = createFakeYouTube();
  const auth = createFakeAuth();
  const storage = createFakeStorage();
  const sleeps: number[] = [];
  const progress: PlaylistJob[] = [];
  const deps: RunJobDeps = {
    youtube: youtube.client,
    auth: auth.auth,
    storage: storage.storage,
    sleep:
      options.sleep ??
      ((ms) => {
        sleeps.push(ms);
        return Promise.resolve();
      }),
    onProgress: (job) => {
      progress.push(job);
    },
    signal: options.signal,
  };
  return { deps, youtube, auth, storage, sleeps, progress };
}

type Env = ReturnType<typeof createEnv>;

function insertedIds(env: Env): (string | undefined)[] {
  return env.youtube.state.calls.filter((call) => call.operation === 'insertItem').map((call) => call.videoId);
}

function operationsOf(env: Env): Operation[] {
  return env.youtube.state.calls.map((call) => call.operation);
}

describe('createJob', () => {
  it('copia draft e itens, começa do zero e não tem playlistId', () => {
    const items = itemsFor('a', 'b');
    const job = createJob(draft, items, new Date('2026-02-03T04:05:06.000Z'));

    expect(job).toEqual({
      version: 1,
      createdAt: '2026-02-03T04:05:06.000Z',
      draft,
      items,
      nextIndex: 0,
      skipped: [],
    });
    expect(job).not.toHaveProperty('playlistId');
    expect(job.draft).not.toBe(draft);
    expect(job.items).not.toBe(items);
  });
});

describe('runJob — fluxo feliz', () => {
  it('cria a playlist, insere na ordem, salva cada passo e termina limpando o progresso', async () => {
    const env = createEnv();

    const outcome = await runJob(freshJob('a', 'b', 'c'), env.deps);

    expect(outcome).toMatchObject({ status: 'done', job: { nextIndex: 3, playlistId: PLAYLIST_ID } });
    expect(env.youtube.state.drafts).toEqual([draft]);
    expect(env.youtube.state.videoIds).toEqual(['a', 'b', 'c']);
    expect(insertedIds(env)).toEqual(['a', 'b', 'c']);
    // saves[0] é o estado inicial; saves[1] é o job logo após criar a playlist.
    expect(env.storage.state.saves[1]).toMatchObject({ playlistId: PLAYLIST_ID, nextIndex: 0 });
    expect(env.storage.state.saves).toHaveLength(5);
    expect(env.progress.map((job) => job.nextIndex)).toEqual([0, 1, 2, 3]);
    expect(env.storage.state.clears).toBe(1);
    expect(env.storage.state.stored).toBeNull();
  });

  it('nunca tem dois inserts em andamento ao mesmo tempo', async () => {
    const env = createEnv();

    await runJob(freshJob('a', 'b', 'c', 'd', 'e'), env.deps);

    expect(env.youtube.state.videoIds).toHaveLength(5);
    expect(env.youtube.state.maxActive).toBe(1);
  });

  it('não altera o job de entrada, mesmo congelado', async () => {
    const env = createEnv();
    const job = freezeJob(freshJob('a', 'b'));

    const outcome = await runJob(job, env.deps);

    expect(outcome.status).toBe('done');
    expect(job.nextIndex).toBe(0);
    expect(job.playlistId).toBeUndefined();
  });
});

describe('runJob — retomada', () => {
  it('item já inserido mas não registrado: avança sem reinserir', async () => {
    const env = createEnv();
    env.youtube.state.videoIds.push('a');

    const outcome = await runJob(resumedJob(['a', 'b', 'c'], { nextIndex: 0 }), env.deps);

    expect(outcome.status).toBe('done');
    expect(env.youtube.state.videoIds).toEqual(['a', 'b', 'c']);
    expect(insertedIds(env)).toEqual(['b', 'c']);
    expect(operationsOf(env)).not.toContain('createPlaylist');
  });

  it('lista igual ao esperado: segue de nextIndex', async () => {
    const env = createEnv();
    env.youtube.state.videoIds.push('a');

    const outcome = await runJob(resumedJob(['a', 'b', 'c'], { nextIndex: 1 }), env.deps);

    expect(outcome.status).toBe('done');
    expect(insertedIds(env)).toEqual(['b', 'c']);
    expect(env.youtube.state.videoIds).toEqual(['a', 'b', 'c']);
  });

  it('com skipped: a conta exclui os pulados e insere só o que falta', async () => {
    const env = createEnv();
    env.youtube.state.videoIds.push('a');
    const job = resumedJob(['a', 'b', 'c'], {
      nextIndex: 2,
      skipped: [{ index: 1, label: 'Artista – b', reason: 'indisponível' }],
    });

    const outcome = await runJob(job, env.deps);

    expect(insertedIds(env)).toEqual(['c']);
    expect(env.youtube.state.videoIds).toEqual(['a', 'c']);
    expect(outcome).toMatchObject({ status: 'done', job: { skipped: [{ index: 1 }] } });
  });

  it('com skipped e o item atual já inserido: não reinsere', async () => {
    const env = createEnv();
    env.youtube.state.videoIds.push('a', 'c');
    const job = resumedJob(['a', 'b', 'c'], {
      nextIndex: 2,
      skipped: [{ index: 1, label: 'Artista – b', reason: 'indisponível' }],
    });

    const outcome = await runJob(job, env.deps);

    expect(outcome).toMatchObject({ status: 'done', job: { nextIndex: 3 } });
    expect(insertedIds(env)).toEqual([]);
    expect(env.youtube.state.videoIds).toEqual(['a', 'c']);
  });

  it('duplicatas legítimas (a,a,b com nextIndex 1): insere o segundo a e o b', async () => {
    const env = createEnv();
    env.youtube.state.videoIds.push('a');

    const outcome = await runJob(resumedJob(['a', 'a', 'b'], { nextIndex: 1 }), env.deps);

    expect(outcome.status).toBe('done');
    expect(insertedIds(env)).toEqual(['a', 'b']);
    expect(env.youtube.state.videoIds).toEqual(['a', 'a', 'b']);
  });

  it('duplicata já inserida mas não registrada: avança sem reinserir', async () => {
    const env = createEnv();
    env.youtube.state.videoIds.push('a', 'a');

    const outcome = await runJob(resumedJob(['a', 'a', 'b'], { nextIndex: 1 }), env.deps);

    expect(outcome.status).toBe('done');
    expect(insertedIds(env)).toEqual(['b']);
    expect(env.youtube.state.videoIds).toEqual(['a', 'a', 'b']);
  });

  it('lista mexida pelo usuário: não apaga nada e segue de nextIndex', async () => {
    const env = createEnv();
    env.youtube.state.videoIds.push('x', 'y');

    const outcome = await runJob(resumedJob(['a', 'b', 'c'], { nextIndex: 1 }), env.deps);

    expect(outcome.status).toBe('done');
    expect(insertedIds(env)).toEqual(['b', 'c']);
    expect(env.youtube.state.videoIds).toEqual(['x', 'y', 'b', 'c']);
  });

  it('video_unavailable na conferência (fora do insert) vira failed', async () => {
    const env = createEnv();
    env.youtube.fail('listVideoIds', 'video_unavailable');

    const outcome = await runJob(resumedJob(['a', 'b'], { nextIndex: 1 }), env.deps);

    expect(outcome).toMatchObject({ status: 'failed', message: expect.stringContaining('indisponível') });
  });
});

describe('runJob — autenticação', () => {
  it('401 uma vez: invalida o token e repete o mesmo item', async () => {
    const env = createEnv();
    env.youtube.fail('insertItem', 'unauthorized');

    const outcome = await runJob(freshJob('a', 'b'), env.deps);

    expect(outcome.status).toBe('done');
    expect(env.auth.state.invalidateCalls).toBe(1);
    const inserts = env.youtube.state.calls.filter((call) => call.operation === 'insertItem');
    expect(inserts.map((call) => call.videoId)).toEqual(['a', 'a', 'b']);
    expect(inserts.map((call) => call.token)).toEqual(['token-0', 'token-1', 'token-1']);
    expect(env.youtube.state.videoIds).toEqual(['a', 'b']);
  });

  it('401 duas vezes seguidas: pausa por auth e mantém o progresso', async () => {
    const env = createEnv();
    env.youtube.fail('insertItem', 'unauthorized');
    env.youtube.fail('insertItem', 'unauthorized');

    const outcome = await runJob(freshJob('a', 'b'), env.deps);

    expect(outcome).toMatchObject({ status: 'paused', reason: 'auth' });
    expect(env.auth.state.invalidateCalls).toBe(1);
    expect(env.youtube.state.videoIds).toEqual([]);
    expect(env.storage.state.clears).toBe(0);
    expect(env.storage.state.stored).not.toBeNull();
  });

  it('401s separados por sucessos não pausam', async () => {
    const env = createEnv();
    env.youtube.fail('insertItem', 'unauthorized');
    env.youtube.pass('insertItem');
    env.youtube.fail('insertItem', 'unauthorized');
    env.youtube.pass('insertItem');

    const outcome = await runJob(freshJob('a', 'b', 'c'), env.deps);

    expect(outcome.status).toBe('done');
    expect(env.auth.state.invalidateCalls).toBe(2);
    expect(env.youtube.state.videoIds).toEqual(['a', 'b', 'c']);
  });

  it.each(['popup_blocked', 'denied'] as const)('AuthError %s pausa por auth', async (kind) => {
    const env = createEnv();
    env.auth.state.errors.push(new AuthError(kind, `falha de auth: ${kind}`));

    const outcome = await runJob(freshJob('a'), env.deps);

    expect(outcome).toMatchObject({ status: 'paused', reason: 'auth' });
    expect(env.youtube.state.calls).toHaveLength(0);
  });

  it.each(['not_configured', 'unavailable'] as const)('AuthError %s falha com a mensagem do erro', async (kind) => {
    const env = createEnv();
    env.auth.state.errors.push(new AuthError(kind, `falha de auth: ${kind}`));

    const outcome = await runJob(freshJob('a'), env.deps);

    expect(outcome).toMatchObject({ status: 'failed', message: `falha de auth: ${kind}` });
    expect(env.storage.state.stored).not.toBeNull();
  });
});

describe('runJob — quota e falhas transitórias', () => {
  it('quota pausa e mantém o progresso', async () => {
    const env = createEnv();
    env.youtube.fail('insertItem', 'quota');

    const outcome = await runJob(freshJob('a', 'b'), env.deps);

    expect(outcome).toMatchObject({ status: 'paused', reason: 'quota', job: { nextIndex: 0 } });
    expect(env.storage.state.stored).toMatchObject({ playlistId: PLAYLIST_ID, nextIndex: 0 });
  });

  it('transient recuperando: espera 1s e repete com conferência', async () => {
    const env = createEnv();
    env.youtube.fail('insertItem', 'transient');

    const outcome = await runJob(freshJob('a', 'b', 'c'), env.deps);

    expect(outcome.status).toBe('done');
    expect(env.sleeps).toEqual([1000]);
    expect(env.youtube.state.videoIds).toEqual(['a', 'b', 'c']);
  });

  it('transient persistente: 4 esperas crescentes e depois pausa por network, mantendo o progresso', async () => {
    const env = createEnv();
    for (let attempt = 0; attempt < 5; attempt += 1) env.youtube.fail('insertItem', 'transient');

    const outcome = await runJob(freshJob('a', 'b'), env.deps);

    expect(outcome).toMatchObject({ status: 'paused', reason: 'network' });
    expect(env.sleeps).toEqual([1000, 2000, 4000, 8000]);
    expect(env.youtube.state.videoIds).toEqual([]);
    expect(env.storage.state.stored).not.toBeNull();
  });

  it('insert que entrou apesar do transient: não duplica', async () => {
    const env = createEnv();
    env.youtube.fail('insertItem', 'transient', true);

    const outcome = await runJob(freshJob('a', 'b', 'c'), env.deps);

    expect(outcome.status).toBe('done');
    expect(insertedIds(env)).toEqual(['a', 'b', 'c']);
    expect(env.youtube.state.videoIds).toEqual(['a', 'b', 'c']);
  });

  it('conferência que falha não reinsere às cegas', async () => {
    const env = createEnv();
    env.youtube.fail('insertItem', 'transient');
    env.youtube.fail('listVideoIds', 'transient');

    const outcome = await runJob(freshJob('a', 'b', 'c'), env.deps);

    expect(outcome.status).toBe('done');
    expect(env.sleeps).toEqual([1000, 2000]);
    expect(operationsOf(env)).toEqual([
      'createPlaylist',
      'insertItem',
      'listVideoIds',
      'listVideoIds',
      'insertItem',
      'insertItem',
      'insertItem',
    ]);
    expect(env.youtube.state.videoIds).toEqual(['a', 'b', 'c']);
  });

  it('createPlaylist com transient repete e cria uma única playlist', async () => {
    const env = createEnv();
    env.youtube.fail('createPlaylist', 'transient');

    const outcome = await runJob(freshJob('a'), env.deps);

    expect(outcome.status).toBe('done');
    expect(env.sleeps).toEqual([1000]);
    expect(env.youtube.state.drafts).toHaveLength(1);
  });
});

describe('runJob — erros da API', () => {
  it('video_unavailable no insert vira skipped e segue', async () => {
    const env = createEnv();
    env.youtube.fail('insertItem', 'video_unavailable');

    const outcome = await runJob(freshJob('a', 'b', 'c'), env.deps);

    expect(outcome).toMatchObject({
      status: 'done',
      job: { skipped: [{ index: 0, label: 'Artista – a' }] },
    });
    expect(env.youtube.state.videoIds).toEqual(['b', 'c']);
  });

  it('playlist_not_found vira failed e limpa o progresso', async () => {
    const env = createEnv();
    env.youtube.fail('insertItem', 'playlist_not_found');

    const outcome = await runJob(freshJob('a'), env.deps);

    expect(outcome).toMatchObject({ status: 'failed', message: expect.stringContaining('apagada') });
    expect(env.storage.state.clears).toBe(1);
    expect(env.storage.state.stored).toBeNull();
  });

  it('no_channel vira failed orientando criar um canal e mantém o progresso', async () => {
    const env = createEnv();
    env.youtube.fail('createPlaylist', 'no_channel');

    const outcome = await runJob(freshJob('a'), env.deps);

    expect(outcome).toMatchObject({ status: 'failed', message: expect.stringContaining('canal') });
    expect(env.storage.state.clears).toBe(0);
    expect(env.storage.state.stored).not.toBeNull();
  });

  it('other vira failed com a mensagem do erro e mantém o progresso', async () => {
    const env = createEnv();
    env.youtube.fail('insertItem', 'other');

    const outcome = await runJob(freshJob('a'), env.deps);

    expect(outcome).toMatchObject({ status: 'failed', message: expect.stringContaining('falha simulada: other') });
    expect(env.storage.state.stored).not.toBeNull();
  });

  it('erro desconhecido (ex.: onProgress lança) vira failed e não rejeita', async () => {
    const env = createEnv();
    env.deps.onProgress = () => {
      throw new Error('disco cheio');
    };

    const outcome = await runJob(freshJob('a'), env.deps);

    expect(outcome).toMatchObject({ status: 'failed', message: expect.stringContaining('disco cheio') });
  });
});

describe('runJob — cancelamento', () => {
  it('abort antes de começar: pausa por cancelled sem chamar o YouTube, mas salva o job', async () => {
    const controller = new AbortController();
    controller.abort();
    const env = createEnv({ signal: controller.signal });

    const outcome = await runJob(freshJob('a'), env.deps);

    expect(outcome).toMatchObject({ status: 'paused', reason: 'cancelled' });
    expect(env.youtube.state.calls).toHaveLength(0);
    expect(env.storage.state.saves).toHaveLength(1);
  });

  it('abort durante o getToken é checado de novo antes da chamada', async () => {
    const controller = new AbortController();
    const env = createEnv({ signal: controller.signal });
    env.auth.state.onGetToken = () => controller.abort();

    const outcome = await runJob(freshJob('a'), env.deps);

    expect(outcome).toMatchObject({ status: 'paused', reason: 'cancelled' });
    expect(env.youtube.state.calls).toHaveLength(0);
  });

  it('abort durante um insert: o insert termina, é salvo e só então pausa', async () => {
    const controller = new AbortController();
    const env = createEnv({ signal: controller.signal });
    env.youtube.state.onInsertStart = (videoId) => {
      if (videoId === 'a') controller.abort();
    };

    const outcome = await runJob(freshJob('a', 'b', 'c'), env.deps);

    expect(outcome).toMatchObject({ status: 'paused', reason: 'cancelled', job: { nextIndex: 1 } });
    expect(env.youtube.state.videoIds).toEqual(['a']);
    expect(env.storage.state.stored).toMatchObject({ nextIndex: 1, playlistId: PLAYLIST_ID });
  });

  it('abort durante o último item: termina como done', async () => {
    const controller = new AbortController();
    const env = createEnv({ signal: controller.signal });
    env.youtube.state.onInsertStart = () => controller.abort();

    const outcome = await runJob(freshJob('a'), env.deps);

    expect(outcome.status).toBe('done');
  });

  it('abort durante a espera entre tentativas: pausa por cancelled sem perder progresso', async () => {
    const controller = new AbortController();
    let markStarted: () => void = () => undefined;
    const started = new Promise<void>((resolve) => {
      markStarted = resolve;
    });
    const env = createEnv({
      signal: controller.signal,
      // Sleep que nunca resolve: só o abort pode encerrar a espera.
      sleep: () => {
        markStarted();
        return new Promise<void>(() => undefined);
      },
    });
    env.youtube.fail('insertItem', 'transient');

    const outcome = runJob(freshJob('a', 'b'), env.deps);
    await started;
    controller.abort();

    await expect(outcome).resolves.toMatchObject({ status: 'paused', reason: 'cancelled' });
    expect(env.storage.state.stored).toMatchObject({ playlistId: PLAYLIST_ID, nextIndex: 0 });
  });
});
