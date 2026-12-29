# 07 — Estado Atual (Legado) e Diagnóstico

> **Diagnóstico.** Retrato do protótipo em `legacy/war_jogo_de_estrat_gia_t_tico.html` (≈ 2.480 linhas, arquivo único).
> O legado **não é referência de regra**: use `01-regras-de-negocio.md`. Números de linha válidos na data desta análise.

## 1. O que já está bom (preservar a ideia)

- **Host autoritativo** já existe: clientes enviam ações, o host executa e retransmite.
- **Projeção por jogador** (`buildPlayerViewState`) esconde cartas e objetivos alheios.
- Regras principais corretas: reforço `max(3, ⌊n/2⌋)`, bônus de continente, dados 3×3 com empate da defesa,
  progressão de trocas 4…15, +5; coringas; troca obrigatória com 5; carta por conquista; 14 tipos de objetivo.
- UX base agradável: lobby com código e link de convite, chat, log, ataque rápido, sons por Web Audio, modo local com bots.

## 2. Mapa do arquivo

| Linhas | Conteúdo |
|--------|----------|
| 8–13 | Dependências via CDN: Tailwind CDN, PeerJS 1.5.4 (unpkg, sem SRI), Google Fonts |
| 15–166 | CSS (tema, animações de território e dados) |
| 171–413 | HTML do lobby (menu, criar sala, entrar, sala de espera, modo local) |
| 415–589 | HTML da tela de jogo (HUD, mapa SVG `viewBox 1200×620`, painel lateral, log/chat) |
| 591–846 | HTML dos modais (combate, remanejamento, cartas, objetivo, regras, vitória, toast, confirmação) |
| 849–910 | Sons (Web Audio) |
| 912–1016 | **Dados do tabuleiro**: `CONTINENTS`, `ARMY_COLORS`, `TERRITORIES` (polígonos de 4–5 pontos, não geográficos), simetrização em runtime, `SEA_ROUTES` |
| 1018–1051 | **Estado global mutável** (`mode`, `isHost`, `peer`, `fullGameState`, `gameState`, seleção de UI…) |
| 1053–1111 | Utilitários (toast, modais, clipboard, `shuffle` com `Math.random`, código de sala) |
| 1113–1180 | Lobby UI |
| 1182–1489 | **Rede PeerJS** (criar/entrar, mensagens host/cliente, broadcast, projeção, sala de espera, bots online) |
| 1491–1599 | Setup: objetivos, baralho, estado inicial, início local |
| 1601–1881 | **Motor de regras** (`calculateReinforcements`, trocas, `checkVictory`, `sendAction`, `executeGameAction` com todos os tipos de ação) |
| 1883–2125 | Renderização (SVG, zoom por CSS, tooltip, `renderGame` recria HUD/listas/log/chat a cada atualização) |
| 2127–2368 | Interações (clique em território, combate, remanejamento, cartas, objetivo) |
| 2370–2450 | Bots |
| 2452–2483 | Saída e `window.onload` (lê `?room=` do link de convite) |

## 3. Divergências de regra (`DIV-xx`)

