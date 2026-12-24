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
| Escrita no YouTube | YouTube Data API v3 oficial com OAuth 2.0 | Apenas chave de API | Chave de API não pode escrever na conta do usuário |
| Autenticação Google | Google Identity Services, *token model*, no navegador | Authorization Code com backend | Não exige segredo no servidor. O token dura cerca de 1h e não há refresh token; para uso pessoal, tudo bem |
| Frontend | Vite + React + TS (SPA) | Next.js | Sem SSR, SEO ou rotas complexas; o Next só acrescentaria complexidade |
| Backend | Vercel Functions (Node) em `api/` | Servidor dedicado | Só é necessário para o que o navegador não faz por CORS (embed do Spotify e YT Music) |
| Deploy | Vercel Hobby (gratuito) | Cloudflare Pages, Netlify | Suporta Vite + `/api` sem configuração extra. Cloudflare é alternativa, mas a compatibilidade do `youtubei.js` com Workers não foi verificada |
| LLM | **Opcional**, desligado por padrão, só para desempate | LLM no fluxo principal | O casamento determinístico deve resolver a maioria das faixas. A LLM adiciona custo e latência |

## 3. Fluxo

```
[Link Spotify] → api/spotify/playlist → Track[]
              → (lotes de ~5) api/match → MatchResult[]
              → (se confidence < 0.6 e LLM habilitada) api/resolve
              → Tela de revisão (usuário ajusta)
              → Navegador: OAuth Google → playlists.insert → playlistItems.insert (sequencial)
```

1. **`api/spotify/playlist.ts`**: recebe `{ url }`.
   - Extrai o ID do link (aceita `open.spotify.com/playlist/{id}`, com ou sem `?si=`, e `spotify:playlist:{id}`).
   - Baixa o HTML do embed, faz o parse do JSON em `<script id="__NEXT_DATA__">` e devolve `Track[]`.
   - O parser fica isolado em `api/_lib/spotify-embed.ts`, coberto por teste com fixture.
   - Em caso de falha, retorna uma mensagem de erro clara (o formato do embed pode mudar).
2. **`api/match.ts`**: recebe um lote de cerca de 5 faixas e devolve `MatchResult[]`.
   - O frontend orquestra os lotes e mostra o progresso. Lotes pequenos evitam timeout das functions e rate limit.
   - A busca fica isolada em `api/_lib/ytmusic.ts`.
3. **`api/resolve.ts`** (opcional): só roda com `LLM_API_KEY` definida **e** `confidence < 0.6`.
   - Envia a faixa original e os top 5 candidatos e exige resposta JSON `{ videoId: string | null, reason: string }`.
   - O `videoId` retornado precisa estar na lista de candidatos; caso contrário, a resposta é descartada.
4. **Tela de revisão**: tabela com a faixa original, o vídeo escolhido (thumbnail e link), a
   confiança e um seletor para trocar de candidato ou remover a faixa. As faixas de baixa confiança
   ficam destacadas, e há filtro para mostrar só as duvidosas.
5. **Criação da playlist** (`src/lib/youtube.ts`, no navegador):
   - Login via GIS com o escopo `https://www.googleapis.com/auth/youtube`.
   - `playlists.insert`: nome e descrição editáveis, privacidade padrão **privada**.
   - `playlistItems.insert` **um por vez, em sequência**: em paralelo dá erro (409) e embaralha a ordem.
   - O progresso (`playlistId` e índice atual) fica salvo em `localStorage` para retomar depois.

## 4. Regras de casamento (`shared/normalize.ts`, `shared/score.ts`)

**Busca**
- Query: `"{artista principal} {título limpo}"`.
- Preferir resultados do tipo **song** do YT Music (áudio oficial / Art Track); usar **video** como fallback.

**Normalização**
- Minúsculas, sem acentos, espaços colapsados.
- Remover: `feat.`/`ft.`/`featuring …`, `- Remastered 2011`, `- Radio Edit` (registrando a versão), `(Official Video)`, `(Official Audio)`, `(Lyric Video)`, `[HD]`, `(Clipe Oficial)`.
- Separar artistas múltiplos (`,`, `&`, `x`, `feat.`).

