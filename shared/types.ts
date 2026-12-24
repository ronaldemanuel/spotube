/** Faixa lida da playlist do Spotify. */
export type Track = {
  title: string;
  artists: string[];
  durationMs: number;
  spotifyUri?: string;
};

/** Candidato encontrado no YouTube Music para uma faixa. */
export type Candidate = {
  videoId: string;
  title: string;
  artists: string[];
  durationMs?: number;
  kind: 'song' | 'video';
  thumbnailUrl?: string;
  score: number;
};

/** Resultado do casamento de uma faixa com os candidatos do YouTube. */
export type MatchResult = {
  track: Track;
  best?: Candidate;
  /** 0..1 */
  confidence: number;
  /** Top N, ordenados por score. */
  candidates: Candidate[];
  resolvedBy: 'score' | 'llm' | 'user';
};

export type HealthResponse = {
  ok: true;
};
