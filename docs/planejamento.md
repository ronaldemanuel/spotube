# Spotube — Planejamento

> Documento vivo de arquitetura, regras de negócio e roadmap.
> Pesquisa feita em dezembro de 2026; as APIs mudam com frequência, então confirme antes de implementar.

## 1. Objetivo e escopo

O usuário cola o link de uma playlist do Spotify. O app identifica cada faixa, encontra o vídeo
correspondente no YouTube (respeitando **artista** e **versão**: ao vivo, remix, acústico etc.),
mostra os casamentos para revisão e cria a playlist na conta do YouTube do usuário.

- **Público:** uso pessoal (o dono e poucos amigos). Não é um produto público.
- **Fora de escopo, por enquanto:** sincronizar playlists continuamente e o sentido inverso (YouTube → Spotify).

## 2. Decisões e motivos

| Tema | Decisão | Alternativa descartada | Motivo |
|---|---|---|---|
| Leitura do Spotify | Parse da página de **embed** (`open.spotify.com/embed/playlist/{id}`) | Web API oficial | Desde fev/2026 o Development Mode exige que o dono tenha Spotify **Premium** (o dono não tem), aceita só 5 usuários, e `GET /playlists/{id}/items` só devolve as faixas de playlists **próprias ou colaborativas** |
| Busca no YouTube | **YouTube Music** via `youtubei.js` (não oficial) | `search.list` da API oficial | `search.list` custa 100 unidades, o que dá cerca de 65 faixas por dia. O YT Music não gasta cota e devolve artista e duração, o que melhora o casamento |
| Ritmo das buscas no YT Music | No máximo 1 busca por segundo, cache em memória e pausa de 5 min após um bloqueio (`api/_lib/polite-searcher.ts`) | Buscar em rajada | Uma rajada de cerca de 100 buscas em poucos minutos levou a bloqueio HTTP 403 da rede residencial do dono. **Eficácia da mitigação ainda não verificada** |
| Versões `remaster` e `radio edit` | Marcas de versão com penalidade leve (−0,02) quando só um lado tem a marca; não contam como diferença de versão | Remover do título (regra antiga) ou tratar como versão diferente | São a mesma gravação, só masterizada de novo ou editada para rádio |
| Regravações e "Taylor's Version" | Contam como **versão** (`re_recorded`): diferença de versão, nota × 0,55 | Tratar como a mesma faixa | Uma regravação não é a gravação original |
| Vídeo de canal de terceiros | Se o artista aparece só no título do vídeo (não no nome do canal), a nota cai × 0,75 e o vídeo tende a ficar destacado na revisão | Aceitar sem destaque | Pode ser o vídeo certo; a revisão humana decide |
| Escrita no YouTube | YouTube Data API v3 oficial com OAuth 2.0 | Apenas chave de API | Chave de API não pode escrever na conta do usuário |
| Autenticação Google | Google Identity Services, *token model*, no navegador | Authorization Code com backend | Não exige segredo no servidor. O token dura cerca de 1h e não há refresh token; para uso pessoal, tudo bem |
| Frontend | Vite + React + TS (SPA) | Next.js | Sem SSR, SEO ou rotas complexas; o Next só acrescentaria complexidade |
| Backend | Functions (Node, API Web padrão) em `api/`, servidas em produção por um processo Hono (`server/`) que também entrega o front | Vercel Functions | Só é necessário para o que o navegador não faz por CORS (embed do Spotify e YT Music). Uma origem só, sem CORS |
| Deploy | Container Docker no home lab (CasaOS); a mesma imagem serve para uma VPS | Vercel; Node direto na VPS | Roda em máquina do dono, com IP residencial. Processo único e contínuo, então o limite de ritmo em memória vale para todas as buscas. Sem container, a instalação seria manual e não serviria para o CasaOS |
| Imagem | GitHub Actions publica no GHCR (amd64 e arm64) | Build no servidor | O servidor só baixa a imagem pronta, já testada |
| HTTPS | Tailscale Serve | Domínio próprio com Caddy, Cloudflare Tunnel | O Google só aceita login por HTTPS com domínio (ou `localhost`), nunca por `http://IP`. O Tailscale dá isso de graça, sem expor o app na internet |
| Client ID no container | Lido ao iniciar e colocado em uma meta do `index.html` | Embutir no build | A mesma imagem serve para qualquer configuração |
| Acesso ao app | Senha opcional (Basic Auth) por variável de ambiente | Sistema de login | Suficiente para uso pessoal; evita que terceiros gastem buscas pelo IP do dono se o app ficar público |
| LLM | **Opcional**, desligado por padrão, só para desempate. Ainda não implementada | LLM no fluxo principal | O casamento determinístico deve resolver a maioria das faixas. A LLM adiciona custo e latência |

