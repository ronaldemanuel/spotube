import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { Notice } from './Notice';

describe('Notice', () => {
  it('usa role alert para o tom de erro', () => {
    render(
      <Notice tone="error">
        Algo deu errado.
      </Notice>,
    );

    expect(screen.getByRole('alert')).toHaveTextContent('Algo deu errado.');
  });

  it('usa role status para os tons info e warning', () => {
    const { rerender } = render(<Notice tone="info">Informação.</Notice>);
    expect(screen.getByRole('status')).toHaveTextContent('Informação.');

    rerender(<Notice tone="warning">Atenção.</Notice>);
    expect(screen.getByRole('status')).toHaveTextContent('Atenção.');
  });

  it('aplica a classe do tom', () => {
    const { container } = render(<Notice tone="warning">Atenção.</Notice>);

    expect(container.firstElementChild).toHaveClass('notice', 'notice-warning');
  });

  it('mostra o título quando informado', () => {
    render(
      <Notice tone="info" title="Quase lá">
        Falta pouco.
      </Notice>,
    );

    expect(screen.getByText('Quase lá')).toHaveClass('notice-title');
    expect(screen.getByRole('status')).toHaveTextContent('Falta pouco.');
  });

  it('chama a ação ao clicar no botão', async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    render(
      <Notice tone="info" action={{ label: 'Tentar de novo', onClick }}>
        Não deu certo.
      </Notice>,
    );

    await user.click(screen.getByRole('button', { name: 'Tentar de novo' }));

    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('não mostra botão quando não há ação', () => {
    render(<Notice tone="info">Só texto.</Notice>);

    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });
});
