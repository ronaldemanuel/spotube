import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { PlaylistJob } from '../../lib/job-types';
import { ResumeBanner } from './ResumeBanner';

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
    nextIndex: 2,
    skipped: [],
    ...overrides,
  };
}

describe('ResumeBanner', () => {
  it('mostra o título e o progresso salvo', () => {
    render(<ResumeBanner job={makeJob()} onResume={vi.fn()} onDiscard={vi.fn()} />);

    expect(screen.getByRole('complementary', { name: 'Criação não terminada' })).toBeInTheDocument();
    expect(
      screen.getByText('A playlist “Rock dos anos 80” ficou pela metade: 2 de 3 faixas.'),
    ).toBeInTheDocument();
  });

  it('chama onResume ao clicar em Retomar', async () => {
    const user = userEvent.setup();
    const onResume = vi.fn();
    const onDiscard = vi.fn();
    render(<ResumeBanner job={makeJob()} onResume={onResume} onDiscard={onDiscard} />);

    await user.click(screen.getByRole('button', { name: 'Retomar' }));

    expect(onResume).toHaveBeenCalledTimes(1);
    expect(onDiscard).not.toHaveBeenCalled();
  });

  it('descarta só depois de dois cliques', async () => {
    const user = userEvent.setup();
    const onDiscard = vi.fn();
    render(<ResumeBanner job={makeJob()} onResume={vi.fn()} onDiscard={onDiscard} />);

    await user.click(screen.getByRole('button', { name: 'Descartar' }));

    expect(onDiscard).not.toHaveBeenCalled();
    const confirm = screen.getByRole('button', { name: 'Confirmar descarte' });
    expect(confirm).toHaveFocus();

    await user.click(confirm);

    expect(onDiscard).toHaveBeenCalledTimes(1);
  });
});
