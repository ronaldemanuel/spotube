import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { MatchProgress } from './MatchProgress';

describe('MatchProgress', () => {
  it('expõe o progresso como progressbar acessível', () => {
    render(<MatchProgress playlistName="Minhas favoritas" completed={3} total={10} onCancel={vi.fn()} />);

    const barra = screen.getByRole('progressbar', { name: 'Faixas buscadas' });
    expect(barra).toHaveAttribute('aria-valuemin', '0');
    expect(barra).toHaveAttribute('aria-valuemax', '10');
    expect(barra).toHaveAttribute('aria-valuenow', '3');
    expect(barra).toHaveAttribute('aria-valuetext', '3 de 10 faixas');
  });

  it('mostra o título, o nome da playlist e a contagem', () => {
    render(<MatchProgress playlistName="Minhas favoritas" completed={3} total={10} onCancel={vi.fn()} />);

    expect(screen.getByRole('heading', { name: 'Procurando no YouTube' })).toBeInTheDocument();
    expect(screen.getByText('Minhas favoritas')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('3 de 10 faixas');
  });

  it('chama onCancel ao clicar em Cancelar', async () => {
    const user = userEvent.setup();
    const onCancel = vi.fn();
    render(<MatchProgress playlistName="Minhas favoritas" completed={0} total={5} onCancel={onCancel} />);

    await user.click(screen.getByRole('button', { name: 'Cancelar' }));

    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it('não quebra quando o total é 0', () => {
    render(<MatchProgress playlistName="Vazia" completed={0} total={0} onCancel={vi.fn()} />);

    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuemax', '0');
    expect(screen.getByRole('status')).toHaveTextContent('0 de 0 faixas');
  });
});
