import { StrictMode } from 'react';
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { PlaylistResponse } from '../shared/api';
import type { MatchResult, Track } from '../shared/types';
import { App } from './App';
import type { ConversionDeps } from './hooks/useConversion';
import { ApiRequestError } from './lib/api';
import { createJob } from './lib/playlist-job';
import type { GoogleAuth, JobStorage, PlaylistJob, YouTubeClient } from './lib/job-types';

const LINK = 'https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M';

function makeTrack(n: number): Track {
  return { title: `Música ${n}`, artists: [`Artista ${n}`], durationMs: 180_000 };
}

function playlistOf(tracks: Track[], overrides: Partial<PlaylistResponse> = {}): PlaylistResponse {
  return { id: '37i9dQZF1DXcBWIGoYBM5M', name: 'Minha lista', tracks, possiblyTruncated: false, ...overrides };
}

/** Casamento confiante: a faixa n vira o vídeo `vid-n`. */
function matchedResult(track: Track, n: number): MatchResult {
  const best = {
    videoId: `vid-${n}`,
    title: track.title,
    artists: track.artists,
    kind: 'song' as const,
    score: 0.95,
  };
  return { track, best, confidence: 0.95, candidates: [best], resolvedBy: 'score' };
}

function failedResult(track: Track, message: string): MatchResult {
  return { track, confidence: 0, candidates: [], resolvedBy: 'score', error: message };
}

/** Memória que imita createJobStorage sem tocar no localStorage. */
function memoryStorage(initial: PlaylistJob | null = null) {
  let current = initial;
  const storage: JobStorage = {
    load: vi.fn(() => current),
    save: vi.fn((job: PlaylistJob) => {
      current = job;
    }),
    clear: vi.fn(() => {
      current = null;
    }),
  };
  return storage;
}

function makeDeps(overrides: Partial<ConversionDeps> = {}, storage = memoryStorage()) {
  const insertItem = vi.fn<(token: string, playlistId: string, videoId: string) => Promise<void>>(
    async () => undefined,
  );
  const youtube: YouTubeClient = {
    createPlaylist: vi.fn(async () => 'PL1'),
    insertItem,
    listVideoIds: vi.fn(async () => []),
  };
  const auth: GoogleAuth = {
    preload: vi.fn(async () => undefined),
    getToken: vi.fn(async () => 't'),
    invalidate: vi.fn(),
  };
  const deps: ConversionDeps = {
    fetchPlaylist: vi.fn(async () => playlistOf([makeTrack(1), makeTrack(2)])),
    matchTracks: vi.fn(async (tracks: Track[]) =>
      tracks.map((track) => matchedResult(track, Number(track.title.split(' ')[1]))),
    ),
    auth,
    youtube,
    storage,
    ...overrides,
  };
  return { deps, insertItem, youtube, storage };
}

function renderApp(deps: ConversionDeps, googleConfigured = true) {
  render(
    <StrictMode>
      <App deps={deps} googleConfigured={googleConfigured} />
    </StrictMode>,
  );
}

async function sendLink(user: ReturnType<typeof userEvent.setup>, url = LINK) {
  await user.type(screen.getByRole('textbox'), url);
  await user.click(screen.getByRole('button', { name: 'Converter' }));
}

