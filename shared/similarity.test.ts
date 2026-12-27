import { describe, expect, it } from 'vitest';
import { durationScore, textSimilarity } from './similarity.js';

const BASE_MS = 200_000;

describe('textSimilarity', () => {
  it('retorna 1 para textos idênticos', () => {
    expect(textSimilarity('Bohemian Rhapsody', 'Bohemian Rhapsody')).toBe(1);
  });

  it('ignora acentos, caixa e pontuação', () => {
    expect(textSimilarity('Ação, Ünïcode!', 'acao unicode')).toBe(1);
    expect(textSimilarity('  Olá... MUNDO ', 'ola mundo')).toBe(1);
  });

  it('é simétrica em vários pares', () => {
    const pares: Array<[string, string]> = [
      ['Lithium', 'Lithium (Live)'],
      ['martha', 'marhta'],
      ['Queen - Under Pressure', 'David Bowie Under Pressure'],
      ['Radiohead', 'Radio head'],
      ['abc def', 'def abc ghi'],
    ];
    for (const [a, b] of pares) {
      expect(textSimilarity(a, b)).toBe(textSimilarity(b, a));
    }
  });

  it('dá pontuação baixa a textos sem relação', () => {
    expect(textSimilarity('Lithium', 'About a Girl')).toBeLessThan(0.4);
  });

  it('calcula Jaro-Winkler corretamente (MARTHA x MARHTA)', () => {
    // Jaro 0.9444 + prefixo "mar" (3) => Jaro-Winkler 0.9611; sem tokens em comum o Dice é 0.
    expect(textSimilarity('martha', 'marhta')).toBeCloseTo(0.4806, 3);
  });

  it('retorna 1 para japonês idêntico', () => {
    expect(textSimilarity('東京タワー', '東京タワー')).toBe(1);
    expect(textSimilarity('사랑해요', '사랑해요')).toBe(1);
  });

  it('retorna 0 quando algum texto é vazio', () => {
    expect(textSimilarity('', 'Lithium')).toBe(0);
    expect(textSimilarity('Lithium', '   ')).toBe(0);
    expect(textSimilarity('', '')).toBe(0);
  });

  it('fica sempre em [0, 1]', () => {
    const amostras = [
      '',
      'a',
      'Lithium',
      'About a Girl',
      '東京タワー',
      'x'.repeat(300),
      'y'.repeat(299) + 'z',
      'the the the',
    ];
    for (const a of amostras) {
      for (const b of amostras) {
        const score = textSimilarity(a, b);
        expect(score).toBeGreaterThanOrEqual(0);
        expect(score).toBeLessThanOrEqual(1);
      }
    }
  });
});

describe('durationScore', () => {
  const pontos: Array<[number, number]> = [
    [0, 1],
    [3, 1],
    [6.5, 0.8],
    [10, 0.6],
    [14, 0.35],
    [18, 0.1],
    [30, 0],
    [60, 0],
  ];

  it.each(pontos)('dá a pontuação esperada para diferença de %s s', (segundos, esperado) => {
    expect(durationScore(BASE_MS, BASE_MS + segundos * 1000)).toBeCloseTo(esperado, 5);
    expect(durationScore(BASE_MS, BASE_MS - segundos * 1000)).toBeCloseTo(esperado, 5);
  });

  it('retorna neutro (0.6) quando a duração do candidato está ausente', () => {
    expect(durationScore(BASE_MS)).toBe(0.6);
  });

  it('retorna neutro (0.6) quando a duração da faixa não é positiva', () => {
    expect(durationScore(0, BASE_MS)).toBe(0.6);
    expect(durationScore(-1, BASE_MS)).toBe(0.6);
  });

  it('é monotônica não crescente conforme a diferença aumenta', () => {
    let anterior = Number.POSITIVE_INFINITY;
    for (let decimos = 0; decimos <= 600; decimos++) {
      const score = durationScore(BASE_MS, BASE_MS + decimos * 100);
      expect(score).toBeLessThanOrEqual(anterior);
      anterior = score;
    }
  });
});
