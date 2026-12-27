import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { PlaylistForm, type PlaylistFormProps } from './PlaylistForm';

function renderForm(overrides: Partial<PlaylistFormProps> = {}) {
  const props: PlaylistFormProps = {
    defaultTitle: 'Minha lista',
    trackCount: 3,
    estimatedUnits: 300,
    dailyLimit: 10000,
    onSubmit: vi.fn(),
    ...overrides,
  };
  render(<PlaylistForm {...props} />);
  return props;
}

describe('PlaylistForm', () => {
  it('envia com a privacidade padrão privada', async () => {
    const user = userEvent.setup();
    const props = renderForm();

    expect(screen.getByRole('radio', { name: 'Privada' })).toBeChecked();
    await user.click(screen.getByRole('button', { name: 'Criar playlist' }));

    expect(props.onSubmit).toHaveBeenCalledWith({ title: 'Minha lista', description: '', privacy: 'private' });
  });

  it('troca a privacidade antes de enviar', async () => {
    const user = userEvent.setup();
    const props = renderForm();

    await user.click(screen.getByRole('radio', { name: 'Pública' }));
    await user.click(screen.getByRole('button', { name: 'Criar playlist' }));

    expect(props.onSubmit).toHaveBeenCalledWith(expect.objectContaining({ privacy: 'public' }));
  });

  it('envia nome e descrição sem espaços nas pontas', async () => {
    const user = userEvent.setup();
    const props = renderForm();

    await user.clear(screen.getByLabelText('Nome'));
    await user.type(screen.getByLabelText('Nome'), '  Rock  ');
    await user.type(screen.getByLabelText('Descrição'), ' ótimas faixas ');
    await user.click(screen.getByRole('button', { name: 'Criar playlist' }));

    expect(props.onSubmit).toHaveBeenCalledWith({ title: 'Rock', description: 'ótimas faixas', privacy: 'private' });
  });

  it('exige um nome e foca o campo', async () => {
    const user = userEvent.setup();
    const props = renderForm();
    const title = screen.getByLabelText('Nome');

    await user.clear(title);
    await user.type(title, '   ');
    await user.click(screen.getByRole('button', { name: 'Criar playlist' }));

    expect(props.onSubmit).not.toHaveBeenCalled();
    expect(title).toHaveAccessibleDescription('Dê um nome à playlist.');
    expect(title).toHaveAttribute('aria-invalid', 'true');
    expect(title).toHaveFocus();
  });

  it('recusa nome com mais de 150 caracteres', async () => {
    const user = userEvent.setup();
    const props = renderForm();
    const title = screen.getByLabelText('Nome');

    fireEvent.change(title, { target: { value: 'a'.repeat(151) } });
    await user.click(screen.getByRole('button', { name: 'Criar playlist' }));

    expect(props.onSubmit).not.toHaveBeenCalled();
    expect(title).toHaveAccessibleDescription('O nome pode ter no máximo 150 caracteres.');
  });

  it('aceita nome com exatamente 150 caracteres', async () => {
    const user = userEvent.setup();
    const props = renderForm();

    fireEvent.change(screen.getByLabelText('Nome'), { target: { value: 'a'.repeat(150) } });
    await user.click(screen.getByRole('button', { name: 'Criar playlist' }));

    expect(props.onSubmit).toHaveBeenCalledWith(expect.objectContaining({ title: 'a'.repeat(150) }));
  });

  it('recusa os caracteres < e > no nome', async () => {
    const user = userEvent.setup();
    const props = renderForm();
    const title = screen.getByLabelText('Nome');

    fireEvent.change(title, { target: { value: 'Rock <3' } });
    await user.click(screen.getByRole('button', { name: 'Criar playlist' }));

    expect(props.onSubmit).not.toHaveBeenCalled();
    expect(title).toHaveAccessibleDescription('O YouTube não aceita os caracteres < e >.');
  });

  it('recusa descrição com mais de 5000 caracteres e foca o campo', async () => {
    const user = userEvent.setup();
    const props = renderForm();
    const description = screen.getByLabelText('Descrição');

    fireEvent.change(description, { target: { value: 'a'.repeat(5001) } });
    await user.click(screen.getByRole('button', { name: 'Criar playlist' }));

    expect(props.onSubmit).not.toHaveBeenCalled();
    expect(description).toHaveAccessibleDescription('A descrição pode ter no máximo 5.000 caracteres.');
    expect(description).toHaveFocus();
  });

  it('recusa os caracteres < e > na descrição', async () => {
    const user = userEvent.setup();
    const props = renderForm();
    const description = screen.getByLabelText('Descrição');

    fireEvent.change(description, { target: { value: 'veja <aqui>' } });
    await user.click(screen.getByRole('button', { name: 'Criar playlist' }));

    expect(props.onSubmit).not.toHaveBeenCalled();
    expect(description).toHaveAccessibleDescription('O YouTube não aceita os caracteres < e >.');
  });

  it('pré-preenche um nome inválido sem enviar sozinho', async () => {
    const user = userEvent.setup();
    const props = renderForm({ defaultTitle: 'Lista <antiga>' });

    expect(screen.getByLabelText('Nome')).toHaveValue('Lista <antiga>');
    await user.click(screen.getByRole('button', { name: 'Criar playlist' }));

    expect(props.onSubmit).not.toHaveBeenCalled();
  });

  it('mostra o aviso de limite só quando a estimativa passa do limite', () => {
    const { unmount } = render(
      <PlaylistForm
        defaultTitle="Lista"
        trackCount={3}
        estimatedUnits={10000}
        dailyLimit={10000}
        onSubmit={vi.fn()}
      />,
    );
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    unmount();

    render(
      <PlaylistForm
        defaultTitle="Lista"
        trackCount={3}
        estimatedUnits={10001}
        dailyLimit={10000}
        onSubmit={vi.fn()}
      />,
    );
    expect(screen.getByRole('status')).toHaveTextContent('Passa do limite diário.');
  });

  it('mostra a estimativa formatada e no singular para uma faixa', () => {
    renderForm({ trackCount: 1, estimatedUnits: 1500, dailyLimit: 10000 });

    expect(
      screen.getByText('1 faixa. Custo estimado: 1.500 de 10.000 unidades diárias do YouTube.'),
    ).toBeInTheDocument();
  });

  it('desabilita o envio sem faixas', () => {
    renderForm({ trackCount: 0, estimatedUnits: 0 });

    expect(screen.getByRole('button', { name: 'Criar playlist' })).toBeDisabled();
    expect(screen.getByText('Nenhuma faixa selecionada.')).toBeInTheDocument();
  });

  it('mostra Criando… e desabilita o envio enquanto está ocupado', () => {
    renderForm({ busy: true });

    expect(screen.getByRole('button', { name: 'Criando…' })).toBeDisabled();
  });

  it('só chama onBack depois de confirmar o descarte da revisão', async () => {
    const user = userEvent.setup();
    const onBack = vi.fn();
    renderForm({ onBack });

    await user.click(screen.getByRole('button', { name: 'Começar de novo' }));
    expect(onBack).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Descartar a revisão e começar de novo' }));
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it('desabilita o envio e explica o motivo enquanto espera uma nova busca', () => {
    renderForm({ waiting: true });

    expect(screen.getByRole('button', { name: 'Criar playlist' })).toBeDisabled();
    expect(screen.getByText('Aguarde a nova busca terminar.')).toBeInTheDocument();
  });

  it('não mostra Começar de novo sem onBack', () => {
    renderForm();

    expect(screen.queryByRole('button', { name: 'Começar de novo' })).not.toBeInTheDocument();
  });
});
