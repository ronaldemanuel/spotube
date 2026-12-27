import { describe, expect, it } from 'vitest';
import { formatDuration } from './format';

describe('formatDuration', () => {
  it.each([
    [0, '0:00'],
    [5_000, '0:05'],
    [200_000, '3:20'],
    [3_599_000, '59:59'],
    [3_600_000, '60:00'],
  ])('%i ms vira %s', (ms, expected) => {
    expect(formatDuration(ms)).toBe(expected);
  });

  it('usa ?:?? quando a duração é desconhecida', () => {
    expect(formatDuration(undefined)).toBe('?:??');
  });
});
