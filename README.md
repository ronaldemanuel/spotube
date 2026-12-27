# Spotube

Converte playlists do Spotify em playlists do YouTube, respeitando o artista e a versão de cada faixa (ao vivo, remix, acústico etc.). Projeto de uso pessoal.

> **Status:** MVP local implementado e testado com simulações (testes unitários e testes E2E simulados). Ainda **não testado**: a criação real de playlist na sua conta do YouTube, que depende do Client ID do Google (veja [Credenciais do Google](#credenciais-do-google)). O deploy na Vercel também ainda não foi validado.

## Como funciona

1. Você cola o link de uma playlist do Spotify.
2. O app lê as faixas pela página de embed do Spotify (não exige Premium nem credenciais).
3. Cada faixa é buscada no YouTube Music e recebe uma nota de confiança.
4. Você revisa os resultados e troca ou remove o que estiver errado.
5. O app cria a playlist na sua conta do YouTube (privada por padrão).

## Como usar (passo a passo da tela)

1. **Converter uma playlist:** cole o link `open.spotify.com/playlist/...` e envie.
2. **Aguardar as buscas:** cada faixa é buscada no YouTube Music, de propósito devagar (cerca de 1 por segundo). Dá para cancelar.
3. **Revisar as faixas:** cada linha mostra o vídeo escolhido e a confiança.
   - Faixas que precisam de atenção (confiança média ou baixa) ficam destacadas. O filtro *só duvidosas* mostra apenas elas.
   - Para trocar o vídeo, escolha outro candidato. Para deixar a faixa de fora, remova-a.
   - Faixas com erro podem ser refeitas com **Tentar de novo**.
4. **Criar a playlist:** informe o nome, a descrição e a privacidade (padrão: privada), confira a estimativa de cota e entre com a conta Google. As faixas são inseridas uma por vez, em ordem.
   - Se a criação for interrompida, o progresso fica salvo no navegador e um aviso oferece a retomada.
5. **Resumo:** ao final, o app mostra o resultado e o que não entrou.

Se a playlist do Spotify tiver mais de 100 faixas, o app avisa que só as 100 primeiras foram lidas (veja [Limites](#limites)).

## Stack

- Vite, React e TypeScript (SPA)
- Vercel Functions (Node) em `api/`
- Vitest, Playwright e ESLint
- Deploy na Vercel (previsto)

## Começando

### Pré-requisitos

- Node.js 22 ou superior
- [pnpm](https://pnpm.io/) (não use npm nem yarn)
- Google Chrome instalado no sistema, apenas para `pnpm test:e2e`

### Instalação

```bash
pnpm install
cp .env.example .env.local
```

### Execução

```bash
pnpm dev              # front + functions de api/, em http://localhost:5173
pnpm dlx vercel dev   # opcional: o mesmo fluxo pelo ambiente da Vercel
```

O `pnpm dev` executa as functions de `api/` por um plugin do Vite (`scripts/vite-api-plugin.ts`). Não precisa de Vercel nem de login para isso. Para criar a playlist no YouTube, é preciso configurar o Client ID (abaixo).

## Variáveis de ambiente

| Variável | Onde é usada | Obrigatória | Descrição |
|---|---|---|---|
| `VITE_GOOGLE_CLIENT_ID` | Navegador | Para criar playlists | OAuth Client ID (Web) do Google Cloud |
| `LLM_API_KEY` | Functions | Não | Ainda não usada (desempate por LLM é a fase 7, opcional) |

Variáveis com prefixo `VITE_` vão para o bundle do navegador, então nunca coloque segredos nelas.

### Credenciais do Google

1. Crie um projeto no [Google Cloud Console](https://console.cloud.google.com/) e ative a **YouTube Data API v3**.
2. Configure a tela de consentimento OAuth como *External*, em modo *Testing*, e adicione seu e-mail como *test user*.
3. Crie um **OAuth Client ID** do tipo *Web application*:
   - Em *Authorized JavaScript origins*, adicione `http://localhost:5173`. Essa origem precisa ser exatamente esta, porque é a que o `pnpm dev` usa.
   - Se usar `vercel dev`, adicione também `http://localhost:3000`. Depois, adicione o domínio do deploy.
4. Copie o Client ID para o `.env.local`:
   ```env
   VITE_GOOGLE_CLIENT_ID=seu-client-id.apps.googleusercontent.com
   ```
5. **Reinicie o `pnpm dev`**. O Vite lê as variáveis `VITE_` só na inicialização.

Sem o Client ID, o app ainda busca e revisa as faixas, mas não cria a playlist.

## Scripts

| Comando | O que faz |
|---|---|
| `pnpm dev` | Front e functions de `api/` em http://localhost:5173 |
| `pnpm test` | Roda os testes unitários (Vitest) |
| `pnpm test <arquivo>` | Roda só os testes de um arquivo |
| `pnpm test:watch` | Testes em modo watch |
| `pnpm test:e2e` | Testes E2E com Playwright (Chrome do sistema; projetos desktop e mobile). Sobe o próprio servidor na porta 5174. Tudo simulado: nenhuma requisição sai da máquina |
| `pnpm typecheck` | Checagem de tipos |
| `pnpm lint` | ESLint |
| `pnpm build` | Typecheck e build de produção em `dist/` |
| `pnpm preview` | Serve o build localmente (sem as functions) |

## Limites

- **Spotify (embed):** a página de embed mostra no máximo **100 faixas**, sem paginação. Se a playlist tiver mais, o app avisa e as demais ficam de fora.
- **Cota da YouTube Data API:** 10.000 unidades por dia. Cada faixa inserida custa 50, então cabem cerca de **199 faixas por dia** (a criação da playlist também custa 50). As buscas no YouTube Music não usam cota. A cota zera à meia-noite, no horário do Pacífico.
- **Ritmo das buscas:** cerca de 1 busca por segundo.

### Bloqueio do YouTube Music

O YouTube Music **bloqueou (HTTP 403) a rede residencial do dono** depois de cerca de 100 buscas em rajada, em poucos minutos. Isso foi confirmado.

Para reduzir o risco, `api/_lib/polite-searcher.ts` faz três coisas: espaça as buscas (1 por segundo), guarda em memória o resultado das buscas já feitas e, depois de um bloqueio, pausa as buscas por 5 minutos. **A eficácia dessa mitigação ainda não foi verificada.**

Se o bloqueio acontecer:

- **Pare e espere.** A duração pode ser de minutos a horas.
- **Não fique tentando:** cada tentativa pode prolongar o bloqueio.
- Os resultados já encontrados permanecem na tela de revisão. Depois de esperar, use **Tentar de novo** para as faixas com erro.

## Estrutura

```
src/              frontend React
api/              Vercel Functions (arquivos com prefixo _ não viram rota)
shared/           tipos e lógica pura usados pelo front e pelas functions
scripts/          plugin do Vite que executa as functions no pnpm dev
e2e/              testes E2E simulados (Playwright)
tests/fixtures/   respostas HTTP salvas para os testes
docs/             planejamento e decisões
```

## Roadmap

- [x] Scaffold
- [x] Leitura de playlists do Spotify (embed; limite de 100 faixas)
- [x] Algoritmo de casamento de faixas
- [x] Busca no YouTube Music (com ritmo limitado; bloqueio confirmado)
- [x] Interface de revisão
- [x] Criação da playlist no YouTube (implementada; falta o teste real com o Client ID)
- [ ] Teste real de escrita no YouTube
- [ ] Confirmar a mitigação do bloqueio do YouTube Music
- [ ] Deploy na Vercel (inclui validar as functions e o YouTube Music a partir da Vercel)
- [ ] Desempate por LLM (opcional)

Arquitetura, regras de negócio e riscos estão em [docs/planejamento.md](docs/planejamento.md).

## Aviso

A leitura do Spotify (embed) e a busca no YouTube Music (`youtubei.js`) não são acessos oficiais: podem parar de funcionar sem aviso e devem ser usadas apenas em baixo volume.
