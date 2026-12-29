# ADR-006 — Adjacência Congo ↔ Egito e remanejamento apenas entre adjacentes

- **Status:** Aceito
- **Data:** 2026-12-29

## Contexto
Durante testes com jogadores reais, duas regras do jogo foram revisadas pelo dono do projeto:
1. O território **Congo** precisava conseguir atacar e interagir diretamente com o **Egito**.
2. A fase de remanejamento deveria seguir o modelo clássico mais simples e tático: tropas só podem ser remanejadas para territórios **diretamente adjacentes** pertencentes ao mesmo jogador (eliminando o modo `connectedPath`).

## Decisão
1. Adicionar a aresta simétrica **`congo ↔ egito`** no grafo canônico (`src/domain/board/classic-board.ts`), totalizando **42 territórios e 83 arestas simétricas**.
2. Restringir `FortifyMode` exclusivamente para `'adjacentOnce'` em `src/domain/model/rules.ts`, `src/domain/rules/fortify.ts`, `src/domain/commands/fortify.ts`, bots (`src/application/bots/strategies.ts`), protocolo (`src/application/protocol/schemas.ts`) e UI.

## Alternativas consideradas
- Manter `fortifyMode` selecionável entre `connectedPath` e `adjacentOnce`: descartado por decisão explícita do dono do projeto para simplificar o fluxo e reforçar posicionamento de fronteira.
- Manter Congo isolado do Egito (ligado apenas por Argélia e Sudão): descartado conforme feedback direto de gameplay.

## Consequências
- **Positivas:** regras mais previsíveis para jogadores de WAR de tabuleiro, IA e validação de domínio mais simples (sem BFS para remanejamento), e fluxo africano alinhado à expectativa do grupo.
- **Impacto:** testes de domínio (`board.test.ts`, `fortify.test.ts`, `setup.test.ts`, `edge-cases.test.ts`), bots (`bots.test.ts`) e `map-view-builder.test.ts` atualizados para refletir as 83 arestas e o remanejamento adjacente.

