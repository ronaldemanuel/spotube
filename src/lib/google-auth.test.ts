import { afterEach, describe, expect, it, vi, type Mock } from 'vitest';
import { createGoogleAuth } from './google-auth';

const SCRIPT_SELECTOR = 'script[src="https://accounts.google.com/gsi/client"]';
const YOUTUBE_SCOPE = 'https://www.googleapis.com/auth/youtube';

type TokenConfig = {
  client_id: string;
  scope: string;
  prompt: string;
  callback: (response: { access_token?: string; expires_in?: number | string; scope?: string; error?: string }) => void;
  error_callback: (error: { type: string }) => void;
};

type FakeGoogle = {
  initTokenClient: Mock<(config: TokenConfig) => { requestAccessToken(): void }>;
  requestAccessToken: ReturnType<typeof vi.fn>;
  configs: TokenConfig[];
};

function createFakeGoogle(): FakeGoogle {
  const requestAccessToken = vi.fn();
  const configs: TokenConfig[] = [];
  const initTokenClient = vi.fn((config: TokenConfig) => {
    configs.push(config);
    return { requestAccessToken };
  });
  return { initTokenClient, requestAccessToken, configs };
}

function installGoogle(fake: FakeGoogle): void {
  window.google = {
    accounts: {
      oauth2: { initTokenClient: fake.initTokenClient },
    },
  };
}

function lastConfig(fake: FakeGoogle): TokenConfig {
  const config = fake.configs.at(-1);
  if (!config) throw new Error('initTokenClient não foi chamado');
  return config;
}

function findScript(): HTMLScriptElement {
  const script = document.querySelector<HTMLScriptElement>(SCRIPT_SELECTOR);
  if (!script) throw new Error('script do Google não foi inserido');
  return script;
}

function grantToken(fake: FakeGoogle, token: string, expiresIn = 3600): void {
  lastConfig(fake).callback({ access_token: token, expires_in: expiresIn, scope: YOUTUBE_SCOPE });
}

