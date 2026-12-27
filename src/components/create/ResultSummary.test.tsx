import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { JobOutcome, PlaylistJob } from '../../lib/job-types';
import { ResultSummary, type ResultSummaryProps } from './ResultSummary';

type Outcome = ResultSummaryProps['outcome'];

function makeJob(overrides: Partial<PlaylistJob> = {}): PlaylistJob {
  return {
    version: 1,
    createdAt: '2026-01-01T00:00:00.000Z',
    draft: { title: 'Rock dos anos 80', description: '', privacy: 'private' },
    items: [
      { videoId: 'v1', label: 'Artista A – Faixa 1' },
      { videoId: 'v2', label: 'Artista B – Faixa 2' },
      { videoId: 'v3', label: 'Artista C – Faixa 3' },
    ],
    playlistId: 'PL123',
    nextIndex: 3,
    skipped: [],
    ...overrides,
  };
}

function doneOutcome(job: PlaylistJob): Outcome {
  return { status: 'done', job } satisfies JobOutcome;
}

describe('ResultSummary', () => {
  it('mostra o título, o link para a playlist e a contagem', () => {
    render(<ResultSummary outcome={doneOutcome(makeJob())} onRestart={vi.fn()} />);

    expect(screen.getByRole('heading', { name: 'Playlist criada' })).toHaveFocus();
    const link = screen.getByRole('link', { name: 'Abrir no YouTube' });
    expect(link).toHaveAttribute('href', 'https://www.youtube.com/playlist?list=PL123');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    expect(screen.getByText('3 de 3 faixas entraram em “Rock dos anos 80”.')).toBeInTheDocument();
  });

  it('codifica o id da playlist no link', () => {
    render(
      <ResultSummary outcome={doneOutcome(makeJob({ playlistId: 'PL/x y' }))} onRestart={vi.fn()} />,
    );

    expect(screen.getByRole('link', { name: 'Abrir no YouTube' })).toHaveAttribute(
      'href',
      'https://www.youtube.com/playlist?list=PL%2Fx%20y',
    );
  });

  it('desconta as puladas da contagem e lista cada uma com o motivo', () => {
    render(
      <ResultSummary
        outcome={doneOutcome(
          makeJob({
            nextIndex: 3,
            skipped: [{ index: 1, label: 'Artista B – Faixa 2', reason: 'vídeo removido' }],
          }),
        )}
        onRestart={vi.fn()}
      />,
    );

    expect(screen.getByText('2 de 3 faixas entraram em “Rock dos anos 80”.')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Puladas' })).toBeInTheDocument();
    expect(screen.getByRole('list')).toHaveTextContent('Artista B – Faixa 2: vídeo removido');
  });

  it('mostra a mensagem de falha e o botão Tentar de novo', async () => {
    const user = userEvent.setup();
    const onRetry = vi.fn();
    const outcome: Outcome = {
      status: 'failed',
      job: makeJob({ nextIndex: 1 }),
      message: 'Algo deu errado ao inserir a faixa.',
    };
    render(<ResultSummary outcome={outcome} onRestart={vi.fn()} onRetry={onRetry} />);

    expect(screen.getByRole('heading', { name: 'Não deu para terminar' })).toHaveFocus();
    expect(screen.getByRole('alert')).toHaveTextContent('Algo deu errado ao inserir a faixa.');
    await user.click(screen.getByRole('button', { name: 'Tentar de novo' }));

    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('não mostra Tentar de novo sem onRetry', () => {
    const outcome: Outcome = { status: 'failed', job: makeJob(), message: 'Falhou.' };
    render(<ResultSummary outcome={outcome} onRestart={vi.fn()} />);

    expect(screen.queryByRole('button', { name: 'Tentar de novo' })).not.toBeInTheDocument();
  });

  it('chama onRestart ao clicar em Converter outra playlist', async () => {
    const user = userEvent.setup();
    const onRestart = vi.fn();
    render(<ResultSummary outcome={doneOutcome(makeJob())} onRestart={onRestart} />);

    await user.click(screen.getByRole('button', { name: 'Converter outra playlist' }));

    expect(onRestart).toHaveBeenCalledTimes(1);
  });

  it('não mostra link quando a playlist ainda não existe no YouTube', () => {
    const job = makeJob({ playlistId: undefined, nextIndex: 0 });
    const outcome: Outcome = { status: 'failed', job, message: 'Falhou.' };
    render(<ResultSummary outcome={outcome} onRestart={vi.fn()} />);

    expect(screen.queryByRole('link')).not.toBeInTheDocument();
    expect(screen.getByText('0 de 3 faixas entraram em “Rock dos anos 80”.')).toBeInTheDocument();
  });
});
