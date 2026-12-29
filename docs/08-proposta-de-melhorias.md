# 08 — Proposta de Melhorias e Roadmap

> **Proposta.** Roadmap priorizado para evoluir o protótipo atual em um jogo sólido para **amigos jogarem online, cada um em sua casa**, com foco em regras fiéis, estabilidade de rede e mapa 3D com contornos oficiais.
> Ordem de prioridade (de [`../AGENTS.md`](../AGENTS.md)): **(1) regras corretas → (2) partida online estável → (3) mapa 3D bonito com contornos reais → (4) UX/efeitos**.

---

## 1. Visão em Marcos (M0 → M5)

### M0 — Fundação Modular e Qualidade
- **Objetivo:** sair do arquivo único de 2.486 linhas sem perder o protótipo funcionando como referência.
- **Ações:**
  - Configurar projeto com **TypeScript estrito**, **Vite**, **Vitest**, **fast-check**, **Playwright**, **ESLint** (`eslint-plugin-boundaries`) e **Prettier** via `pnpm` (ver [ADR-002](adr/ADR-002-stack-typescript-vite-vitest.md)).
  - Remover Tailwind CDN e scripts externos sem build; empacotar CSS/JS localmente.
  - Mover `war_jogo_de_estrat_gia_t_tico.html` para `legacy/` (somente hotfix crítico).
  - Criar pipeline local/CI: `typecheck` + `lint` + `test`.

### M1 — Domínio Puro e Fidelidade às Regras
- **Objetivo:** todas as regras `RN-xx` implementadas de forma pura, imutável e testada.
- **Ações:**
  - Criar `src/domain/board/classic-board.ts` com os 42 territórios, 82 arestas simétricas e figuras de carta canônicas (remove simetrização em runtime e resolve `DIV-10`).
  - Implementar `applyCommand(state, command, rng)` + eventos de domínio + `RuleViolation` com `RN-xx`.
  - Corrigir todas as divergências `DIV-01` a `DIV-10` (lista completa na §2) e as falhas de validação de domínio `SEC-03` (inteiros positivos limitados ao pool) e `SEC-06` (troca de cartas por **ID único da carta**, nunca por índice).
  - Injetar `RngPort` (`CryptoRng` em produção, `SeededRng` em testes/replays).
  - Cobrir **≥ 90%** do domínio com testes unitários citando `RN-xx` + testes de propriedade `fast-check` para invariantes `RN-06`.

### M2 — Multiplayer Online Estável (Amigos em Casa)
- **Objetivo:** partidas de 1–3 horas que não travam, não vazam segredos e sobrevivem a quedas/refresh.
- **Ações:**
  - Unificar modo online e modo local usando o mesmo `Authority` + `TransportPort` (loopback em memória para local).
  - Implementar envelope versionado (`PROTOCOL_VERSION`) e validação por schema (`zod`/`valibot`) em todas as mensagens (`SEC-04`).
  - Resolver identidade do ator pela conexão autenticada via **`sessionToken` de 128 bits** armazenado no `localStorage`, ignorando `playerId` do payload (`SEC-01`, `RN-72`).
  - Escapar todo texto de usuário / usar `textContent` em nomes, chat e log (`SEC-02`).
  - **Reconexão e retomada:** autosave no host após cada comando aceito + tela "Retomar partida" + reconexão transparente dos clientes (`BUG-03`), e aviso claro quando o host sai (`BUG-04`).
  - **Partida nunca trava:** heartbeat 5 s / timeout 15 s + bot **`caretaker`** após `disconnectGraceSec` (`BUG-02`, `RN-70`).
  - Corrigir bot travando com 6+ cartas (loop até `< 5` + watchdog de segurança, `BUG-01`) e melhorar remanejamento para aproximar da fronteira (`BUG-10`).
  - **Conectividade real no Brasil (CGNAT/NAT simétrico):** configurar servidores **TURN** nos `iceServers` do WebRTC (`BUG-13`).
  - **Deploy estático na Vercel (HTTPS automático):** configurar `vercel.json` (rewrite SPA + cache imutável de `/assets/` e `/geo/`) para que links `?room=XXXXXX` e `navigator.clipboard` funcionem para todos (`BUG-11`, `BUG-12`).
  - **Credenciais TURN efêmeras:** rota serverless opcional `/api/turn-credentials` na Vercel para emitir credenciais TURN sem expor segredos no frontend.
  - **Evolução opcional (médio prazo — [ADR-005](adr/ADR-005-multiplayer-autoritativo-e-evolucao-servidor.md)):** criar adaptador `ws-transport` + servidor autoritativo stateful externo (**PartyKit / Cloudflare Durable Objects / Fly.io**) mantendo o frontend na Vercel. Vantagens: host pode fechar o navegador sem derrubar os amigos, zero problemas de NAT/TURN, segredos e RNG 100% fora do navegador de qualquer jogador.