afterEach(() => {
  delete window.google;
  document.head.querySelectorAll(SCRIPT_SELECTOR).forEach((script) => script.remove());
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('createGoogleAuth', () => {
  it('rejeita com not_configured sem inserir script quando o clientId está vazio', async () => {
    for (const clientId of [undefined, '', '   ']) {
      const auth = createGoogleAuth(clientId);
      await expect(auth.getToken()).rejects.toMatchObject({ name: 'AuthError', kind: 'not_configured' });
      await expect(auth.preload()).resolves.toBeUndefined();
    }
    expect(document.querySelectorAll(SCRIPT_SELECTOR)).toHaveLength(0);
  });

  it('insere um único script mesmo com preload chamado duas vezes', () => {
    const auth = createGoogleAuth('client-id');
    void auth.preload();
    void auth.preload();
    expect(document.querySelectorAll(SCRIPT_SELECTOR)).toHaveLength(1);
  });

  it('rejeita com unavailable quando o script falha, remove o script e permite nova tentativa', async () => {
    const fake = createFakeGoogle();
    const auth = createGoogleAuth('client-id');

    const first = auth.preload();
    findScript().dispatchEvent(new Event('error'));
    await expect(first).rejects.toMatchObject({ name: 'AuthError', kind: 'unavailable' });
    expect(document.querySelectorAll(SCRIPT_SELECTOR)).toHaveLength(0);

    const second = auth.preload();
    installGoogle(fake);
    findScript().dispatchEvent(new Event('load'));
    await expect(second).resolves.toBeUndefined();
    expect(document.querySelectorAll(SCRIPT_SELECTOR)).toHaveLength(1);
  });

  it('rejeita com unavailable quando o script carrega sem expor window.google.accounts.oauth2', async () => {
    const auth = createGoogleAuth('client-id');
    const loading = auth.preload();
    findScript().dispatchEvent(new Event('load'));
    await expect(loading).rejects.toMatchObject({ name: 'AuthError', kind: 'unavailable' });
    expect(document.querySelectorAll(SCRIPT_SELECTOR)).toHaveLength(0);
  });

  it('carrega o script mesmo quando outro script já definiu window.google sem OAuth', () => {
    window.google = {};
    void createGoogleAuth('client-id').preload();
    expect(document.querySelectorAll(SCRIPT_SELECTOR)).toHaveLength(1);
  });

  it('devolve o token e usa o cache na segunda chamada', async () => {
    const fake = createFakeGoogle();
    const auth = createGoogleAuth('client-id');

    const loading = auth.getToken();
    installGoogle(fake);
    findScript().dispatchEvent(new Event('load'));
    await vi.waitFor(() => expect(fake.requestAccessToken).toHaveBeenCalledTimes(1));
    grantToken(fake, 'token-1');

    await expect(loading).resolves.toBe('token-1');
    expect(lastConfig(fake)).toMatchObject({ client_id: 'client-id', scope: YOUTUBE_SCOPE, prompt: '' });

    await expect(auth.getToken()).resolves.toBe('token-1');
    expect(fake.requestAccessToken).toHaveBeenCalledTimes(1);
  });

  it('chama requestAccessToken de forma síncrona quando o script já está carregado', () => {
    const fake = createFakeGoogle();
    installGoogle(fake);
    const auth = createGoogleAuth('client-id');

    const pending = auth.getToken();
    expect(fake.requestAccessToken).toHaveBeenCalledTimes(1);

    grantToken(fake, 'token-sync');
    return expect(pending).resolves.toBe('token-sync');
  });

  it('compartilha o mesmo pedido entre chamadas concorrentes', async () => {
    const fake = createFakeGoogle();
    installGoogle(fake);
    const auth = createGoogleAuth('client-id');

    const first = auth.getToken();
    const second = auth.getToken();
    expect(fake.requestAccessToken).toHaveBeenCalledTimes(1);

    grantToken(fake, 'token-shared');
    await expect(first).resolves.toBe('token-shared');
    await expect(second).resolves.toBe('token-shared');
  });

  it('reaproveita o token até 60 s antes do vencimento e então pede outro', async () => {
    vi.useFakeTimers();
    const start = new Date('2026-01-01T00:00:00Z').getTime();
    vi.setSystemTime(start);

    const fake = createFakeGoogle();
    installGoogle(fake);
    const auth = createGoogleAuth('client-id');

    const first = auth.getToken();
    grantToken(fake, 'token-a', 3600);
    await expect(first).resolves.toBe('token-a');

    vi.setSystemTime(start + 3539 * 1000);
    await expect(auth.getToken()).resolves.toBe('token-a');
    expect(fake.requestAccessToken).toHaveBeenCalledTimes(1);

    vi.setSystemTime(start + 3540 * 1000);
    const renewed = auth.getToken();
    expect(fake.requestAccessToken).toHaveBeenCalledTimes(2);
    grantToken(fake, 'token-b', 3600);
    await expect(renewed).resolves.toBe('token-b');
  });

  it('invalidate descarta o token e força um novo pedido', async () => {
    const fake = createFakeGoogle();
    installGoogle(fake);
    const auth = createGoogleAuth('client-id');

    const first = auth.getToken();
    grantToken(fake, 'token-old');
    await expect(first).resolves.toBe('token-old');

    auth.invalidate();
    const second = auth.getToken();
    expect(fake.requestAccessToken).toHaveBeenCalledTimes(2);
    grantToken(fake, 'token-new');
    await expect(second).resolves.toBe('token-new');
  });

  it('traduz os erros do Google em AuthError e permite novo pedido depois', async () => {
    const fake = createFakeGoogle();
    installGoogle(fake);
    const auth = createGoogleAuth('client-id');

    const blocked = auth.getToken();
    lastConfig(fake).error_callback({ type: 'popup_failed_to_open' });
    await expect(blocked).rejects.toMatchObject({ name: 'AuthError', kind: 'popup_blocked' });

    const closed = auth.getToken();
    lastConfig(fake).error_callback({ type: 'popup_closed' });
    await expect(closed).rejects.toMatchObject({ name: 'AuthError', kind: 'denied' });

    const responseError = auth.getToken();
    lastConfig(fake).callback({ error: 'access_denied' });
    await expect(responseError).rejects.toMatchObject({ name: 'AuthError', kind: 'denied' });

    const missingScope = auth.getToken();
    lastConfig(fake).callback({ access_token: 'token-x', expires_in: 3600, scope: 'openid email' });
    await expect(missingScope).rejects.toMatchObject({ name: 'AuthError', kind: 'denied' });

    const retry = auth.getToken();
    expect(fake.requestAccessToken).toHaveBeenCalledTimes(5);
    grantToken(fake, 'token-retry');
    await expect(retry).resolves.toBe('token-retry');
  });

  it('rejeita com unavailable quando requestAccessToken lança exceção', async () => {
    const fake = createFakeGoogle();
    fake.requestAccessToken.mockImplementation(() => {
      throw new Error('falha interna');
    });
    installGoogle(fake);
    const auth = createGoogleAuth('client-id');

    await expect(auth.getToken()).rejects.toMatchObject({ name: 'AuthError', kind: 'unavailable' });
  });

  it('não grava o token em localStorage nem em sessionStorage', async () => {
    const setLocal = vi.spyOn(Storage.prototype, 'setItem');
    const fake = createFakeGoogle();
    installGoogle(fake);
    const auth = createGoogleAuth('client-id');

    const pending = auth.getToken();
    grantToken(fake, 'token-secret');
    await expect(pending).resolves.toBe('token-secret');

    expect(setLocal).not.toHaveBeenCalled();
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
  });
});
