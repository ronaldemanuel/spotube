import { beforeEach, describe, expect, it, vi } from 'vitest';
import { matchResponseSchema, type MatchRequest } from '../shared/api.js';
import type { MatchResult, Track } from '../shared/types.js';
import { matchTracks } from './_lib/match-tracks.js';
import { MusicSearchError } from './_lib/ytmusic.js';
import { POST } from './match.js';

vi.mock('./_lib/match-tracks.js', () => ({
  matchTracks: vi.fn(),
}));

const track: Track = { title: 'Faixa', artists: ['Artista'], durationMs: 180_000 };

function jsonRequest(body: unknown): Request {
  return new Request('http://localhost/api/match', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

function validBody(count = 1): MatchRequest {
  return { tracks: Array.from({ length: count }, () => track) };
}

beforeEach(() => {
  vi.mocked(matchTracks).mockReset();
});

describe('POST /api/match', () => {
  it('responde 200 com os resultados na ordem das faixas', async () => {
    const results: MatchResult[] = [{ track, confidence: 0, candidates: [], resolvedBy: 'score' }];
    vi.mocked(matchTracks).mockResolvedValue(results);

    const response = await POST(jsonRequest(validBody()));

    expect(response.status).toBe(200);
    expect(matchResponseSchema.parse(await response.json())).toEqual({ results });
  });

  it('responde 400 bad_request quando o body não é JSON', async () => {
    const request = new Request('http://localhost/api/match', { method: 'POST', body: '{não é json' });

    const response = await POST(request);

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: { code: 'bad_request' } });
    expect(matchTracks).not.toHaveBeenCalled();
  });

  it('responde 400 quando a lista de faixas está vazia', async () => {
    const response = await POST(jsonRequest({ tracks: [] }));

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: { code: 'bad_request' } });
    expect(matchTracks).not.toHaveBeenCalled();
  });

  it('responde 400 com 6 faixas e não chama o casamento', async () => {
    const response = await POST(jsonRequest(validBody(6)));

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: { code: 'bad_request' } });
    expect(matchTracks).not.toHaveBeenCalled();
  });

  it('responde 502 com o código do erro quando o YouTube Music bloqueia', async () => {
    vi.mocked(matchTracks).mockRejectedValue(
      new MusicSearchError('upstream_blocked', 'O YouTube Music bloqueou as buscas. Tente novamente mais tarde.'),
    );

    const response = await POST(jsonRequest(validBody()));

    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({
      error: {
        code: 'upstream_blocked',
        message: 'O YouTube Music bloqueou as buscas. Tente novamente mais tarde.',
      },
    });
  });

  it('responde 500 internal sem vazar a mensagem técnica do erro', async () => {
    vi.mocked(matchTracks).mockRejectedValue(new Error('segredo técnico: stack interna'));

    const response = await POST(jsonRequest(validBody()));

    expect(response.status).toBe(500);
    const text = await response.text();
    expect(JSON.parse(text)).toMatchObject({ error: { code: 'internal' } });
    expect(text).not.toContain('segredo técnico');
  });
});
