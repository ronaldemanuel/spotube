import { existsSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import type { ReadableStream } from 'node:stream/web';
import type { Plugin } from 'vite';

type Handler = (request: Request) => Response | Promise<Response>;

/** `/api/a/b?x=1` → `/api/a/b.ts`; null se não for uma rota válida (nomes com prefixo `_` não viram rota). */
export function resolveApiFile(url: string): string | null {
  const pathname = url.split('?')[0] ?? '';
  if (!/^\/api(\/[A-Za-z0-9][A-Za-z0-9-]*)+$/.test(pathname)) return null;
  return `${pathname}.ts`;
}

function toRequest(req: IncomingMessage): Request {
  const headers = new Headers();
  for (const [name, value] of Object.entries(req.headers)) {
    if (value !== undefined) headers.set(name, Array.isArray(value) ? value.join(', ') : value);
  }
  const method = req.method ?? 'GET';
  const hasBody = method !== 'GET' && method !== 'HEAD';
  return new Request(new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`), {
    method,
    headers,
    ...(hasBody ? { body: Readable.toWeb(req) as ReadableStream<Uint8Array>, duplex: 'half' } : {}),
  } as RequestInit);
}

async function sendResponse(res: ServerResponse, response: Response): Promise<void> {
  res.statusCode = response.status;
  response.headers.forEach((value, name) => res.setHeader(name, value));
  res.end(Buffer.from(await response.arrayBuffer()));
}

/** Faz `pnpm dev` executar as functions de `api/`. Em produção, quem faz isso é `server/app.ts`. */
export function apiPlugin(): Plugin {
  return {
    name: 'spotube-api',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        if (!/^\/api(\/|\?|$)/.test(req.url ?? '')) return next();
        const file = resolveApiFile(req.url ?? '');
        if (!file || !existsSync(join(server.config.root, file))) {
          return sendResponse(res, new Response('Rota não encontrada', { status: 404 }));
        }
        try {
          const mod = await server.ssrLoadModule(file);
          const handler: unknown = mod[req.method ?? 'GET'];
          const response =
            typeof handler === 'function'
              ? await (handler as Handler)(toRequest(req))
              : new Response('Método não permitido', { status: 405 });
          await sendResponse(res, response);
        } catch (error) {
          if (error instanceof Error) server.ssrFixStacktrace(error);
          server.config.logger.error(`[api] ${req.method} ${req.url}: ${String(error)}`);
          await sendResponse(res, new Response('Erro interno na function', { status: 500 }));
        }
      });
    },
  };
}
