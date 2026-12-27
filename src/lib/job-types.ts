/** Contrato entre a criação da playlist (`src/lib/`) e a interface. */

export type Privacy = 'private' | 'unlisted' | 'public';

export type PlaylistDraft = { title: string; description: string; privacy: Privacy };

export type JobItem = { videoId: string; /** "Artista – Título", para a tela. */ label: string };

export type SkippedItem = { index: number; label: string; reason: string };

/** Estado persistido: tudo o que é preciso para retomar depois de recarregar a página. */
export type PlaylistJob = {
  version: 1;
  createdAt: string;
  draft: PlaylistDraft;
  items: JobItem[];
  /** Ausente até a playlist existir no YouTube. */
  playlistId?: string;
  /** Próximo item a inserir; igual a items.length quando terminou. */
  nextIndex: number;
  skipped: SkippedItem[];
};

export type PauseReason =
  | 'auth' // o usuário precisa reconectar (popup bloqueado, consentimento negado)
  | 'quota' // cota diária esgotada
  | 'network' // falhas transitórias persistiram
  | 'cancelled'; // o usuário pausou

export type JobOutcome =
  | { status: 'done'; job: PlaylistJob }
  | { status: 'paused'; job: PlaylistJob; reason: PauseReason }
  | { status: 'failed'; job: PlaylistJob; message: string };

export type YouTubeErrorKind =
  | 'unauthorized' // 401
  | 'quota' // 403 quotaExceeded / dailyLimitExceeded
  | 'video_unavailable' // vídeo removido, privado ou não permitido em playlist
  | 'playlist_not_found' // a playlist foi apagada no meio do processo
  | 'no_channel' // conta sem canal no YouTube
  | 'transient' // 409, 429, 5xx, rateLimitExceeded, erro de rede
  | 'other';

export class YouTubeError extends Error {
  readonly kind: YouTubeErrorKind;
  constructor(kind: YouTubeErrorKind, message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'YouTubeError';
    this.kind = kind;
  }
}

/** Todos os métodos rejeitam com YouTubeError. */
export type YouTubeClient = {
  createPlaylist(token: string, draft: PlaylistDraft): Promise<string>;
  insertItem(token: string, playlistId: string, videoId: string): Promise<void>;
  /** Todos os videoIds da playlist, em ordem (pagina internamente). */
  listVideoIds(token: string, playlistId: string): Promise<string[]>;
};

export class AuthError extends Error {
  readonly kind: 'popup_blocked' | 'denied' | 'unavailable' | 'not_configured';
  constructor(kind: AuthError['kind'], message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'AuthError';
    this.kind = kind;
  }
}

export type GoogleAuth = {
  /** Carrega o script do Google com antecedência, para o clique abrir o popup sem ser bloqueado. */
  preload(): Promise<void>;
  /** Devolve o token em memória se ainda vale; senão pede outro. Rejeita com AuthError. */
  getToken(): Promise<string>;
  /** Descarta o token atual (após um 401). */
  invalidate(): void;
};

export type JobStorage = {
  load(): PlaylistJob | null;
  save(job: PlaylistJob): void;
  clear(): void;
};

export type RunJobDeps = {
  youtube: YouTubeClient;
  auth: GoogleAuth;
  storage: JobStorage;
  onProgress?: (job: PlaylistJob) => void;
  signal?: AbortSignal;
  /** Injetável nos testes. */
  sleep?: (ms: number) => Promise<void>;
};
