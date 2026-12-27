import { Innertube } from 'youtubei.js';
import type { RawCandidate } from '../../shared/types.js';
import { mapSearchItems } from './ytmusic-map.js';

export type MusicSearcher = {
  search(query: string, kind: 'song' | 'video'): Promise<RawCandidate[]>;
};

export class MusicSearchError extends Error {
  readonly code: 'upstream_blocked' | 'upstream_unavailable';

  constructor(
    code: 'upstream_blocked' | 'upstream_unavailable',
    message: string,
    options?: { cause?: unknown },
  ) {
    super(message, options);
    this.name = 'MusicSearchError';
    this.code = code;
  }
}

/** Só a parte do Innertube que usamos, para os testes injetarem um falso. */
export type YtMusicSession = {
  music: {
    search(
      query: string,
      filters: { type: 'song' | 'video' },
    ): Promise<{
      songs?: { contents?: Iterable<unknown> };
      videos?: { contents?: Iterable<unknown> };
    }>;
  };
};

const MAX_RESULTS = 10;
const TIMEOUT_MS = 10_000;

// youtubei.js não expõe um tipo de erro próprio para bloqueio: a classificação
// é feita pelo texto da mensagem (e do `info`, com o corpo da resposta HTTP).
const BLOCKED_PATTERNS: readonly RegExp[] = [
  /status code (403|429)\b/i,
  /:\s*(403|429)$/,
  /\bbot\b/i,
  /captcha/i,
  /sign in to confirm/i,
];

const BLOCKED_MESSAGE = 'O YouTube Music bloqueou as buscas.';
const UNAVAILABLE_MESSAGE = 'Não foi possível buscar no YouTube Music.';

async function defaultCreateSession(): Promise<YtMusicSession> {
  return Innertube.create({ generate_session_locally: true, retrieve_player: false });
}

function toSearchError(error: unknown): MusicSearchError {
  if (error instanceof MusicSearchError) return error;

  const texts: string[] = [];
  if (error instanceof Error) {
    texts.push(error.message);
    if ('info' in error && typeof error.info === 'string') texts.push(error.info);
  }

  const blocked = texts.some((text) => BLOCKED_PATTERNS.some((pattern) => pattern.test(text)));
  return blocked
    ? new MusicSearchError('upstream_blocked', BLOCKED_MESSAGE, { cause: error })
    : new MusicSearchError('upstream_unavailable', UNAVAILABLE_MESSAGE, { cause: error });
}

export function createYtMusicSearcher(options?: {
  createSession?: () => Promise<YtMusicSession>;
}): MusicSearcher {
  const createSession = options?.createSession ?? defaultCreateSession;
  let sessionPromise: Promise<YtMusicSession> | undefined;

  // Uma única criação compartilhada; se ela falhar, a próxima chamada tenta de novo.
  function getSession(): Promise<YtMusicSession> {
    if (!sessionPromise) {
      const pending = createSession();
      sessionPromise = pending;
      pending.catch(() => {
        if (sessionPromise === pending) sessionPromise = undefined;
      });
    }
    return sessionPromise;
  }

  async function run(query: string, kind: 'song' | 'video'): Promise<RawCandidate[]> {
    try {
      const session = await getSession();
      const result = await session.music.search(query, { type: kind });
      const contents = kind === 'song' ? result.songs?.contents : result.videos?.contents;
      if (!contents) return [];
      return mapSearchItems(Array.from(contents), kind).slice(0, MAX_RESULTS);
    } catch (error) {
      throw toSearchError(error);
    }
  }

  return {
    async search(query, kind) {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          reject(new MusicSearchError('upstream_unavailable', UNAVAILABLE_MESSAGE));
        }, TIMEOUT_MS);
      });

      try {
        return await Promise.race([run(query, kind), timeout]);
      } finally {
        clearTimeout(timer);
      }
    },
  };
}
