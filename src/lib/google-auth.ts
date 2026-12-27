import { AuthError, type GoogleAuth } from './job-types';

const GSI_SCRIPT_URL = 'https://accounts.google.com/gsi/client';
const YOUTUBE_SCOPE = 'https://www.googleapis.com/auth/youtube';
/* Renova o token 60 s antes do vencimento real, para não usar um token prestes a expirar. */
const EXPIRY_MARGIN_SECONDS = 60;

type TokenResponse = {
  access_token?: string;
  expires_in?: number | string;
  scope?: string;
  error?: string;
};

type TokenError = { type: string };

type TokenClientConfig = {
  client_id: string;
  scope: string;
  prompt: string;
  callback: (response: TokenResponse) => void;
  error_callback: (error: TokenError) => void;
};

declare global {
  interface Window {
    /* Outros scripts do Google também definem window.google, sem o namespace de OAuth. */
    google?: {
      accounts?: {
        oauth2?: {
          initTokenClient(config: TokenClientConfig): { requestAccessToken(): void };
        };
      };
    };
  }
}

function isGoogleReady(): boolean {
  return window.google?.accounts?.oauth2 !== undefined;
}

export function createGoogleAuth(clientId: string | undefined): GoogleAuth {
  const trimmedClientId = clientId?.trim() ?? '';

  /* Só em memória: nunca gravar o token em storage do navegador. */
  let token: { value: string; expiresAt: number } | null = null;
  let pending: Promise<string> | null = null;
  let scriptPromise: Promise<void> | null = null;

  function loadScript(): Promise<void> {
    if (isGoogleReady()) return Promise.resolve();
    if (scriptPromise) return scriptPromise;

    scriptPromise = new Promise<void>((resolve, reject) => {
      const script = document.createElement('script');
      script.src = GSI_SCRIPT_URL;
      script.async = true;

      const fail = (): void => {
        script.remove();
        /* Limpa o cache para que uma nova tentativa realmente recarregue o script. */
        scriptPromise = null;
        reject(new AuthError('unavailable', 'Não foi possível carregar o login do Google.'));
      };

      script.addEventListener('load', () => {
        if (isGoogleReady()) resolve();
        else fail();
      });
      script.addEventListener('error', fail);
      document.head.append(script);
    });
    return scriptPromise;
  }

  /* Deve ser chamada de forma síncrona quando o script já está carregado: o navegador só abre o popup dentro do gesto do usuário. */
  function requestToken(): Promise<string> {
    return new Promise<string>((resolve, reject) => {
      const oauth2 = window.google?.accounts?.oauth2;
      if (!oauth2) {
        reject(new AuthError('unavailable', 'O login do Google ainda não está disponível.'));
        return;
      }

      try {
        const client = oauth2.initTokenClient({
          client_id: trimmedClientId,
          scope: YOUTUBE_SCOPE,
          prompt: '',
          callback: (response) => {
            const accessToken = response.access_token;
            const grantedScopes = response.scope?.split(/\s+/) ?? [];
            if (response.error || !accessToken || !grantedScopes.includes(YOUTUBE_SCOPE)) {
              reject(new AuthError('denied', 'A permissão para acessar o YouTube não foi concedida.'));
              return;
            }
            token = {
              value: accessToken,
              expiresAt: Date.now() + (Number(response.expires_in) - EXPIRY_MARGIN_SECONDS) * 1000,
            };
            resolve(accessToken);
          },
          error_callback: (error) => {
            switch (error.type) {
              case 'popup_failed_to_open':
                reject(new AuthError('popup_blocked', 'O navegador bloqueou a janela de login do Google.'));
                return;
              case 'popup_closed':
                reject(new AuthError('denied', 'A janela de login foi fechada antes de concluir.'));
                return;
              default:
                reject(new AuthError('unavailable', 'Falha no login com o Google.'));
            }
          },
        });
        client.requestAccessToken();
      } catch (cause) {
        reject(new AuthError('unavailable', 'Falha ao iniciar o login com o Google.', { cause }));
      }
    });
  }

  return {
    preload(): Promise<void> {
      if (!trimmedClientId) return Promise.resolve();
      return loadScript();
    },

    getToken(): Promise<string> {
      if (!trimmedClientId) {
        return Promise.reject(new AuthError('not_configured', 'O ID de cliente do Google não está configurado.'));
      }
      if (token && Date.now() < token.expiresAt) return Promise.resolve(token.value);
      if (pending) return pending;

      /* Sem await antes: com o script já carregado, o pedido sai no mesmo gesto do clique. */
      const next = isGoogleReady() ? requestToken() : loadScript().then(() => requestToken());
      pending = next;
      const clear = (): void => {
        if (pending === next) pending = null;
      };
      next.then(clear, clear);
      return next;
    },

    invalidate(): void {
      token = null;
    },
  };
}
