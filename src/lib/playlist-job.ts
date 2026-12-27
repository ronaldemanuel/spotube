import { AuthError, YouTubeError } from './job-types';
import type {
  JobItem,
  JobOutcome,
  PauseReason,
  PlaylistDraft,
  PlaylistJob,
  RunJobDeps,
  SkippedItem,
} from './job-types';

/** Esperas antes de cada nova tentativa de uma operação transitória (5 tentativas no total). */
const BACKOFF_MS: readonly number[] = [1000, 2000, 4000, 8000];

type Stop = { status: 'paused'; reason: PauseReason } | { status: 'failed'; message: string };

/** Interrompe a execução com um resultado final; não sai da função `run`. */
class Halt extends Error {
  readonly stop: Stop;

  constructor(stop: Stop) {
    super(stop.status === 'failed' ? stop.message : stop.reason);
    this.name = 'Halt';
    this.stop = stop;
  }
}

type Attempt<T> = { done: true; value: T } | { done: false };

/** Contador de falhas transitórias de uma mesma unidade de trabalho. */
type Budget = { retries: number };

const newBudget = (): Budget => ({ retries: 0 });

export function createJob(draft: PlaylistDraft, items: JobItem[], now: Date = new Date()): PlaylistJob {
  return {
    version: 1,
    createdAt: now.toISOString(),
    draft: { ...draft },
    items: items.map((item) => ({ ...item })),
    nextIndex: 0,
    skipped: [],
  };
}

export async function runJob(job: PlaylistJob, deps: RunJobDeps): Promise<JobOutcome> {
  return new JobRunner(job, deps).run();
}

/** Todos os videoIds que deveriam estar na playlist antes do item atual. */
function expectedIds(job: PlaylistJob): string[] {
  return job.items
    .slice(0, job.nextIndex)
    .filter((_, index) => !job.skipped.some((skip) => skip.index === index))
    .map((item) => item.videoId);
}

/**
 * Indica se a playlist tem exatamente o esperado mais o item atual no fim, ou seja,
 * o insert anterior entrou mas o progresso não foi salvo.
 */
