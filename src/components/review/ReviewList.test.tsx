import { useState } from 'react';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { Candidate, MatchResult, Track } from '../../../shared/types';
import { ReviewList, type ReviewListProps } from './ReviewList';

function track(title: string): Track {
  return { title, artists: ['Artista'], durationMs: 200_000 };
}

function video(videoId: string, title: string, durationMs = 201_000): Candidate {
  return { videoId, title, artists: ['Canal'], durationMs, kind: 'song', score: 0.9 };
}

/** Resultado com confiança alta por padrão. */
function result(title: string, patch: Partial<MatchResult> = {}): MatchResult {
  const best = video(`${title}-best`, `Video de ${title}`);
  return {
    track: track(title),
    best,
    confidence: 0.9,
    candidates: [best],
    resolvedBy: 'score',
    ...patch,
  };
}

function setup(results: MatchResult[], options: { removed?: number[]; retrying?: boolean } = {}) {
  const handlers = {
    onSelectCandidate: vi.fn<ReviewListProps['onSelectCandidate']>(),
    onToggleRemoved: vi.fn<ReviewListProps['onToggleRemoved']>(),
    onRetryErrors: vi.fn<ReviewListProps['onRetryErrors']>(),
  };
  const view = render(
    <ReviewList
      results={results}
      removed={new Set(options.removed ?? [])}
      retrying={options.retrying ?? false}
      {...handlers}
    />,
  );
  return { ...view, ...handlers, user: userEvent.setup() };
}

/** Anda com Tab até o elemento ficar focado. */
async function tabUntil(user: ReturnType<typeof userEvent.setup>, element: HTMLElement) {
  for (let i = 0; i < 30 && document.activeElement !== element; i += 1) {
    await user.tab();
  }
  expect(element).toHaveFocus();
}

