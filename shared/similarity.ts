import { normalizeText } from './normalize.js';

const PREFIX_SCALE = 0.1;
const MAX_PREFIX = 4;
const NEUTRAL_DURATION_SCORE = 0.6;

function jaro(a: readonly string[], b: readonly string[]): number {
  const la = a.length;
  const lb = b.length;
  if (la === 0 || lb === 0) {
    return 0;
  }

  const window = Math.max(Math.floor(Math.max(la, lb) / 2) - 1, 0);
  const matchedA = Array.from({ length: la }, () => false);
  const matchedB = Array.from({ length: lb }, () => false);
  let matches = 0;

  for (let i = 0; i < la; i++) {
    const start = Math.max(0, i - window);
    const end = Math.min(i + window + 1, lb);
    for (let j = start; j < end; j++) {
      if (matchedB[j] || a[i] !== b[j]) {
        continue;
      }
      matchedA[i] = true;
      matchedB[j] = true;
      matches++;
      break;
    }
  }

  if (matches === 0) {
    return 0;
  }

  // Transposições: caracteres casados que aparecem em ordem diferente nas duas strings.
  let outOfOrder = 0;
  let k = 0;
  for (let i = 0; i < la; i++) {
    if (!matchedA[i]) {
      continue;
    }
    while (!matchedB[k]) {
      k++;
    }
    if (a[i] !== b[k]) {
      outOfOrder++;
    }
    k++;
  }
  const transpositions = outOfOrder / 2;

  return (
    matches / la + matches / lb + (matches - transpositions) / matches
  ) / 3;
}

function jaroWinkler(a: string, b: string): number {
  const ca = Array.from(a);
  const cb = Array.from(b);
  const j = jaro(ca, cb);

  let prefix = 0;
  while (
    prefix < MAX_PREFIX &&
    prefix < ca.length &&
    prefix < cb.length &&
    ca[prefix] === cb[prefix]
  ) {
    prefix++;
  }

  return j + prefix * PREFIX_SCALE * (1 - j);
}

function tokens(text: string): string[] {
  return text.split(' ').filter((token) => token !== '');
}

// Coeficiente de Dice sobre multiconjuntos de tokens: cada ocorrência casa no máximo uma vez.
function diceCoefficient(a: string, b: string): number {
  const ta = tokens(a);
  const tb = tokens(b);
  const total = ta.length + tb.length;
  if (total === 0) {
    return 0;
  }

  const counts = new Map<string, number>();
  for (const token of tb) {
    counts.set(token, (counts.get(token) ?? 0) + 1);
  }

  let common = 0;
  for (const token of ta) {
    const available = counts.get(token) ?? 0;
    if (available > 0) {
      common++;
      counts.set(token, available - 1);
    }
  }

  return (2 * common) / total;
}

/** Similaridade de textos em 0..1, após normalização. Simétrica. */
export function textSimilarity(a: string, b: string): number {
  const na = normalizeText(a);
  const nb = normalizeText(b);
  if (na === '' || nb === '') {
    return 0;
  }
  if (na === nb) {
    return 1;
  }

  // Jaro não é simétrico em geral (a janela de casamento depende da ordem),
  // então as strings são ordenadas antes de calcular.
  let first = na;
  let second = nb;
  if (nb < na) {
    first = nb;
    second = na;
  }

  return 0.5 * jaroWinkler(first, second) + 0.5 * diceCoefficient(first, second);
}

/** Pontuação de duração em 0..1 (1 = até 3 s de diferença). Sem duração do candidato, retorna neutro. */
export function durationScore(trackMs: number, candidateMs?: number): number {
  if (candidateMs === undefined || trackMs <= 0) {
    return NEUTRAL_DURATION_SCORE;
  }

  const d = Math.abs(trackMs - candidateMs) / 1000;
  if (d <= 3) {
    return 1;
  }
  if (d <= 10) {
    return 1 - ((d - 3) / 7) * 0.4;
  }
  if (d <= 18) {
    return 0.6 - ((d - 10) / 8) * 0.5;
  }
  if (d <= 30) {
    return 0.1 - ((d - 18) / 12) * 0.1;
  }
  return 0;
}
