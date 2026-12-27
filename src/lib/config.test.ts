import { describe, expect, it } from 'vitest';
import { readGoogleClientId } from './config';

function docWith(head: string): Document {
  return new DOMParser().parseFromString(`<html><head>${head}</head></html>`, 'text/html');
}

describe('readGoogleClientId', () => {
  it('prefere a meta preenchida pelo servidor', () => {
    expect(readGoogleClientId(docWith('<meta name="google-client-id" content="do-servidor" />'), 'do-build')).toBe(
      'do-servidor',
    );
  });

  it.each([
    ['vazia', '<meta name="google-client-id" content="" />'],
    ['ausente', ''],
  ])('usa o valor do build com a meta %s', (_caso, head) => {
    expect(readGoogleClientId(docWith(head), ' do-build ')).toBe('do-build');
  });

  it('devolve vazio quando nada foi configurado', () => {
    expect(readGoogleClientId(docWith(''), '')).toBe('');
  });
});
