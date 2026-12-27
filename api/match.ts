import { matchRequestSchema, type MatchResponse } from '../shared/api.js';
import { errorResponse } from './_lib/http.js';
import { matchTracks } from './_lib/match-tracks.js';
import { createPoliteSearcher } from './_lib/polite-searcher.js';
import { MusicSearchError, createYtMusicSearcher } from './_lib/ytmusic.js';

const searcher = createPoliteSearcher(createYtMusicSearcher());

export async function POST(request: Request): Promise<Response> {
  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return errorResponse('bad_request', 'O corpo da requisição não é um JSON válido.');
  }

  const parsed = matchRequestSchema.safeParse(json);
  if (!parsed.success) {
    return errorResponse('bad_request', 'Envie de 1 a 5 faixas no formato esperado.');
  }

  try {
    const results = await matchTracks(parsed.data.tracks, searcher);
    const body: MatchResponse = { results };
    return Response.json(body);
  } catch (error) {
    if (error instanceof MusicSearchError) return errorResponse(error.code, error.message);
    console.error('Falha inesperada em POST /api/match', error);
    return errorResponse('internal', 'Erro interno ao casar as faixas. Tente novamente.');
  }
}
