import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { PauseReason, PlaylistJob } from '../../lib/job-types';
import { CreateProgress } from './CreateProgress';

function makeJob(overrides: Partial<PlaylistJob> = {}): PlaylistJob {
  return {
    version: 1,
    createdAt: '2026-01-01T00:00:00.000Z',
    draft: { title: 'Rock dos anos 80', description: '', privacy: 'private' },
    items: [
      { videoId: 'v1', label: 'Artista A – Faixa 1' },
      { videoId: 'v2', label: 'Artista B – Faixa 2' },
      { videoId: 'v3', label: 'Artista C – Faixa 3' },
      { videoId: 'v4', label: 'Artista D – Faixa 4' },
    ],
    nextIndex: 1,
    skipped: [],
    ...overrides,
  };
}

function renderProgress(
  overrides: { job?: PlaylistJob; pauseReason?: PauseReason } = {},
) {
  const handlers = {
    onPause: vi.fn(),
    onResume: vi.fn(),
    onRestart: vi.fn(),
  };
  render(
    <CreateProgress
      job={overrides.job ?? makeJob()}
      pauseReason={overrides.pauseReason}
      {...handlers}
    />,
  );
  return handlers;
}

describe('CreateProgress', () => {
  it('mostra o título, o progresso e a faixa atual', () => {
    renderProgress();

    expect(screen.getByRole('heading', { name: 'Criando a playlist' })).toBeInTheDocument();
    expect(screen.getByText('Rock dos anos 80')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('1 de 4 faixas');
    expect(screen.getByRole('progressbar', { name: 'Faixas inseridas' })).toHaveAttribute('aria-valuenow', '1');
    expect(screen.getByRole('progressbar', { name: 'Faixas inseridas' })).toHaveAttribute('aria-valuemax', '4');
    expect(screen.getByText('Agora: Artista B – Faixa 2')).toBeInTheDocument();
  });

  it('desenha a barra com a fração concluída', () => {
    renderProgress({ job: makeJob({ nextIndex: 2 }) });

    const bar = screen.getByRole('progressbar', { name: 'Faixas inseridas' });
    expect(bar.firstElementChild).toHaveAttribute('style', expect.stringContaining('scaleX(0.5)'));
  });

  it('mostra as faixas puladas no singular e no plural', () => {
    const { unmount } = render(
      <CreateProgress
        job={makeJob({ skipped: [{ index: 0, label: 'X', reason: 'privado' }] })}
        onPause={vi.fn()}
        onResume={vi.fn()}
        onRestart={vi.fn()}
      />,
    );
    expect(screen.getByText('1 pulada até agora')).toBeInTheDocument();
    unmount();

    renderProgress({
      job: makeJob({
        skipped: [
          { index: 0, label: 'X', reason: 'privado' },
          { index: 2, label: 'Y', reason: 'removido' },
        ],
      }),
    });
    expect(screen.getByText('2 puladas até agora')).toBeInTheDocument();
  });

  it('não mostra a faixa atual quando já terminou os itens', () => {
    renderProgress({ job: makeJob({ nextIndex: 4 }) });

    expect(screen.queryByText(/Agora:/)).not.toBeInTheDocument();
  });

  it('chama onPause ao clicar em Pausar', async () => {
    const user = userEvent.setup();
    const handlers = renderProgress();

    await user.click(screen.getByRole('button', { name: 'Pausar' }));

    expect(handlers.onPause).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('mostra o motivo de auth com o botão Reconectar', async () => {
    const user = userEvent.setup();
    const handlers = renderProgress({ pauseReason: 'auth' });

    expect(screen.getByRole('heading', { name: 'Criação pausada' })).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('Você precisa reconectar sua conta Google.');
    await user.click(screen.getByRole('button', { name: 'Reconectar' }));

    expect(handlers.onResume).toHaveBeenCalledTimes(1);
  });

  it('mostra o motivo de quota com o botão Continuar', async () => {
    const user = userEvent.setup();
    const handlers = renderProgress({ pauseReason: 'quota' });

    expect(screen.getByRole('alert')).toHaveTextContent('A cota diária do YouTube acabou.');
    await user.click(screen.getByRole('button', { name: 'Continuar' }));

    expect(handlers.onResume).toHaveBeenCalledTimes(1);
  });

  it('mostra o motivo de rede com o botão Tentar de novo', async () => {
    const user = userEvent.setup();
    const handlers = renderProgress({ pauseReason: 'network' });

    expect(screen.getByRole('alert')).toHaveTextContent('O YouTube não respondeu depois de várias tentativas.');
    await user.click(screen.getByRole('button', { name: 'Tentar de novo' }));

    expect(handlers.onResume).toHaveBeenCalledTimes(1);
  });

  it('mostra o motivo de cancelamento com o botão Continuar', async () => {
    const user = userEvent.setup();
    const handlers = renderProgress({ pauseReason: 'cancelled' });

    expect(screen.getByRole('alert')).toHaveTextContent('Você pausou a criação.');
    await user.click(screen.getByRole('button', { name: 'Continuar' }));

    expect(handlers.onResume).toHaveBeenCalledTimes(1);
  });

  it('chama onRestart ao clicar em Começar de novo quando pausado', async () => {
    const user = userEvent.setup();
    const handlers = renderProgress({ pauseReason: 'network' });

    await user.click(screen.getByRole('button', { name: 'Começar de novo' }));

    expect(handlers.onRestart).toHaveBeenCalledTimes(1);
    expect(handlers.onResume).not.toHaveBeenCalled();
  });
});
