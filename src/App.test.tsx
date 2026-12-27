import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { App } from './App';

it('mostra o título', () => {
  render(<App />);
  expect(screen.getByRole('heading', { name: 'Spotube' })).toBeInTheDocument();
});
