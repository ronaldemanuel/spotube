# Spotube

Converte playlists do Spotify em playlists do YouTube, respeitando o artista e a versão de cada faixa (ao vivo, remix, acústico etc.). Projeto de uso pessoal.

> **Status:** em desenvolvimento. Só o scaffold está pronto: a interface inicial e a rota `/api/health`. A conversão de playlists ainda não funciona (veja o [roadmap](#roadmap)).

## Como vai funcionar

1. Você cola o link de uma playlist do Spotify.
2. O app lê as faixas pela página de embed do Spotify (não exige Premium nem credenciais).
3. Cada faixa é buscada no YouTube Music e recebe uma nota de confiança.
4. Você revisa os resultados e troca ou remove o que estiver errado.
5. O app cria a playlist na sua conta do YouTube (privada por padrão).

A cota gratuita da YouTube Data API permite inserir cerca de **199 faixas por dia**.

## Stack

- Vite, React e TypeScript (SPA)
- Vercel Functions (Node) em `api/`
- Vitest e ESLint
- Deploy na Vercel

## Começando

### Pré-requisitos

- Node.js 22 ou superior
- [pnpm](https://pnpm.io/) (não use npm nem yarn)

### Instalação

```bash
pnpm install
cp .env.example .env.local
```

### Execução

```bash
pnpm dlx vercel dev   # front + functions (fluxo completo)
pnpm dev              # só o front, em http://localhost:5173
```

Com `pnpm dev`, as functions não rodam e a página mostra a API como offline.

## Variáveis de ambiente

| Variável | Onde é usada | Obrigatória | Descrição |
|---|---|---|---|
| `VITE_GOOGLE_CLIENT_ID` | Navegador | Para criar playlists | OAuth Client ID (Web) do Google Cloud |
| `LLM_API_KEY` | Functions | Não | Desempate por LLM (fase opcional) |

Variáveis com prefixo `VITE_` vão para o bundle do navegador, então nunca coloque segredos nelas.

### Credenciais do Google

1. Crie um projeto no [Google Cloud Console](https://console.cloud.google.com/) e ative a **YouTube Data API v3**.
2. Configure a tela de consentimento OAuth como *External*, em modo *Testing*, e adicione seu e-mail como *test user*.
3. Crie um **OAuth Client ID** do tipo *Web application* com as origens `http://localhost:5173`, `http://localhost:3000` e o domínio do deploy.

## Scripts

| Comando | O que faz |
|---|---|
| `pnpm test` | Roda os testes |
| `pnpm test:watch` | Testes em modo watch |
| `pnpm typecheck` | Checagem de tipos |
| `pnpm lint` | ESLint |
| `pnpm build` | Typecheck e build de produção em `dist/` |
| `pnpm preview` | Serve o build localmente (sem as functions) |

## Estrutura

```
src/              frontend React
api/              Vercel Functions (arquivos com prefixo _ não viram rota)
shared/           tipos e lógica pura usados pelo front e pelas functions
tests/fixtures/   respostas HTTP salvas para os testes
docs/             planejamento e decisões
```

## Roadmap

- [x] Scaffold
- [ ] Leitura de playlists do Spotify
- [ ] Algoritmo de casamento de faixas
- [ ] Busca no YouTube Music
- [ ] Interface de revisão
- [ ] Criação da playlist no YouTube
- [ ] Deploy
- [ ] Desempate por LLM (opcional)

Arquitetura, regras de negócio e riscos estão em [docs/planejamento.md](docs/planejamento.md).

## Aviso

A leitura do Spotify (embed) e a busca no YouTube Music (`youtubei.js`) não são acessos oficiais: podem parar de funcionar sem aviso e devem ser usadas apenas em baixo volume.