## 3. Fluxo

```
[Link Spotify] → api/spotify/playlist → Track[]
              → (lotes de ~5) api/match → MatchResult[]
              → (se confidence < 0.6 e LLM habilitada; fase 7, não implementada) api/resolve
              → Tela de revisão (usuário ajusta)
              → Navegador: OAuth Google → playlists.insert → playlistItems.insert (sequencial)
```

1. **`api/spotify/playlist.ts`**: recebe `{ url }`.
   - Extrai o ID do link (aceita `open.spotify.com/playlist/{id}`, com ou sem `?si=`, e `spotify:playlist:{id}`).
   - Baixa o HTML do embed, faz o parse do JSON em `<script id="__NEXT_DATA__">` e devolve `Track[]`.
   - O parser fica isolado em `api/_lib/spotify-embed.ts`, coberto por teste com fixture.
   - O embed mostra no máximo 100 faixas (ver seção 8). Se a lista puder estar truncada, o app avisa.
   - Em caso de falha, retorna uma mensagem de erro clara (o formato do embed pode mudar).
2. **`api/match.ts`**: recebe um lote de 1 a 5 faixas e devolve `MatchResult[]`.
   - O frontend orquestra os lotes e mostra o progresso. Lotes pequenos evitam timeout das functions e rate limit.
   - A busca fica isolada em `api/_lib/ytmusic.ts`, protegida por `api/_lib/polite-searcher.ts` (ritmo, cache e pausa após bloqueio).
3. **`api/resolve.ts`** (fase 7, opcional, **ainda não implementado**): só rodaria com `LLM_API_KEY` definida **e** `confidence < 0.6`.
   - Enviaria a faixa original e os top 5 candidatos e exigiria resposta JSON `{ videoId: string | null, reason: string }`.
   - O `videoId` retornado precisaria estar na lista de candidatos; caso contrário, a resposta seria descartada.
4. **Tela de revisão** (`src/components/review/`): uma linha por faixa, com o vídeo escolhido, a confiança,
   a troca de candidato e a remoção da faixa. As faixas que precisam de atenção (confiança média ou baixa)
   ficam destacadas, e há o filtro *só duvidosas*. Faixas com erro podem ser refeitas com "Tentar de novo".
5. **Criação da playlist** (`src/lib/youtube.ts`, no navegador):
   - Login via GIS com o escopo `https://www.googleapis.com/auth/youtube`. O token é tratado como vencido 60 s antes do prazo (`src/lib/google-auth.ts`).
   - `playlists.insert`: nome e descrição editáveis, privacidade padrão **privada**.
   - `playlistItems.insert` **um por vez, em sequência**: em paralelo dá erro (409) e embaralha a ordem.
   - O progresso (`playlistId` e índice atual) fica salvo em `localStorage` para retomar depois (`src/lib/job-storage.ts`).

## 4. Regras de casamento (`shared/normalize.ts`, `shared/score.ts`, `shared/version.ts`, `shared/confidence.ts`)

**Busca**
- Query: `"{artista principal} {título limpo}"`.
- Preferir resultados do tipo **song** do YT Music (áudio oficial / Art Track); usar **video** como fallback.
- Ritmo: cerca de 1 busca por segundo, com cache e pausa após bloqueio (ver seção 2).

**Normalização**
- Minúsculas, sem acentos, espaços colapsados.
- Remover ruído de vídeo, entre parênteses ou colchetes: `(Official Video)`, `(Official Audio)`, `(Lyric Video)`, `[HD]`, `(Clipe Oficial)` e os demais termos da lista em `shared/normalize.ts`.
- Remover `feat.`/`ft.`/`featuring …` do título.
- `remaster` e `radio edit` **não são removidos**: viram marcas de versão (ver seção 2).
- Separar artistas múltiplos (`,`, `&`, ` x `, `feat.`).

