# ADR-007 — Adjacência marítima Egito ↔ França

- **Status:** Aceito
- **Data:** 2026-12-29

## Contexto
Durante revisão das rotas de ataque à distância (marítimas) pelo dono do projeto, foi solicitada uma ligação direta entre **Egito** e **França**, desenhada com linha tracejada no mapa 3D e 2D assim como as demais travessias pelo Mediterrâneo.

## Decisão
Adicionar a aresta simétrica **`egito ↔ franca`** em `src/domain/board/classic-board.ts` (totalizando **42 territórios e 84 arestas simétricas**) e registrar todas as **24 rotas marítimas canônicas** explicitamente em `tools/geo/build-geo.ts` para renderização consistente em 3D e 2D.

## Alternativas consideradas
- Manter apenas `franca ↔ argelia` e `polonia ↔ egito`: descartado por decisão explícita do dono do projeto.

## Consequências
- **Positivas:** o Mediterrâneo passa a ter uma ponte estratégica clara entre França e Egito, e todas as 24 rotas marítimas são exibidas fielmente sem depender de heurística automática de contato por bbox.
- **Impacto:** `classic-board.ts`, `board.test.ts`, `tools/geo/build-geo.ts`, `docs/02-mapa-e-territorios.md` e assets `public/geo/board.meta.json` atualizados.

