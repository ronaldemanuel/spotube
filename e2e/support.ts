/**
 * Mundo simulado dos testes E2E: nenhuma requisição sai da máquina. Spotify e YouTube Music são
 * simulados em /api, o login do Google por um script falso e a YouTube Data API por um estado em
 * memória. Qualquer outra requisição é abortada e faz o teste falhar.
 */
import { test as base, expect } from '@playwright/test';
import type { BrowserContext, Page, Route } from '@playwright/test';
import type { ApiErrorCode } from '../shared/api.js';
import type { Candidate, MatchResult, Track } from '../shared/types.js';

export { expect };

export const PLAYLIST_ID = '37i9dQZF1DXcBWIGoYBM5M';
export const LINK = `https://open.spotify.com/playlist/${PLAYLIST_ID}`;

const PIXEL = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mN0aPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);

export type Level = 'high' | 'medium' | 'low' | 'none' | 'error';

export type ApiFailure = { status: number; code: ApiErrorCode; message: string };

export function makeTracks(count: number): Track[] {
  return Array.from({ length: count }, (_, i) => ({
    title: `Música ${i + 1}`,
    artists: [`Artista ${i + 1}`],
    durationMs: 180_000 + i * 1000,
  }));
}

function trackNumber(track: Track): number {
  return Number(track.title.split(' ')[1]);
}

/** Vídeo principal da faixa n: `vid-n`. Alternativa oferecida no seletor: `vid-n-alt`. */
function candidatesFor(track: Track, score: number): Candidate[] {
  const n = trackNumber(track);
  const make = (videoId: string, title: string, value: number): Candidate => ({
    videoId,
    title,
    artists: track.artists,
    durationMs: track.durationMs,
    kind: 'song',
    thumbnailUrl: `https://i.ytimg.com/vi/${videoId}/default.jpg`,
    score: value,
  });
  return [make(`vid-${n}`, track.title, score), make(`vid-${n}-alt`, `${track.title} (ao vivo)`, score - 0.1)];
}

export function makeResult(track: Track, level: Level = 'high'): MatchResult {
  if (level === 'error') {
    return { track, confidence: 0, candidates: [], resolvedBy: 'score', error: 'A busca desta faixa falhou.' };
  }
  if (level === 'none') return { track, confidence: 0, candidates: [], resolvedBy: 'score' };
  const score = level === 'high' ? 0.95 : level === 'medium' ? 0.7 : 0.45;
  const candidates = candidatesFor(track, score);
  return { track, best: candidates[0], confidence: score, candidates, resolvedBy: 'score' };
}

/** Falha devolvida por uma chamada da YouTube Data API. `hang` aplica o insert e nunca responde. */
export type YouTubeReply = 'ok' | 'hang' | { status: number; reason: string };

export type World = {
  /** Ajustáveis pelo teste, antes ou durante o fluxo. */
  playlistName: string;
  tracks: Track[];
  possiblyTruncated: boolean;
  playlistFailure?: ApiFailure;
  /** `call` começa em 1 e conta as chamadas a /api/match. */
  match: (tracks: Track[], call: number) => MatchResult[] | ApiFailure;
  /** Quando definido, /api/match só responde depois que a promessa resolver. */
  matchGate?: Promise<void>;
  /** `attempt` começa em 1 e conta as tentativas de insert, de qualquer vídeo. */
  onInsert: (videoId: string, attempt: number) => YouTubeReply;
  insertDelayMs: number;
  /** Respostas do popup do Google, consumidas em ordem; vazia significa 'ok'. */
  googleReplies: ('ok' | 'popup_blocked')[];

  /** Registros. */
  playlistRequests: number;
  matchRequests: Track[][];
  playlists: { id: string; title: string; privacy: string; videoIds: string[] }[];
  /** videoIds que entraram de fato, em ordem de chegada. */
  inserted: string[];
  insertAttempts: number;
  maxParallelInserts: number;
  tokensIssued: number;
  violations: string[];
};

function newWorld(): World {
  return {
    playlistName: 'Minha playlist',
    tracks: makeTracks(3),
    possiblyTruncated: false,
    match: (tracks) => tracks.map((track) => makeResult(track)),
    onInsert: () => 'ok',
    insertDelayMs: 25,
    googleReplies: [],
    playlistRequests: 0,
    matchRequests: [],
    playlists: [],
    inserted: [],
    insertAttempts: 0,
    maxParallelInserts: 0,
    tokensIssued: 0,
    violations: [],
  };
}

const GSI_SCRIPT = `
window.google = { accounts: { oauth2: { initTokenClient(config) {
  return { requestAccessToken() {
    window.__googleReply().then((reply) => {
      if (reply === 'popup_blocked') config.error_callback({ type: 'popup_failed_to_open' });
      else config.callback({ access_token: reply, expires_in: 3600, scope: config.scope });
    });
  } };
} } } };
`;

const CORS = { 'access-control-allow-origin': '*' };

function json(route: Route, body: unknown, status = 200): Promise<void> {
  return route.fulfill({ status, headers: CORS, contentType: 'application/json', body: JSON.stringify(body) });
}

function apiFailure(route: Route, failure: ApiFailure): Promise<void> {
  return json(route, { error: { code: failure.code, message: failure.message } }, failure.status);
}

