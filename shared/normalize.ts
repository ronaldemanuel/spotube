import type { Track } from './types.js';

/** Query para o YouTube Music: artista principal + título limpo, preservando o marcador de versão. */
export function buildSearchQuery(track: Track): string {
  throw new Error(`Não implementado (fase B): ${track.title}`);
}