describe('App', () => {
  it('mostra o título Spotube e o campo do link', () => {
    const { deps } = makeDeps();
    renderApp(deps);

    expect(screen.getByRole('heading', { name: 'Spotube' })).toBeInTheDocument();
    expect(screen.getByRole('textbox')).toBeInTheDocument();
  });

  it('mostra o aviso do Client ID só quando o Google não está configurado', () => {
    const first = makeDeps();
    const { unmount } = render(<App deps={first.deps} googleConfigured={false} />);
    expect(screen.getByText(/exige configurar o Client ID do Google/)).toBeInTheDocument();
    unmount();

    const second = makeDeps();
    renderApp(second.deps, true);
    expect(screen.queryByText(/exige configurar o Client ID do Google/)).not.toBeInTheDocument();
  });

  it('converte um link, revisa, cria a playlist e mostra o resultado com foco no título', async () => {
    const user = userEvent.setup();
    const { deps, insertItem, youtube } = makeDeps();
    renderApp(deps);

    await sendLink(user);
    await user.click(await screen.findByRole('button', { name: 'Criar playlist' }));

    const heading = await screen.findByRole('heading', { name: 'Playlist criada' });
    expect(screen.getByRole('link', { name: 'Abrir no YouTube' })).toHaveAttribute(
      'href',
      'https://www.youtube.com/playlist?list=PL1',
    );
    expect(heading).toHaveFocus();
    expect(youtube.createPlaylist).toHaveBeenCalledTimes(1);
    expect(insertItem.mock.calls.map((call) => call[2])).toEqual(['vid-1', 'vid-2']);
  });

  it('mostra o erro do link inválido em alerta e mantém o link no campo', async () => {
    const user = userEvent.setup();
    const { deps } = makeDeps({
      fetchPlaylist: vi.fn(async () => {
        throw new ApiRequestError('not_found', 'Não encontramos essa playlist.');
      }),
    });
    renderApp(deps);

    await sendLink(user);

    expect(await screen.findByRole('alert')).toHaveTextContent('Não encontramos essa playlist.');
    expect(screen.getByRole('textbox')).toHaveValue(LINK);
  });

  it('cancelar durante o casamento volta ao início com o link e ignora a resposta atrasada', async () => {
    const user = userEvent.setup();
    let resolveMatch: (results: MatchResult[]) => void = () => undefined;
    const pending = new Promise<MatchResult[]>((resolve) => {
      resolveMatch = resolve;
    });
    const { deps } = makeDeps({ matchTracks: vi.fn(() => pending) });
    renderApp(deps);

    await sendLink(user);
    await user.click(await screen.findByRole('button', { name: 'Cancelar' }));

    expect(await screen.findByRole('textbox')).toHaveValue(LINK);
    await act(async () => {
      resolveMatch([matchedResult(makeTrack(1), 1), matchedResult(makeTrack(2), 2)]);
    });
    expect(screen.queryByRole('heading', { name: 'Revise as faixas' })).not.toBeInTheDocument();
    expect(screen.getByRole('textbox')).toHaveValue(LINK);
  });

  it('mostra o banner de job salvo; Retomar termina a criação e Descartar pede confirmação', async () => {
    const user = userEvent.setup();
    const draft = { title: 'Rock antigo', description: '', privacy: 'private' as const };
    const saved = createJob(draft, [{ videoId: 'vid-1', label: 'Artista 1 – Música 1' }]);
    const storage = memoryStorage(saved);
    const { deps } = makeDeps({}, storage);
    renderApp(deps);

    const banner = await screen.findByRole('complementary', { name: 'Criação não terminada' });
    expect(banner).toHaveTextContent('“Rock antigo”');

    await user.click(within(banner).getByRole('button', { name: 'Retomar' }));
    expect(await screen.findByRole('heading', { name: 'Playlist criada' })).toBeInTheDocument();
    expect(deps.youtube.createPlaylist).toHaveBeenCalledTimes(1);
  });

  it('descartar o job salvo exige dois cliques e apaga o progresso', async () => {
    const user = userEvent.setup();
    const draft = { title: 'Rock antigo', description: '', privacy: 'private' as const };
    const storage = memoryStorage(createJob(draft, [{ videoId: 'vid-1', label: 'Artista 1 – Música 1' }]));
    const { deps } = makeDeps({}, storage);
    renderApp(deps);

    const banner = await screen.findByRole('complementary', { name: 'Criação não terminada' });
    await user.click(within(banner).getByRole('button', { name: 'Descartar' }));
    expect(storage.clear).not.toHaveBeenCalled();

    await user.click(within(banner).getByRole('button', { name: 'Confirmar descarte' }));
    expect(storage.clear).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('complementary', { name: 'Criação não terminada' })).not.toBeInTheDocument();
  });

  it('avisa que o Spotify mostra só as 100 primeiras faixas quando a lista pode estar cortada', async () => {
    const user = userEvent.setup();
    const { deps } = makeDeps({
      fetchPlaylist: vi.fn(async () => playlistOf([makeTrack(1), makeTrack(2)], { possiblyTruncated: true })),
    });
    renderApp(deps);

    await sendLink(user);

    expect(await screen.findByRole('heading', { name: 'Revise as faixas' })).toBeInTheDocument();
    expect(screen.getByText(/O Spotify só mostra as 100 primeiras faixas/)).toBeInTheDocument();
  });

  it('com todas as faixas em erro, mostra o alerta e repete a busca com sucesso', async () => {
    const user = userEvent.setup();
    const matchTracks = vi
      .fn<(tracks: Track[]) => Promise<MatchResult[]>>()
      .mockImplementationOnce(async (tracks) => tracks.map((track) => failedResult(track, 'Busca indisponível.')))
      .mockImplementation(async (tracks) => tracks.map((track) => matchedResult(track, Number(track.title.split(' ')[1]))));
    const { deps } = makeDeps({ matchTracks });
    renderApp(deps);

    await sendLink(user);

    expect(await screen.findByRole('alert')).toHaveTextContent('Busca indisponível.');
    await user.click(screen.getByRole('button', { name: 'Tentar todas de novo' }));

    expect(await screen.findByRole('button', { name: 'Criar playlist' })).toBeEnabled();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(matchTracks).toHaveBeenCalledTimes(2);
  });
});