function youtubeFailure(route: Route, status: number, reason: string): Promise<void> {
  return json(route, { error: { code: status, message: reason, errors: [{ reason }] } }, status);
}

async function mockWorld(context: BrowserContext, world: World, origin: string): Promise<void> {
  // Registrada primeiro: no Playwright a última rota registrada vence, então esta é a rede de segurança.
  await context.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (url.origin === origin && !url.pathname.startsWith('/api/')) return route.continue();
    world.violations.push(`${route.request().method()} ${url.href}`);
    return route.abort();
  });

  await context.exposeFunction('__googleReply', () => {
    const reply = world.googleReplies.shift() ?? 'ok';
    if (reply !== 'ok') return reply;
    world.tokensIssued += 1;
    return `token-${world.tokensIssued}`;
  });

  await context.route('https://accounts.google.com/gsi/client', (route) =>
    route.fulfill({ contentType: 'text/javascript', body: GSI_SCRIPT }),
  );

  await context.route('https://i.ytimg.com/**', (route) =>
    route.fulfill({ contentType: 'image/png', body: PIXEL }),
  );

  await context.route(`${origin}/api/spotify/playlist`, (route) => {
    world.playlistRequests += 1;
    if (world.playlistFailure) return apiFailure(route, world.playlistFailure);
    return json(route, {
      id: PLAYLIST_ID,
      name: world.playlistName,
      tracks: world.tracks,
      possiblyTruncated: world.possiblyTruncated,
    });
  });

  await context.route(`${origin}/api/match`, async (route) => {
    const { tracks } = route.request().postDataJSON() as { tracks: Track[] };
    world.matchRequests.push(tracks);
    const call = world.matchRequests.length;
    await world.matchGate;
    const reply = world.match(tracks, call);
    return Array.isArray(reply) ? json(route, { results: reply }) : apiFailure(route, reply);
  });

  let parallel = 0;
  await context.route('https://www.googleapis.com/youtube/v3/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const resource = url.pathname.split('/').pop();
    if (!request.headers()['authorization']?.startsWith('Bearer token-')) {
      return youtubeFailure(route, 401, 'authError');
    }

    if (resource === 'playlists' && request.method() === 'POST') {
      const body = request.postDataJSON() as { snippet: { title: string }; status: { privacyStatus: string } };
      const id = `PL${world.playlists.length + 1}`;
      world.playlists.push({ id, title: body.snippet.title, privacy: body.status.privacyStatus, videoIds: [] });
      return json(route, { id });
    }

    if (resource === 'playlistItems' && request.method() === 'POST') {
      const body = request.postDataJSON() as {
        snippet: { playlistId: string; resourceId: { videoId: string } };
      };
      const playlist = world.playlists.find((item) => item.id === body.snippet.playlistId);
      if (!playlist) return youtubeFailure(route, 404, 'playlistNotFound');
      const { videoId } = body.snippet.resourceId;
      world.insertAttempts += 1;
      parallel += 1;
      world.maxParallelInserts = Math.max(world.maxParallelInserts, parallel);
      await new Promise((resolve) => setTimeout(resolve, world.insertDelayMs));
      parallel -= 1;
      const reply = world.onInsert(videoId, world.insertAttempts);
      if (typeof reply === 'object') return youtubeFailure(route, reply.status, reply.reason);
      playlist.videoIds.push(videoId);
      world.inserted.push(videoId);
      if (reply === 'hang') return;
      return json(route, { id: `item-${world.inserted.length}` });
    }

    if (resource === 'playlistItems' && request.method() === 'GET') {
      const playlist = world.playlists.find((item) => item.id === url.searchParams.get('playlistId'));
      if (!playlist) return youtubeFailure(route, 404, 'playlistNotFound');
      const start = Number(url.searchParams.get('pageToken') ?? 0);
      const page = playlist.videoIds.slice(start, start + 50);
      return json(route, {
        items: page.map((videoId) => ({ contentDetails: { videoId } })),
        ...(start + 50 < playlist.videoIds.length ? { nextPageToken: String(start + 50) } : {}),
      });
    }

    world.violations.push(`${request.method()} ${url.href}`);
    return route.abort();
  });
}

/** `world` é automático: todo teste roda isolado e falha se algo tentar sair para a rede. */
export const test = base.extend<{ world: World }>({
  world: [
    async ({ context, baseURL }, use) => {
      const world = newWorld();
      await mockWorld(context, world, new URL(baseURL ?? 'http://localhost:5174').origin);
      await use(world);
      expect(world.violations, 'requisições não simuladas').toEqual([]);
    },
    { auto: true },
  ],
});

/** Cola o link e espera a tela de revisão. */
export async function convert(page: Page): Promise<void> {
  await page.goto('/');
  await page.getByRole('textbox', { name: 'Link da playlist do Spotify' }).fill(LINK);
  await page.getByRole('button', { name: 'Converter', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Revise as faixas' })).toBeVisible();
}

export async function hasHorizontalScroll(page: Page): Promise<boolean> {
  return page.evaluate<boolean>('document.documentElement.scrollWidth > document.documentElement.clientWidth');
}