**Score (0..1)**, combinando:
- Similaridade do título normalizado (ex.: Jaro-Winkler ou similaridade por tokens).
- Artista presente entre os artistas do candidato (principal pesa mais).
- Diferença de duração: até ±3s é forte, até 10s é aceitável e acima de 10s penaliza.
- **Consistência de versão:** os marcadores `live`/`ao vivo`, `remix`, `acoustic`/`acústico`,
  `remaster`, `sped up`, `slowed`, `instrumental`, `cover` e `karaoke` precisam bater dos dois
  lados. Se um lado tem e o outro não, a penalidade é forte.
- Bônus para resultado do tipo *song* e para canal oficial / "- Topic".

**Limiares**
- `≥ 0.8`: aceito automaticamente.
- `0.6–0.8`: aceito, mas destacado na revisão.
- `< 0.6`: vai para a LLM (se habilitada) ou fica marcado para escolha manual.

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

**Spotify (embed)**: sem cota formal, mas evitar volume alto e fazer uma requisição por playlist.

## 7. Setup de credenciais

**Google Cloud**
1. Criar um projeto e ativar a **YouTube Data API v3**.
2. Tela de consentimento OAuth: tipo *External*, status **Testing**; adicionar os e-mails dos usuários como *test users* (máx. 100). Dispensa a verificação do Google.
3. Criar credencial **OAuth Client ID → Web application** com as origens JavaScript `http://localhost:5173`, `http://localhost:3000` (vercel dev) e o domínio da Vercel.

**Spotify**: nenhuma credencial.

**Variáveis de ambiente**

| Variável | Onde | Obrigatória |
|---|---|---|
| `VITE_GOOGLE_CLIENT_ID` | Front (público) | Sim |
| `LLM_API_KEY` | Functions (segredo) | Não |

## 8. Riscos

| Risco | Mitigação |
|---|---|
| O formato do embed do Spotify muda | Parser isolado + teste com fixture; mensagem clara ao usuário |
| O embed pode limitar a quantidade de faixas (~100?) | Verificar na fase 1. Se limitar, avisar na UI em vez de truncar em silêncio; investigar paginação |
| O YouTube bloqueia requisições de IPs de datacenter (Vercel), com "confirm you're not a bot" | Testar cedo (fase 3). Plano B: `search.list` com limite baixo, rodar o match localmente ou outro provedor |
| Termos de uso (embed e `youtubei.js` não são acesso oficial) | Uso pessoal e com baixo volume; não escalar |
| O token do Google expira (~1h) no meio de uma playlist grande | Retomada via `localStorage`; pedir novo token automaticamente |

## 9. Roadmap

- [x] **Fase 0 — Scaffold:** Vite + React + TS com pnpm, Vitest, ESLint, `tsconfig` strict, `vercel.json`, `.env.example`, `.gitignore`, `git init`.
- [ ] **Fase 1 — Leitura do Spotify:** extração do ID, parser do embed, fixture e teste. Verificar o limite de faixas.
- [ ] **Fase 2 — Casamento puro:** `normalize.ts` e `score.ts` com testes de casos reais (versões ao vivo, feat., remaster, títulos em PT).
- [ ] **Fase 3 — `api/match`:** integração com o `youtubei.js`. Validar se funciona em deploy na Vercel.
- [ ] **Fase 4 — UI:** entrada do link, progresso por lotes, tela de revisão.
- [ ] **Fase 5 — YouTube:** login GIS, criação da playlist, inserção sequencial, retomada e estimativa de cota.
- [ ] **Fase 6 — Deploy:** Vercel + variáveis de ambiente + origens OAuth.
- [ ] **Fase 7 (opcional) — LLM:** `api/resolve` com saída JSON validada.

## 10. Questões em aberto

- O embed do Spotify limita a quantidade de faixas? Dá para paginar?
- O `youtubei.js` funciona a partir dos IPs da Vercel?
- Qual provedor e modelo de LLM usar, se a fase 7 for necessária?
- Aceitar também links de **álbum** do Spotify (o embed é parecido)?

## Fontes

- [Spotify — February 2026 Web API changes](https://developer.spotify.com/documentation/web-api/tutorials/february-2026-migration-guide)
- [Spotify — Web API quota updates (jul/2026)](https://developer.spotify.com/blog/2026-07-23-web-api-quota-updates)
- [TechCrunch — Spotify changes developer mode (fev/2026)](https://techcrunch.com/2026/02/06/spotify-changes-developer-mode-api-to-require-premium-accounts-limits-test-users/)
- [YouTube Data API — Quota costs](https://developers.google.com/youtube/v3/determine_quota_cost)