### M3 — Mapa 3D com Contornos Oficiais do Mapa-Múndi
- **Objetivo:** entregar a experiência visual central pedida — continentes em relevo 3D com contornos reais.
- **Ações:**
  - Implementar `tools/geo/` usando **Natural Earth `50m`** (`admin_0` + `admin_1`) com TopoJSON/dissolve, projeção Natural Earth/Robinson, simplificação Visvalingam-Whyatt e âncoras via `polylabel` ([`09-mapa-3d.md`](09-mapa-3d.md)).
  - Adicionar script `pnpm geo:verify` garantindo 42 IDs, integridade geométrica e geração automática das rotas marítimas (incluindo `wrap` Alasca ↔ Vladivostok).
  - Construir `src/presentation/map3d/` em Three.js implementando `MapRendererPort`: extrusão 3D com chanfro, contornos destacados por continente, oceano tático com shader de profundidade, arcos Bézier marítimos, `InstancedMesh` para tropas, render sob demanda e `OrbitControls` limitado (resolve `BUG-07` com pan+zoom fluidos).
  - Construir `src/presentation/map2d/` (SVG) consumindo o **mesmo** `assets/geo/board.geo.json` como fallback automático e opção "Modo Leve".
  - Carregamento *lazy* de Three.js e geodados para manter o lobby leve.

### M4 — UX de Mesa Online entre Amigos & Efeitos
- **Objetivo:** deixar a sessão online tão prazerosa quanto jogar na mesa da sala com a galera.
- **Ações:**
  - **Combate visível para todos:** defensor e espectadores veem em tempo real a animação dos dados (não só o atacante, `BUG-05`).
  - **Ataque Rápido transparente:** mostrar resumo/histórico de cada rolagem do blitz e permitir parada opcional por limite de tropas (`BUG-06`, `RN-36`).
  - **Avisos de vez para quem está em outra aba/Discord:** som discreto configurável, título da aba piscando (`"Sua vez! — WAR Tático"`) e Web Notification opcional.
  - **Qualidade de vida:** desfazer posicionamento de reforço antes de avançar de fase (`RN-16`), indicador visual de **chat não lido** (`BUG-08`), `navigator.clipboard.writeText` com fallback limpo (`BUG-12`), e atualização incremental de UI sem reconstruir listas/log/chat inteiros (`BUG-09`).
  - **Visualização tática:** indicador de progresso de continentes (ex.: "América do Sul: 3/4"), destaque de rotas/fronteiras ao passar o mouse, e resumo claro dos pools de reforço (`Livre` vs. `Bônus de continente`, `RN-15`).
  - **Fim de partida rico:** estatísticas (batalhas vencidas, territórios conquistados, maior sequência de vitórias nos dados, cartas trocadas), revelação dos objetivos (`RN-56`) e exportação/replay da partida via log de eventos + seed.

### M5 — Polimento, IA Avançada e Recursos Extras
- **Objetivo:** longevidade e acessibilidade.
- **Ações:**
  - Bots `easy` / `normal` / `hard` orientados ao próprio objetivo com tabela pré-calculada de probabilidades de dados ([`06-bots.md`](06-bots.md)).
  - Timer de turno opcional configurável na sala (`RN-71`).
  - Modo espectador (para amigo que chegou depois ou foi eliminado).
  - **Acessibilidade / daltônicos:** além das 6 cores oficiais, exibir símbolo/padrão distinto por exército nas fichas e legenda.
  - Configuração clara de `GameRules` (`RN-61`) no lobby com presets ("Oficial Grow" vs. "Rápida").

---

## 2. Matriz de Rastreabilidade (Legado → Marco)

Referência completa dos IDs em [`07-estado-atual.md`](07-estado-atual.md):

