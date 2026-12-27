# Spotube

Converte playlists do Spotify em playlists do YouTube. Uso pessoal.
Planejamento, arquitetura e regras de negócio: `docs/planejamento.md`.

## Stack
Vite + React + TypeScript (SPA), functions (Node) em `api/`, servidor de produção com Hono em `server/`, Vitest, deploy em container Docker.
Gerenciador de pacotes: **pnpm** (nunca usar npm/yarn nem commitar `package-lock.json`/`yarn.lock`).

## Comandos
- `pnpm install`
- `pnpm dev`: front + functions de `api/` (plugin do Vite; http://localhost:5173)
- `pnpm test` / `pnpm test <arquivo>`: Vitest (prefira rodar só o teste afetado)
- `pnpm test:e2e`: Playwright com o Chrome do sistema (sobe o próprio servidor na porta 5174); tudo simulado, `e2e/` também não acessa a rede
- `pnpm typecheck`: `tsc -b` (project references: `tsconfig.app.json` para `src/`, `tsconfig.node.json` para `api/`, `server/`, `shared/` e testes)
- `pnpm build`: typecheck + front em `dist/` + servidor em `dist-server/`; `pnpm start` executa o resultado (porta 8080)
- `docker build -t spotube:local .`: imagem de produção
- `pnpm lint`

Antes de considerar uma tarefa concluída: `pnpm typecheck && pnpm lint && pnpm test`.

## Estrutura
- `src/`: frontend React
- `api/`: functions; cada arquivo vira uma rota. Arquivos/pastas com prefixo `_` (ex.: `api/_lib/`) não viram rota. Rota nova também entra em `API_ROUTES` (`server/app.ts`)
- `server/`: servidor de produção (front + `api/`); não é usado no `pnpm dev`
- `shared/`: tipos e lógica pura usados pelo front e pelas functions
- `tests/fixtures/`: respostas HTTP salvas usadas nos testes
- `docs/`: planejamento e decisões

## Estilo de código
- TypeScript `strict`; sem `any` (use `unknown` + validação).
- ES modules, imports nomeados.
- Validar o body das functions com `zod`.
- Lógica de domínio em funções puras em `shared/`, sem I/O.
- Dependências externas não oficiais ficam isoladas atrás de uma interface em `api/_lib/`.
- Em `api/`, `server/` e `shared/`, imports relativos usam extensão `.js` (`import { x } from '../shared/types.js'`): essas pastas são checadas com `moduleResolution: NodeNext` e as functions rodam como ESM no Node.
- Functions usam a API Web padrão: `export function GET(request: Request): Response`.

## Testes
- Vitest. Arquivos `*.test.ts` ficam ao lado do código testado.
- Testes nunca acessam a rede: use as fixtures de `tests/fixtures/`. Vale também para `e2e/`.
- Todo bug corrigido ganha um caso de teste.

## Ambiente
- Copie `.env.example` para `.env.local`. Nunca commitar `.env*` (exceto `.env.example`).
- Variáveis com prefixo `VITE_` vão para o bundle do navegador: **nunca** colocar segredos nelas.
- No container, o Client ID é `GOOGLE_CLIENT_ID`, lido ao iniciar (`server/config.ts`); a imagem não leva configuração.
- Não fazer buscas em rajada no YouTube Music: já houve bloqueio (HTTP 403) da rede do dono.
- Node 22+ (`.nvmrc`).
- TypeScript fixado em `~6.0`: o typescript-eslint ainda não suporta TS 6.1+/7. Não atualizar sem checar `pnpm peers check`.

## Git
- Commits pequenos, mensagens no padrão Conventional Commits (`feat:`, `fix:`, `chore:`...).