describe('ReviewList', () => {
  it('mostra a faixa original e o vídeo, com as durações e o link', () => {
    setup([result('Faixa A', { best: video('vid1', 'Video A', 201_000), candidates: [] })]);

    expect(screen.getByText('Faixa A')).toBeInTheDocument();
    expect(screen.getByText('3:20')).toBeInTheDocument();
    expect(screen.getByText('3:21')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Video A' })).toHaveAttribute(
      'href',
      'https://www.youtube.com/watch?v=vid1',
    );
  });

  it('mostra o rótulo de confiança em texto, com a porcentagem quando há', () => {
    setup([
      result('Faixa U', { confidence: 0.3, resolvedBy: 'user' }),
      result('Faixa H', { confidence: 0.9 }),
      result('Faixa M', { confidence: 0.7 }),
      result('Faixa L', { confidence: 0.4, best: video('vid-l', 'Video L'), candidates: [] }),
    ]);

    const rows = screen.getAllByRole('listitem');
    expect(rows[0]).toHaveTextContent('Escolhido por você');
    expect(rows[0]).not.toHaveTextContent('%');
    expect(rows[1]).toHaveTextContent('Alta');
    expect(rows[1]).toHaveTextContent('90%');
    expect(rows[2]).toHaveTextContent('Conferir');
    expect(rows[2]).toHaveTextContent('70%');
    expect(rows[3]).toHaveTextContent('Baixa');
    expect(rows[3]).toHaveTextContent('40%');
  });

  it('na baixa confiança, confirmar chama com o videoId do melhor vídeo', async () => {
    const { user, onSelectCandidate } = setup([
      result('Faixa A', { confidence: 0.4, best: video('vid9', 'Video Nove'), candidates: [] }),
    ]);

    await user.click(screen.getByRole('button', { name: 'Confirmar este vídeo para Faixa A' }));

    expect(onSelectCandidate).toHaveBeenCalledWith(0, 'vid9');
  });

  it('trocar o vídeo chama com o índice original e o videoId, e devolve o foco', async () => {
    const { user, onSelectCandidate } = setup([
      result('Faixa A', {
        confidence: 0.7,
        best: video('vid1', 'Video A'),
        candidates: [video('vid1', 'Video A'), video('vid2', 'Video B')],
      }),
      result('Faixa B', {
        confidence: 0.7,
        best: video('vid3', 'Video C'),
        candidates: [video('vid3', 'Video C'), video('vid4', 'Video D')],
      }),
    ]);

    const trocar = screen.getByRole('button', { name: 'Trocar vídeo de Faixa B' });
    await user.click(trocar);
    expect(trocar).toHaveAttribute('aria-expanded', 'true');

    const picker = screen.getByRole('list', { name: 'Outros vídeos' });
    await user.click(within(picker).getByRole('button', { name: /Video D/ }));

    expect(onSelectCandidate).toHaveBeenCalledWith(1, 'vid4');
    expect(onSelectCandidate).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('list', { name: 'Outros vídeos' })).not.toBeInTheDocument();
    expect(trocar).toHaveAttribute('aria-expanded', 'false');
    expect(trocar).toHaveFocus();
  });

  it('Escape fecha o seletor de vídeos e devolve o foco ao botão Trocar vídeo', async () => {
    const { user, onSelectCandidate } = setup([
      result('Faixa A', {
        confidence: 0.7,
        best: video('vid1', 'Video A'),
        candidates: [video('vid1', 'Video A'), video('vid2', 'Video B')],
      }),
    ]);

    const trocar = screen.getByRole('button', { name: 'Trocar vídeo de Faixa A' });
    await user.click(trocar);
    screen.getByRole('button', { name: /Video B/ }).focus();

    await user.keyboard('{Escape}');

    expect(screen.queryByRole('list', { name: 'Outros vídeos' })).not.toBeInTheDocument();
    expect(trocar).toHaveFocus();
    expect(onSelectCandidate).not.toHaveBeenCalled();
  });

  it('remove e restaura uma faixa pelo índice', async () => {
    const { user, onToggleRemoved, unmount } = setup([result('Faixa A')]);

    await user.click(screen.getByRole('button', { name: 'Remover Faixa A' }));
    expect(onToggleRemoved).toHaveBeenCalledWith(0);
    unmount();

    setup([result('Faixa A')], { removed: [0] });
    const row = screen.getByRole('listitem');
    expect(row).toHaveClass('is-removed');
    expect(screen.getByText('Removida')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Restaurar Faixa A' })).toBeInTheDocument();
  });

  it('o filtro "Só duvidosas" mostra só as que precisam de atenção, sem mudar os índices', async () => {
    const { user, onSelectCandidate } = setup([
      result('Faixa Alta', { confidence: 0.9 }),
      result('Faixa Baixa', { confidence: 0.4, best: video('vid5', 'Video Cinco'), candidates: [] }),
      result('Faixa Alta 2', { confidence: 0.95 }),
    ]);

    expect(screen.getByRole('status')).toHaveTextContent('2 de 3 faixas entram na playlist');
    const filter = screen.getByRole('checkbox', { name: /Só duvidosas/ });
    expect(filter).toHaveAccessibleName('Só duvidosas (1)');
    expect(screen.getAllByRole('listitem')).toHaveLength(3);

    await user.click(filter);

    expect(screen.getAllByRole('listitem')).toHaveLength(1);
    await user.click(screen.getByRole('button', { name: 'Confirmar este vídeo para Faixa Baixa' }));
    expect(onSelectCandidate).toHaveBeenCalledWith(1, 'vid5');
  });

  it('com o filtro ligado e nada duvidoso, mostra a mensagem de playlist pronta', async () => {
    const { user } = setup([result('Faixa A'), result('Faixa B')]);

    await user.click(screen.getByRole('checkbox', { name: /Só duvidosas/ }));

    expect(screen.getByText('Nenhuma faixa duvidosa. Pode criar a playlist.')).toBeInTheDocument();
    expect(screen.queryByRole('list')).not.toBeInTheDocument();
  });

  it('faixas removidas não aparecem no filtro nem entram na contagem', async () => {
    const { user } = setup(
      [
        result('Faixa Baixa 1', { confidence: 0.4, best: video('vid1', 'Video Um'), candidates: [] }),
        result('Faixa Baixa 2', { confidence: 0.4, best: video('vid2', 'Video Dois'), candidates: [] }),
      ],
      { removed: [0] },
    );

    expect(screen.getByRole('checkbox', { name: /Só duvidosas/ })).toHaveAccessibleName(
      'Só duvidosas (1)',
    );
    await user.click(screen.getByRole('checkbox', { name: /Só duvidosas/ }));

    const rows = screen.getAllByRole('listitem');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toHaveTextContent('Faixa Baixa 2');
  });

  it('conta só as faixas não removidas que entram na playlist', () => {
    setup([result('Faixa A'), result('Faixa B')], { removed: [1] });

    expect(screen.getByRole('status')).toHaveTextContent('1 de 2 faixas entram na playlist');
  });

  it('sem candidatos não mostra o botão Trocar vídeo; sem vídeo mostra a mensagem', () => {
    setup([
      result('Faixa A', { confidence: 0.7, candidates: [] }),
      result('Faixa B', { best: undefined, confidence: 0, candidates: [] }),
    ]);

    expect(screen.queryByRole('button', { name: /Trocar vídeo/ })).not.toBeInTheDocument();
    expect(screen.getByText('Nenhum vídeo encontrado para esta faixa.')).toBeInTheDocument();
    expect(screen.getByText('Sem vídeo')).toBeInTheDocument();
  });

  it('erro mostra a mensagem e permite tentar de novo, pela barra e pela linha', async () => {
    const { user, onRetryErrors } = setup([
      result('Faixa A', { error: 'Limite de buscas atingido', best: undefined, candidates: [] }),
    ]);

    expect(screen.getByText('Limite de buscas atingido')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Tentar de novo (1)' }));
    await user.click(screen.getByRole('button', { name: 'Tentar de novo Faixa A' }));

    expect(onRetryErrors).toHaveBeenCalledTimes(2);
  });

  it('enquanto busca de novo, os botões de tentar mostram Buscando e ficam desabilitados', () => {
    setup([result('Faixa A', { error: 'Falhou', best: undefined, candidates: [] })], {
      retrying: true,
    });

    expect(screen.getByRole('button', { name: 'Buscando…' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Tentar de novo Faixa A' })).toBeDisabled();
  });

  it('dá para remover uma faixa só pelo teclado', async () => {
    const { user, onToggleRemoved } = setup([result('Faixa A')]);

    await tabUntil(user, screen.getByRole('button', { name: 'Remover Faixa A' }));
    await user.keyboard('{Enter}');

    expect(onToggleRemoved).toHaveBeenCalledWith(0);
  });

  it('dá para trocar o vídeo só pelo teclado', async () => {
    const { user, onSelectCandidate } = setup([
      result('Faixa A', {
        confidence: 0.7,
        best: video('vid1', 'Video A'),
        candidates: [video('vid1', 'Video A'), video('vid2', 'Video B')],
      }),
    ]);

    await tabUntil(user, screen.getByRole('button', { name: 'Trocar vídeo de Faixa A' }));
    await user.keyboard('{Enter}');
    const option = screen.getByRole('button', { name: /Video B/ });
    await tabUntil(user, option);
    await user.keyboard('{Enter}');

    expect(onSelectCandidate).toHaveBeenCalledWith(0, 'vid2');
  });

  it('sem faixas mostra a mensagem de que não há o que revisar', () => {
    setup([]);

    expect(screen.getByText('Nenhuma faixa para revisar.')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('0 de 0 faixas entram na playlist');
  });
});

/** Resultado em baixa confiança: precisa de atenção e mostra "Confirmar este vídeo". */
function doubtful(title: string): MatchResult {
  return result(title, { confidence: 0.4 });
}

/** Mantém results e removed em estado real, como a tela de verdade. */
function Harness({ initial }: { initial: MatchResult[] }) {
  const [results, setResults] = useState(initial);
  const [removed, setRemoved] = useState<ReadonlySet<number>>(new Set());
  return (
    <ReviewList
      results={results}
      removed={removed}
      retrying={false}
      onSelectCandidate={(index) =>
        setResults((prev) => prev.map((item, i) => (i === index ? { ...item, resolvedBy: 'user' } : item)))
      }
      onToggleRemoved={(index) =>
        setRemoved((prev) => {
          const next = new Set(prev);
          if (next.has(index)) next.delete(index);
          else next.add(index);
          return next;
        })
      }
      onRetryErrors={() => undefined}
    />
  );
}

describe('foco ao sumir a linha com o filtro "Só duvidosas"', () => {
  it('ao remover, o foco vai para o primeiro botão da próxima linha visível', async () => {
    const user = userEvent.setup();
    render(<Harness initial={[doubtful('Faixa A'), doubtful('Faixa B'), doubtful('Faixa C')]} />);
    await user.click(screen.getByRole('checkbox', { name: /Só duvidosas/ }));

    await user.click(screen.getByRole('button', { name: 'Remover Faixa B' }));

    expect(screen.getByRole('button', { name: 'Confirmar este vídeo para Faixa C' })).toHaveFocus();
  });

  it('ao remover a última, o foco vai para a linha anterior', async () => {
    const user = userEvent.setup();
    render(<Harness initial={[doubtful('Faixa A'), doubtful('Faixa B'), doubtful('Faixa C')]} />);
    await user.click(screen.getByRole('checkbox', { name: /Só duvidosas/ }));

    await user.click(screen.getByRole('button', { name: 'Remover Faixa C' }));

    expect(screen.getByRole('button', { name: 'Confirmar este vídeo para Faixa B' })).toHaveFocus();
  });

  it('ao esvaziar a lista, o foco vai para o checkbox do filtro', async () => {
    const user = userEvent.setup();
    render(<Harness initial={[doubtful('Faixa A')]} />);
    await user.click(screen.getByRole('checkbox', { name: /Só duvidosas/ }));

    await user.click(screen.getByRole('button', { name: 'Remover Faixa A' }));

    expect(screen.getByRole('checkbox', { name: /Só duvidosas/ })).toHaveFocus();
  });

  it('ao confirmar um vídeo que some do filtro, o foco vai para a próxima linha', async () => {
    const user = userEvent.setup();
    render(<Harness initial={[doubtful('Faixa A'), doubtful('Faixa B')]} />);
    await user.click(screen.getByRole('checkbox', { name: /Só duvidosas/ }));

    await user.click(screen.getByRole('button', { name: 'Confirmar este vídeo para Faixa A' }));

    expect(screen.getByRole('button', { name: 'Confirmar este vídeo para Faixa B' })).toHaveFocus();
  });

  it('sem o filtro, remover mantém o foco no próprio botão (não rouba foco)', async () => {
    const user = userEvent.setup();
    render(<Harness initial={[doubtful('Faixa A'), doubtful('Faixa B')]} />);

    await user.click(screen.getByRole('button', { name: 'Remover Faixa A' }));

    expect(screen.getByRole('button', { name: 'Restaurar Faixa A' })).toHaveFocus();
  });
});