| ID | Descrição resumida | Marco |
|----|--------------------|:-----:|
| `DIV-01` | Cor *roxo* no lugar de *branco* (`RN-02`) | M1 |
| `DIV-02` | Ordem de jogo sem sorteio (`RN-04`) | M1 |
| `DIV-03` | Ataque/remanejamento liberados na rodada 1 (`RN-11`) | M1 |
| `DIV-04` | Bônus de continente somado ao pool livre (`RN-14/15`) | M1 |
| `DIV-05` | Cartas trocadas voltam ao topo do baralho (`RN-27`) | M1 |
| `DIV-06` | Ocupação permite mover até `origem − 1` (`RN-34`) | M1 |
| `DIV-07` | Objetivos "Destruir" só para cores em jogo / cor roxa (`RN-50/52`) | M1 |
| `DIV-08` | Vitória verificada para todos fora da vez (`RN-51`) | M1 |
| `DIV-09` | Conversão de objetivo "Destruir" não persistida (`RN-52`) | M1 |
| `DIV-10` | Figura da carta atribuída por `i % 3` (`RN-20`) | M1 |
| `SEC-01` | Host confia em `msg.playerId` do payload | M2 |
| `SEC-02` | XSS via `innerHTML` em nomes, chat e log | M2 |
| `SEC-03` | `place_troop` aceita negativo/fracionário | M1 |
| `SEC-04` | Mensagens sem validação de schema | M2 |
| `SEC-05` | `Math.random()` nos dados / host vê tudo | M1 (RNG) / M2+ (servidor) |
| `SEC-06` | Troca de cartas por índices da mão | M1 |
| `BUG-01` | Bot trava com ≥ 6 cartas | M2 |
| `BUG-02` | Vez de desconectado trava a partida | M2 |
| `BUG-03` | Refresh do host/cliente perde partida/assento | M2 |
| `BUG-04` | Host sair derruba todos sem aviso | M2 |
| `BUG-05` | Defensor/espectadores não veem dados | M4 |
| `BUG-06` | Ataque rápido só mostra última rolagem | M4 |
| `BUG-07` | Zoom sem pan corta bordas do mapa | M3 |
| `BUG-08` | Badge de chat não lido não atualiza | M4 |
| `BUG-09` | `renderGame` recria tudo com `innerHTML` | M4 |
| `BUG-10` | Remanejamento do bot move para `adj[0]` | M2 |
| `BUG-11` | Link de convite quebrado em `file://` | M2 |
| `BUG-12` | Uso de `document.execCommand('copy')` | M2 / M4 |
| `BUG-13` | Falta de servidor TURN (CGNAT) | M2 |

---

## 3. Decisões do Dono do Projeto

### Já decididas ✅
1. **Remanejamento (`RN-40`/`RN-41`)**: configurável pelo criador da sala (`fortifyMode: 'connectedPath' | 'adjacentOnce'`), com padrão **`'connectedPath'`** (mover entre quaisquer territórios próprios conectados por caminho contínuo).
2. **Tropas ocupadas podem remanejar (`RN-41`)**: padrão **`true`**, configurável em `occupiedArmiesCanFortify`.
3. **Remanejamento na 1ª rodada (`RN-11`)** e **cartas do eliminado (`RN-28`)**: padrões `firstRoundNoFortify: true` e `conquerorTakesCards: true` (configuráveis em `GameRules`).
4. **Figuras das cartas (`RN-20`)**: **aleatórias por partida** via `RngPort`, mantendo equilíbrio exato (14 ▲, 14 ■, 14 ● + 2 coringas).
5. **Stack (ADR-002)**: **Aceito** — `TypeScript + Vite + Vitest + fast-check + Playwright + pnpm`.
6. **Mapa 3D (ADR-003)**: **Aceito** — `Three.js` em mesa tática 3D com `Natural Earth 50m` + fallback 2D SVG.
7. **Estilo visual do mapa 3D**: **Estilo misto entre tabuleiro e militar** (moldura madeira escura/latão, oceano azul-petróleo com grade náutica, continentes acetinados em relevo e fichas militares).
8. **Hospedagem e multiplayer (ADR-005)**: **Vercel** (SPA + `/api/turn-credentials` opcional + WebRTC/TURN + reconexão por token; servidor WS externo opcional no futuro).

### Pendentes (não bloqueiam M0/M1)
- Confirmar no tabuleiro físico se alguma das 4 arestas listadas em [`02-mapa-e-territorios.md`](02-mapa-e-territorios.md) §3 (`groenlandia–ottawa`, `alemanha–moscou`, `polonia–egito`, `franca–polonia`) deve mudar (exigiria ADR).

