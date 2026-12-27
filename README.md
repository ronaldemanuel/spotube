# Spotube

Converte playlists do Spotify em playlists do YouTube, respeitando o artista e a versão de cada faixa (ao vivo, remix, acústico etc.). Projeto de uso pessoal.

> **Status:** MVP local funcionando, com a criação real de playlists no YouTube confirmada pelo dono em 27/12/2026. Exige um Client ID do Google (veja [Credenciais do Google](#credenciais-do-google)). A imagem Docker foi testada localmente; o [deploy no servidor](#deploy-com-docker) ainda não foi validado.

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
- Functions (Node) em `api/`, servidas em produção pelo Hono (`server/`)
- Vitest, Playwright e ESLint
- Deploy em container Docker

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
pnpm dev   # front + functions de api/, em http://localhost:5173
```

O `pnpm dev` executa as functions de `api/` por um plugin do Vite (`scripts/vite-api-plugin.ts`). Para criar a playlist no YouTube, é preciso configurar o Client ID (abaixo).

## Variáveis de ambiente

| Variável | Onde é usada | Obrigatória | Descrição |
|---|---|---|---|
| `VITE_GOOGLE_CLIENT_ID` | `pnpm dev` | Para criar playlists | OAuth Client ID (Web) do Google Cloud |
| `GOOGLE_CLIENT_ID` | Container | Para criar playlists | O mesmo Client ID, lido quando o container inicia |
| `BASIC_AUTH_USER` e `BASIC_AUTH_PASSWORD` | Container | Não | Ligam a senha do app; defina as duas ou nenhuma |
| `PORT` | Container | Não | Porta interna do servidor (padrão: 8080) |
| `LLM_API_KEY` | Functions | Não | Ainda não usada (desempate por LLM é a fase 7, opcional) |

Variáveis com prefixo `VITE_` vão para o bundle do navegador, então nunca coloque segredos nelas.

### Credenciais do Google

1. Crie um projeto no [Google Cloud Console](https://console.cloud.google.com/) e ative a **YouTube Data API v3**.
2. Configure a tela de consentimento OAuth como *External*, em modo *Testing*, e adicione seu e-mail como *test user*.
3. Crie um **OAuth Client ID** do tipo *Web application*:
   - Em *Authorized JavaScript origins*, adicione `http://localhost:5173`. Essa origem precisa ser exatamente esta, porque é a que o `pnpm dev` usa.
   - Para o servidor, adicione também o endereço HTTPS do [deploy](#deploy-com-docker).
4. Copie o Client ID para o `.env.local`:
   ```env
   VITE_GOOGLE_CLIENT_ID=seu-client-id.apps.googleusercontent.com
   ```
5. **Reinicie o `pnpm dev`**. O Vite lê as variáveis `VITE_` só na inicialização.

Sem o Client ID, o app ainda busca e revisa as faixas, mas não cria a playlist.

## Deploy com Docker

A imagem `ghcr.io/ronaldemanuel/spotube` (amd64 e arm64) traz o front e o servidor em um único container. O GitHub Actions a publica a cada push na `main`, depois dos testes. O mesmo processo serve para o CasaOS e para uma VPS.

**O endereço importa.** O Google só aceita login por HTTPS com domínio, ou por `localhost`. Abrindo por `http://IP:porta`, dá para buscar e revisar, mas não criar a playlist. Aqui o HTTPS vem do [Tailscale Serve](https://tailscale.com/kb/1312/serve): é gratuito, não exige domínio e só os seus dispositivos com Tailscale enxergam o app.

### 1. Liberar a imagem

O pacote pode começar privado no GHCR. Escolha uma opção:

- torná-lo público nas configurações do pacote no GitHub (a imagem não contém segredos nem configuração); ou
- rodar `docker login ghcr.io` no servidor, com um token que tenha a permissão `read:packages`.

### 2. Subir o container

**Por SSH (VPS ou CasaOS):** copie o `compose.yaml` para uma pasta do servidor e crie um `.env` ao lado dele:

```env
GOOGLE_CLIENT_ID=seu-client-id.apps.googleusercontent.com
```

```bash
docker compose up -d
curl http://127.0.0.1:8787/api/health   # {"ok":true}
```

**Pela tela do CasaOS:** importe o `compose.yaml` na instalação de app customizado e troque cada `${...}` pelo valor (ou deixe vazio), pois não há arquivo `.env` nesse caminho. A importação pela tela ainda não foi testada; se falhar, use SSH.

A porta 8787 só responde na própria máquina, de propósito: em uma VPS, portas publicadas pelo Docker ignoram o `ufw`.

### 3. HTTPS com Tailscale

1. Instale o Tailscale no servidor e nos aparelhos que vão abrir o app, todos na mesma conta.
2. No painel do Tailscale, em *DNS*, ative **MagicDNS** e **HTTPS Certificates**. O nome da máquina passa a constar em registros públicos de certificados.
3. No servidor:
   ```bash
   sudo tailscale serve --bg 8787
   tailscale serve status   # mostra o endereço https://<maquina>.<rede>.ts.net
   ```
4. No Google Cloud, adicione esse endereço, sem barra no final, em *Authorized JavaScript origins* do Client ID. A mudança pode demorar um pouco para valer.

Sem Tailscale, um túnel SSH também funciona no computador que o abrir: `ssh -L 8787:127.0.0.1:8787 usuario@servidor`, com `http://localhost:8787` cadastrado como origem.

### Senha (opcional)

Defina `BASIC_AUTH_USER` e `BASIC_AUTH_PASSWORD` para o navegador pedir usuário e senha. **Use sempre que o app ficar acessível pela internet**: sem isso, qualquer pessoa pode disparar buscas pelo seu IP e causar um [bloqueio do YouTube Music](#bloqueio-do-youtube-music). A senha só fica protegida no caminho se o acesso for por HTTPS.

### Atualizar

```bash
docker compose pull && docker compose up -d
```

### Limitações

- Rode **uma instância só**: o ritmo das buscas e o cache ficam na memória do processo.
- IPs de datacenter tendem a ser mais bloqueados pelo YouTube Music do que os residenciais. Por isso, prefira o home lab à VPS. Nenhum dos dois foi testado ainda.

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
| `pnpm build` | Typecheck e build de produção: front em `dist/`, servidor em `dist-server/` |
| `pnpm start` | Executa o build de produção em http://localhost:8080, como no container |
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
api/              functions (arquivos com prefixo _ não viram rota)
server/           servidor de produção: front + api/ em um só processo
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
- [x] Criação da playlist no YouTube
- [x] Teste real de escrita no YouTube
- [ ] Confirmar a mitigação do bloqueio do YouTube Music
- [x] Imagem Docker
- [ ] Deploy no home lab (inclui validar o login do Google pelo endereço do Tailscale)
- [ ] Desempate por LLM (opcional)

Arquitetura, regras de negócio e riscos estão em [docs/planejamento.md](docs/planejamento.md).

## Aviso

A leitura do Spotify (embed) e a busca no YouTube Music (`youtubei.js`) não são acessos oficiais: podem parar de funcionar sem aviso e devem ser usadas apenas em baixo volume.
