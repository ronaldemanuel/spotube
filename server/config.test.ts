import { describe, expect, it } from 'vitest';
import { readServerConfig } from './config.js';

describe('readServerConfig', () => {
  it('funciona sem nenhuma variável', () => {
    expect(readServerConfig({})).toEqual({ port: 8080 });
  });

  it('trata texto vazio como ausente', () => {
    expect(
      readServerConfig({ PORT: '', GOOGLE_CLIENT_ID: ' ', BASIC_AUTH_USER: '', BASIC_AUTH_PASSWORD: '' }),
    ).toEqual({ port: 8080 });
  });

  it('lê todas as variáveis', () => {
    expect(
      readServerConfig({
        PORT: '3000',
        GOOGLE_CLIENT_ID: ' 123-abc.apps.googleusercontent.com ',
        BASIC_AUTH_USER: 'ana',
        BASIC_AUTH_PASSWORD: 'se:nha',
      }),
    ).toEqual({
      port: 3000,
      googleClientId: '123-abc.apps.googleusercontent.com',
      auth: { username: 'ana', password: 'se:nha' },
    });
  });

  it.each([
    [{ BASIC_AUTH_USER: 'ana' }, /juntas/],
    [{ BASIC_AUTH_PASSWORD: 'x' }, /juntas/],
    [{ BASIC_AUTH_USER: 'a:b', BASIC_AUTH_PASSWORD: 'x' }, /dois-pontos/],
    [{ GOOGLE_CLIENT_ID: '"><script>' }, /GOOGLE_CLIENT_ID/],
    [{ PORT: 'abc' }, /PORT/],
  ])('recusa %j', (env, message) => {
    expect(() => readServerConfig(env)).toThrow(message);
  });
});