function hasOneMoreThanExpected(ids: string[], job: PlaylistJob): boolean {
  const next = job.items[job.nextIndex];
  const expected = expectedIds(job);
  if (next === undefined || ids.length !== expected.length + 1) return false;
  if (ids[ids.length - 1] !== next.videoId) return false;
  return expected.every((videoId, index) => ids[index] === videoId);
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

class JobRunner {
  private job: PlaylistJob;
  private readonly deps: RunJobDeps;
  /** 401 seguidos sem nenhuma operação bem-sucedida no meio. */
  private unauthorizedStreak = 0;

  constructor(job: PlaylistJob, deps: RunJobDeps) {
    this.job = job;
    this.deps = deps;
  }

  async run(): Promise<JobOutcome> {
    try {
      this.deps.storage.save(this.job);
      await this.reconcile();
      const playlistId = await this.ensurePlaylist();
      while (this.job.nextIndex < this.job.items.length) {
        await this.insertCurrent(playlistId);
      }
      this.deps.storage.clear();
      return { status: 'done', job: this.job };
    } catch (error) {
      return this.outcomeFor(error);
    }
  }

  /** Playlist existe mas o progresso não registrou o último insert (a aba pode ter fechado antes do save). */
  private async reconcile(): Promise<void> {
    const { playlistId } = this.job;
    if (playlistId === undefined || this.job.nextIndex >= this.job.items.length) return;
    const ids = await this.callUntilDone(
      (token) => this.deps.youtube.listVideoIds(token, playlistId),
      newBudget(),
    );
    if (hasOneMoreThanExpected(ids, this.job)) this.advance();
  }

  private async ensurePlaylist(): Promise<string> {
    const existing = this.job.playlistId;
    if (existing !== undefined) return existing;
    const draft = this.job.draft;
    const playlistId = await this.callUntilDone(
      (token) => this.deps.youtube.createPlaylist(token, draft),
      newBudget(),
    );
    // Salvar o id logo após criar evita criar uma segunda playlist se a aba fechar agora.
    this.commit({ ...this.job, playlistId });
    return playlistId;
  }

  private async insertCurrent(playlistId: string): Promise<void> {
    const index = this.job.nextIndex;
    const item = this.job.items[index];
    if (item === undefined) throw new Error(`O item ${index} não existe na lista.`);
    const budget = newBudget();
    // Depois de um transient o insert pode ter entrado; é preciso conferir antes de reinserir.
    let mustConfirm = false;
    for (;;) {
      if (mustConfirm) {
        const confirmed = await this.attempt(
          (token) => this.deps.youtube.listVideoIds(token, playlistId),
          budget,
        );
        if (!confirmed.done) continue;
        if (hasOneMoreThanExpected(confirmed.value, this.job)) {
          this.advance();
          return;
        }
      }
      const inserted = await this.insertOnce(playlistId, item, budget);
      if (inserted === 'skipped') {
        this.skip(index, item);
        return;
      }
      if (inserted.done) {
        this.advance();
        return;
      }
      mustConfirm = true;
    }
  }

  private async insertOnce(
    playlistId: string,
    item: JobItem,
    budget: Budget,
  ): Promise<Attempt<void> | 'skipped'> {
    try {
      return await this.attempt(
        (token) => this.deps.youtube.insertItem(token, playlistId, item.videoId),
        budget,
      );
    } catch (error) {
      if (error instanceof YouTubeError && error.kind === 'video_unavailable') return 'skipped';
      throw error;
    }
  }

  /** Repete a operação até ela dar certo; qualquer outro resultado já foi tratado em `attempt`. */
  private async callUntilDone<T>(operation: (token: string) => Promise<T>, budget: Budget): Promise<T> {
    for (;;) {
      const result = await this.attempt(operation, budget);
      if (result.done) return result.value;
    }
  }

  /**
   * Uma tentativa: pega o token, executa a operação e trata erros. Um 401 é repetido
   * internamente; um transient espera e devolve `done: false` para o chamador decidir.
   */
  private async attempt<T>(operation: (token: string) => Promise<T>, budget: Budget): Promise<Attempt<T>> {
    for (;;) {
      this.throwIfCancelled();
      const token = await this.getToken();
      // O getToken pode demorar (popup): a pausa pedida nesse meio tempo vale antes da chamada.
      this.throwIfCancelled();
      try {
        const value = await operation(token);
        this.unauthorizedStreak = 0;
        return { done: true, value };
      } catch (error) {
        if (!(error instanceof YouTubeError)) throw error;
        if (error.kind === 'unauthorized') {
          if (this.unauthorizedStreak > 0) throw new Halt({ status: 'paused', reason: 'auth' });
          this.unauthorizedStreak += 1;
          this.deps.auth.invalidate();
        } else if (error.kind === 'quota') {
          throw new Halt({ status: 'paused', reason: 'quota' });
        } else if (error.kind === 'transient') {
          await this.waitBeforeRetry(budget);
          return { done: false };
        } else {
          throw error;
        }
      }
    }
  }

  private async getToken(): Promise<string> {
    try {
      return await this.deps.auth.getToken();
    } catch (error) {
      if (error instanceof AuthError) {
        if (error.kind === 'popup_blocked' || error.kind === 'denied') {
          throw new Halt({ status: 'paused', reason: 'auth' });
        }
        throw new Halt({ status: 'failed', message: error.message });
      }
      throw error;
    }
  }

  private async waitBeforeRetry(budget: Budget): Promise<void> {
    const delay = BACKOFF_MS[budget.retries];
    if (delay === undefined) throw new Halt({ status: 'paused', reason: 'network' });
    budget.retries += 1;
    await this.sleepUnlessCancelled(delay);
  }

  private async sleepUnlessCancelled(ms: number): Promise<void> {
    const signal = this.deps.signal;
    const sleep = this.deps.sleep ?? defaultSleep;
    if (signal === undefined) {
      await sleep(ms);
      return;
    }
    this.throwIfCancelled();
    let removeListener: () => void = () => undefined;
    const aborted = new Promise<'aborted'>((resolve) => {
      const onAbort = (): void => resolve('aborted');
      signal.addEventListener('abort', onAbort, { once: true });
      removeListener = () => signal.removeEventListener('abort', onAbort);
    });
    try {
      const winner = await Promise.race([sleep(ms).then((): 'slept' => 'slept'), aborted]);
      if (winner === 'aborted') throw cancelled();
    } finally {
      removeListener();
    }
  }

  private throwIfCancelled(): void {
    if (this.deps.signal?.aborted) throw cancelled();
  }

  private advance(): void {
    this.commit({ ...this.job, nextIndex: this.job.nextIndex + 1 });
  }

  private skip(index: number, item: JobItem): void {
    const skipped: SkippedItem = {
      index,
      label: item.label,
      reason: 'vídeo indisponível (removido, privado ou não permitido em playlists)',
    };
    this.commit({ ...this.job, nextIndex: index + 1, skipped: [...this.job.skipped, skipped] });
  }

  private commit(next: PlaylistJob): void {
    this.deps.storage.save(next);
    this.job = next;
    this.deps.onProgress?.(next);
  }

  private outcomeFor(error: unknown): JobOutcome {
    const { job } = this;
    const failed = (message: string): JobOutcome => ({ status: 'failed', job, message });

    if (error instanceof Halt) return { ...error.stop, job };

    if (error instanceof YouTubeError) {
      switch (error.kind) {
        case 'playlist_not_found':
          this.clearStorageQuietly();
          return failed(
            'A playlist foi apagada no YouTube durante a conversão. O progresso local foi descartado; comece uma nova conversão.',
          );
        case 'no_channel':
          return failed(
            'Sua conta do YouTube não tem um canal. Crie um canal no YouTube e tente de novo.',
          );
        case 'video_unavailable':
          return failed(`Um vídeo da playlist está indisponível no YouTube: ${error.message}`);
        default:
          return failed(`Erro do YouTube: ${error.message}`);
      }
    }

    return failed(`Erro inesperado: ${error instanceof Error ? error.message : String(error)}`);
  }

  private clearStorageQuietly(): void {
    try {
      this.deps.storage.clear();
    } catch {
      // Falhar ao limpar não deve trocar o resultado que já foi decidido.
    }
  }
}

function cancelled(): Halt {
  return new Halt({ status: 'paused', reason: 'cancelled' });
}