**Score (0..1)**, em `shared/score.ts`:
- **Pesos:** título 0,44; artista 0,34; duração 0,19. Candidato do tipo *song* ganha +0,03.
- **Título:** similaridade Jaro-Winkler (`shared/similarity.ts`) entre o título limpo e o do candidato. Em vídeos "Artista - Música", o lado que não é o artista também é comparado. Título abaixo de 0,6 limita a nota a 0,55.
- **Artista:** o artista principal pesa mais (0,85 + 0,15 × proporção dos demais). Sem artista correspondente, a nota fica no máximo 0,55. Se o artista aparece só no título de um vídeo, a nota é × 0,75 (ver seção 2).
  - `- Topic` e `VEVO` são retirados do nome do canal só para comparar artistas. **Não há bônus por canal oficial.**
- **Duração:** até ±3 s, nota 1; de 3 s a 10 s, a nota cai de 1 para 0,6; de 10 s a 18 s, cai de 0,6 para 0,1. Quando a nota de duração fica abaixo de 0,1, a nota final é limitada a 0,75.
- **Consistência de versão:** os marcadores `live`/`ao vivo`, `remix`, `acoustic`/`acústico`, `sped up`, `slowed`, `instrumental`, `cover`, `karaoke`, `demo` e regravação (incluindo "Taylor's Version") precisam bater dos dois lados. Se não batem, a nota é × 0,55.
  - `remaster` e `radio edit` ficam fora dessa checagem. Se só um lado tem uma dessas marcas, a nota perde 0,02.
- **Candidatos:** top 5, sem `videoId` repetido. Em empate de nota, vence quem tem a duração mais próxima.

**Limiares** (`shared/confidence.ts`)
- `≥ 0.8` (alta): aceito automaticamente.
- `0.6–0.8` (média): aceito, mas destacado na revisão.
- `< 0.6` (baixa): vai para a LLM (fase 7, ainda não implementada) ou fica marcado para escolha manual.

Todo caso de casamento errado encontrado vira um teste em `shared/*.test.ts`.

## 5. Tipos de domínio (`shared/types.ts`)

```ts
type Track = {
  title: string;
  artists: string[];
  durationMs: number;
  spotifyUri?: string;
};

type Candidate = {
  videoId: string;
  title: string;
  artists: string[];
  durationMs?: number;
  kind: 'song' | 'video';
  thumbnailUrl?: string;
  score: number;
};

type MatchResult = {
  track: Track;
  best?: Candidate;
  confidence: number;          // 0..1
  candidates: Candidate[];     // top N, ordenados por score
  resolvedBy: 'score' | 'llm' | 'user';
};
```

## 6. Cotas e limites

**YouTube Data API v3**: 10.000 unidades por dia por projeto do Google Cloud.

| Operação | Custo |
|---|---|
| `playlists.insert` | 50 |
| `playlistItems.insert` | 50 / faixa |
| `search.list` | 100 (**não usar**) |

- Capacidade: (10.000 − 50) / 50 ≈ **199 faixas por dia**.
- A UI mostra a estimativa de unidades antes de criar a playlist.
- Em erro `quotaExceeded`: parar, salvar o progresso e orientar o usuário a continuar no dia seguinte (a cota zera à meia-noite, horário do Pacífico).

**Spotify (embed)**: sem cota formal, mas evitar volume alto e fazer uma requisição por playlist. **Limite confirmado: 100 faixas por playlist, sem paginação** (ver seção 8).

**YouTube Music (busca)**: sem cota, mas com bloqueio de rede observado (ver seção 8). Ritmo de cerca de 1 busca por segundo.

## 7. Setup de credenciais

**Google Cloud**
1. Criar um projeto e ativar a **YouTube Data API v3**.
2. Tela de consentimento OAuth: tipo *External*, status **Testing**; adicionar os e-mails dos usuários como *test users* (máx. 100). Dispensa a verificação do Google.
3. Criar credencial **OAuth Client ID → Web application** com as origens JavaScript `http://localhost:5173` (usada pelo `pnpm dev`) e o endereço HTTPS do servidor (`https://<maquina>.<rede>.ts.net`).
4. Colocar o Client ID em `.env.local` (`VITE_GOOGLE_CLIENT_ID`) e reiniciar o `pnpm dev`. No container, a variável é `GOOGLE_CLIENT_ID`.

**Spotify**: nenhuma credencial.

**Variáveis de ambiente**

