import { expect, it } from 'vitest';
import { confidenceLevel } from './confidence.js';

it.each([
  [1, 'high'],
  [0.8, 'high'],
  [0.79, 'medium'],
  [0.6, 'medium'],
  [0.59, 'low'],
  [0, 'low'],
] as const)('confiança %s → %s', (value, level) => {
  expect(confidenceLevel(value)).toBe(level);
});
