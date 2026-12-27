import { describe, expect, it } from 'vitest';
import { DAILY_QUOTA, estimateUnits, maxTracksPerDay } from './quota';

describe('estimateUnits', () => {
  it('retorna 0 quando não há faixas', () => {
    expect(estimateUnits(0)).toBe(0);
  });

  it('cobra 100 unidades para uma faixa (criação + inserção)', () => {
    expect(estimateUnits(1)).toBe(100);
  });

  it('chega exatamente à cota diária com 199 faixas', () => {
    expect(estimateUnits(199)).toBe(DAILY_QUOTA);
  });

  it('ultrapassa a cota diária com 200 faixas', () => {
    expect(estimateUnits(200)).toBeGreaterThan(DAILY_QUOTA);
  });
});

describe('maxTracksPerDay', () => {
  it('é 199 faixas por dia', () => {
    expect(maxTracksPerDay()).toBe(199);
  });
});
