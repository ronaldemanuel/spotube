import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { UrlForm } from './UrlForm';

vi.mock('../../shared/spotify-url', () => ({
  parseSpotifyPlaylistId: (input: string) =>
    input.startsWith('https://open.spotify.com/playlist/') ? 'abc123' : null,
}));

const LINK_VALIDO = 'https://open.spotify.com/playlist/0123456789abcdefghijkl';

describe('UrlForm', () => {
  it('envia um link válido sem espaços nas pontas', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    render(<UrlForm onSubmit={onSubmit} />);

    await user.type(screen.getByLabelText('Link da playlist do Spotify'), `  ${LINK_VALIDO}  `);
    await user.click(screen.getByRole('button', { name: 'Converter' }));

    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSubmit).toHaveBeenCalledWith(LINK_VALIDO);
  });

  it('mostra erro ligado ao campo quando está vazio e não envia', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    render(<UrlForm onSubmit={onSubmit} />);

    const campo = screen.getByLabelText('Link da playlist do Spotify');
    await user.type(campo, '   ');
    await user.click(screen.getByRole('button', { name: 'Converter' }));

    expect(campo).toHaveAccessibleDescription('Cole o link de uma playlist do Spotify.');
    expect(campo).toHaveAttribute('aria-invalid', 'true');
    expect(campo).toHaveFocus();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('mostra erro ligado ao campo quando o link não é de playlist e não envia', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    render(<UrlForm onSubmit={onSubmit} />);

    const campo = screen.getByLabelText('Link da playlist do Spotify');
    await user.type(campo, 'https://exemplo.com/outra-coisa');
    await user.click(screen.getByRole('button', { name: 'Converter' }));

    expect(campo).toHaveAccessibleDescription(
      'Esse link não é de uma playlist do Spotify. Copie o link em Compartilhar → Copiar link da playlist.',
    );
    expect(campo).toHaveAttribute('aria-invalid', 'true');
    expect(campo).toHaveFocus();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('esconde o erro assim que a pessoa volta a digitar', async () => {
    const user = userEvent.setup();
    render(<UrlForm onSubmit={vi.fn()} />);

    const campo = screen.getByLabelText('Link da playlist do Spotify');
    await user.click(screen.getByRole('button', { name: 'Converter' }));
    expect(screen.getByText('Cole o link de uma playlist do Spotify.')).toBeInTheDocument();

    await user.type(campo, 'h');

    expect(screen.queryByText('Cole o link de uma playlist do Spotify.')).not.toBeInTheDocument();
    expect(campo).not.toHaveAttribute('aria-invalid');
    expect(campo).not.toHaveAccessibleDescription();
  });

  it('desabilita o botão e não envia quando está ocupado', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    render(<UrlForm onSubmit={onSubmit} busy initialValue={LINK_VALIDO} />);

    const botao = screen.getByRole('button', { name: 'Lendo…' });
    expect(botao).toBeDisabled();

    await user.click(botao);
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('preenche o campo com o valor inicial', () => {
    render(<UrlForm onSubmit={vi.fn()} initialValue={LINK_VALIDO} />);

    expect(screen.getByLabelText('Link da playlist do Spotify')).toHaveValue(LINK_VALIDO);
  });
});