| Variável | Onde | Obrigatória |
|---|---|---|
| `VITE_GOOGLE_CLIENT_ID` | Front no `pnpm dev` (público) | Sim, para criar playlists |
| `GOOGLE_CLIENT_ID` | Container (público) | Sim, para criar playlists |
| `BASIC_AUTH_USER`, `BASIC_AUTH_PASSWORD` | Container (segredo) | Não |
| `LLM_API_KEY` | Functions (segredo) | Não (ainda não usada) |

## 8. Riscos

| Risco | Mitigação |
|---|---|
| O formato do embed do Spotify muda | Parser isolado + teste com fixture; mensagem clara ao usuário |
| **Confirmado:** o embed limita a playlist a **100 faixas**, sem paginação | O app avisa que a playlist pode estar truncada (as 100 primeiras são usadas) em vez de truncar em silêncio |
| **Confirmado:** o YouTube Music bloqueou (HTTP 403) a rede residencial do dono, mesmo fora de datacenter, depois de cerca de 100 buscas em rajada em poucos minutos | Mitigação em `api/_lib/polite-searcher.ts`: 1 busca por segundo, cache em memória, pausa de 5 min após bloqueio. **Eficácia ainda não verificada.** Se bloquear: parar e esperar (de minutos a horas), sem ficar tentando; os resultados já encontrados permanecem na revisão e, depois, usar "Tentar de novo". Ainda não testado a partir de IPs de VPS, que tendem a ser mais bloqueados. Plano B: `search.list` com limite baixo, rodar no home lab ou localmente |
| Termos de uso (embed e `youtubei.js` não são acesso oficial) | Uso pessoal e com baixo volume; não escalar |
| O token do Google expira (~1h) no meio de uma playlist grande | O token é tratado como vencido 60 s antes e um novo é pedido no próximo uso (`src/lib/google-auth.ts`); se o navegador bloquear o popup, a criação pausa e "Reconectar" continua. Progresso salvo em `localStorage` |

## 9. Roadmap

- [x] **Fase 0 — Scaffold:** Vite + React + TS com pnpm, Vitest, ESLint, `tsconfig` strict, `.env.example`, `.gitignore`, `git init`.
- [x] **Fase 1 — Leitura do Spotify:** extração do ID, parser do embed, fixture e teste. Limite verificado: 100 faixas, sem paginação.
- [x] **Fase 2 — Casamento puro:** `normalize.ts` e `score.ts` com testes de casos reais (versões ao vivo, feat., remaster, títulos em PT).
- [x] **Fase 3 — `api/match`:** integração com o `youtubei.js` e proteção de ritmo.
- [x] **Fase 4 — UI:** entrada do link, progresso por lotes, tela de revisão.
- [x] **Fase 5 — YouTube:** login GIS, criação da playlist, inserção sequencial, retomada e estimativa de cota. Uso real confirmado pelo dono em 27/12/2026; os testes automatizados continuam simulados.
- [ ] **Fase 6 — Deploy:** imagem Docker, `compose.yaml` e publicação no GHCR prontos; container testado localmente em 27/12/2026, com uma leitura real do Spotify e uma busca real no YouTube Music. **Pendente:** instalar no servidor, configurar o Tailscale e a origem OAuth (passo a passo no `README.md`).
- [ ] **Fase 7 (opcional) — LLM:** `api/resolve` com saída JSON validada.

## 10. Questões em aberto

- ~~O embed do Spotify limita a quantidade de faixas? Dá para paginar?~~ **Respondida:** limita a 100 faixas e não tem paginação.
- A mitigação de ritmo (`polite-searcher`) evita o bloqueio do YouTube Music? Ainda não verificado.
- O login do Google funciona pelo endereço `.ts.net`? Pendente da fase 6.
- O `youtubei.js` funciona a partir do IP de uma VPS? Só importa se o app sair do home lab.
- Qual provedor e modelo de LLM usar, se a fase 7 for necessária?
- Aceitar também links de **álbum** do Spotify (o embed é parecido)?

## Fontes

- [Spotify — February 2026 Web API changes](https://developer.spotify.com/documentation/web-api/tutorials/february-2026-migration-guide)
- [Spotify — Web API quota updates (jul/2026)](https://developer.spotify.com/blog/2026-07-23-web-api-quota-updates)
- [TechCrunch — Spotify changes developer mode (fev/2026)](https://techcrunch.com/2026/02/06/spotify-changes-developer-mode-api-to-require-premium-accounts-limits-test-users/)
- [YouTube Data API — Quota costs](https://developers.google.com/youtube/v3/determine_quota_cost)
