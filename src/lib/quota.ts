/** Cota diária padrão da YouTube Data API v3, em unidades. */
export const DAILY_QUOTA = 10000;

/** Custo de playlists.insert, em unidades. */
const PLAYLIST_INSERT_UNITS = 50;

/** Custo de playlistItems.insert por faixa, em unidades. */
const ITEM_INSERT_UNITS = 50;

/** Unidades necessárias para criar a playlist e inserir `trackCount` faixas. */
export function estimateUnits(trackCount: number): number {
  if (trackCount === 0) return 0;
  return PLAYLIST_INSERT_UNITS + ITEM_INSERT_UNITS * trackCount;
}

/** Maior número de faixas que cabe em uma única cota diária. */
export function maxTracksPerDay(): number {
  return Math.floor((DAILY_QUOTA - PLAYLIST_INSERT_UNITS) / ITEM_INSERT_UNITS);
}