| ID | Regra | Comportamento atual | Onde |
|----|-------|---------------------|------|
| DIV-01 | RN-02 | Cor *roxo* no lugar de *branco* | [L922–929](../legacy/war_jogo_de_estrat_gia_t_tico.html#L922-L929) |
| DIV-02 | RN-04 | Primeiro jogador é sempre o primeiro da lista (sem sorteio de ordem) | [L1561](../legacy/war_jogo_de_estrat_gia_t_tico.html#L1561) |
| DIV-03 | RN-11 | Ataque e remanejamento permitidos já na primeira rodada | [L1750](../legacy/war_jogo_de_estrat_gia_t_tico.html#L1750) |
| DIV-04 | RN-14/15 | Bônus de continente somado ao total livre (pode ser posto em qualquer lugar) | [L1602–1612](../legacy/war_jogo_de_estrat_gia_t_tico.html#L1602-L1612) |
| DIV-05 | RN-27 | Cartas trocadas voltam ao **topo** do baralho (`push` + `pop`): a próxima carta comprada é uma recém-trocada | [L1743](../legacy/war_jogo_de_estrat_gia_t_tico.html#L1743), [L1857](../legacy/war_jogo_de_estrat_gia_t_tico.html#L1857) |
| DIV-06 | RN-34 | Ocupação permite mover até `origem − 1` (oficial: até os dados usados, ≤ 3) | [L1798](../legacy/war_jogo_de_estrat_gia_t_tico.html#L1798) |
| DIV-07 | RN-50/52 | Objetivos "Destruir" só para cores presentes; cor *roxo* | [L1492–1521](../legacy/war_jogo_de_estrat_gia_t_tico.html#L1492-L1521) |
| DIV-08 | RN-51 | Vitória verificada para **todos** os jogadores após cada ação (pode dar vitória fora da vez) | [L1644](../legacy/war_jogo_de_estrat_gia_t_tico.html#L1644) |
| DIV-09 | RN-52 | Conversão do objetivo "Destruir" para 24 territórios não é registrada; checada ad hoc | [L1670–1680](../legacy/war_jogo_de_estrat_gia_t_tico.html#L1670-L1680) |
| DIV-10 | RN-20 | Figura das cartas atribuída por `i % 3` fixo, sem sorteio equilibrado via `RngPort` | [L1523–1533](../legacy/war_jogo_de_estrat_gia_t_tico.html#L1523-L1533) |

## 4. Falhas de segurança (`SEC-xx`)

| ID | Problema | Impacto | Onde |
|----|----------|---------|------|
| SEC-01 | Host usa `msg.playerId` do payload como ator | Qualquer cliente pode jogar **como outro jogador** (inclusive na vez dele) e falar no chat em nome de outro | [L1327](../legacy/war_jogo_de_estrat_gia_t_tico.html#L1327) |
| SEC-02 | Nomes, chat e log inseridos com `innerHTML` | **XSS entre jogadores**: um nome como `<img src=x onerror=...>` executa script em todos | [L1156](../legacy/war_jogo_de_estrat_gia_t_tico.html#L1156), [L1421](../legacy/war_jogo_de_estrat_gia_t_tico.html#L1421), [L2084](../legacy/war_jogo_de_estrat_gia_t_tico.html#L2084), [L2097](../legacy/war_jogo_de_estrat_gia_t_tico.html#L2097), [L2104](../legacy/war_jogo_de_estrat_gia_t_tico.html#L2104), [L2119](../legacy/war_jogo_de_estrat_gia_t_tico.html#L2119) |
| SEC-03 | `place_troop` aceita `amount` negativo/fracionário | Cliente pode **gerar reforços infinitos** e deixar território com exércitos negativos | [L1719](../legacy/war_jogo_de_estrat_gia_t_tico.html#L1719) |
| SEC-04 | Mensagens sem validação de schema (`msg.name.slice` etc.) | Mensagem malformada derruba o host | [L1296–1329](../legacy/war_jogo_de_estrat_gia_t_tico.html#L1296-L1329) |
| SEC-05 | Dados com `Math.random`; host guarda estado completo | Host pode prever/manipular dados e ver segredos | [L1092–1099](../legacy/war_jogo_de_estrat_gia_t_tico.html#L1092-L1099), [L1764–1765](../legacy/war_jogo_de_estrat_gia_t_tico.html#L1764-L1765) |
| SEC-06 | Troca de cartas por **índices** da mão | Condição de corrida se a mão mudar entre seleção e envio | [L1728–1748](../legacy/war_jogo_de_estrat_gia_t_tico.html#L1728-L1748) |

## 5. Bugs funcionais (`BUG-xx`)

| ID | Problema | Onde |
|----|----------|------|
| BUG-01 | **Bot trava a partida** quando tem ≥ 6 cartas (ex.: herdou cartas de eliminado): troca só uma vez, continua com ≥ 5, `place_troop` e `end_phase` são rejeitados e nada reagenda o bot | [L2386–2408](../legacy/war_jogo_de_estrat_gia_t_tico.html#L2386-L2408) |
| BUG-02 | Vez de jogador **desconectado** trava a partida para sempre | [L1278–1294](../legacy/war_jogo_de_estrat_gia_t_tico.html#L1278-L1294) |
| BUG-03 | Refresh do **host** encerra a partida (sem persistência); refresh de **cliente** perde o assento (peer id novo) | [L1190–1276](../legacy/war_jogo_de_estrat_gia_t_tico.html#L1190-L1276) |
| BUG-04 | Sair da partida como host derruba todos sem aviso | `exitToLobby` [L2457](../legacy/war_jogo_de_estrat_gia_t_tico.html#L2457) |
| BUG-05 | Defensor e demais jogadores não veem os dados do combate (só o atacante com modal aberto) | `updateCombatResultUI` [L2256](../legacy/war_jogo_de_estrat_gia_t_tico.html#L2256) |
| BUG-06 | Ataque rápido mostra apenas a última rolagem | [L1761–1771](../legacy/war_jogo_de_estrat_gia_t_tico.html#L1761-L1771) |
| BUG-07 | Zoom por `transform: scale` sem *pan*: com zoom, bordas do mapa ficam inacessíveis | `zoomMap` |
| BUG-08 | Indicador de chat não lido nunca é aceso (`chat-unread-dot` não é atualizado) | `renderGame` |
| BUG-09 | `renderGame` recria todo o HUD, listas, log e chat via `innerHTML` a cada ação (custo e perda de scroll/seleção) | [L1999–2125](../legacy/war_jogo_de_estrat_gia_t_tico.html#L1999-L2125) |
| BUG-10 | Remanejamento do bot move para `adj[0]` mesmo que seja outro território interno (inútil) | [L2437–2449](../legacy/war_jogo_de_estrat_gia_t_tico.html#L2437-L2449) |
| BUG-11 | Link de convite só funciona se o arquivo estiver **hospedado** (aberto via `file://` gera link inválido) | `copyInviteLink` |
| BUG-12 | `document.execCommand('copy')` (obsoleto) | [L1072–1086](../legacy/war_jogo_de_estrat_gia_t_tico.html#L1072-L1086) |
| BUG-13 | Sem servidor TURN: amigos atrás de CGNAT/NAT simétrico podem não conseguir conectar | `new Peer(...)` |

## 6. Dívida técnica estrutural

- Arquivo único misturando HTML, CSS, dados, regras, rede, UI e bots; ~30 variáveis globais mutáveis.
- Motor de regras acoplado a efeitos (`addLog`, `broadcastGameState`, `checkBotTurn` chamados dentro das regras).
- Dois caminhos de execução (local vs. online) espalhados por `if (mode === 'local')`.
- Mapa com polígonos retangulares desenhados à mão (não geográficos), coordenadas acopladas aos dados de regra.
- Nenhum teste automatizado; nenhuma ferramenta de build/lint/typecheck.
- Dependências por CDN sem versão fixada/SRI (Tailwind CDN não é recomendado para produção).

