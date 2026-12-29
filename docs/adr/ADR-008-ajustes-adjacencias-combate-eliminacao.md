# ADR-008 — Ajustes de adjacências, bônus primeiro, dados simétricos e 1 carta na eliminação

- **Status:** Aceito
- **Data:** 2026-12-29

## Contexto
Durante testes reais com o grupo de amigos, foram identificadas divergências de equilíbrio e fidelidade em relação ao estilo de jogo desejado:
- `moscou ↔ alemanha`, `ottawa ↔ groenlandia` e `california ↔ ottawa` geravam conexões excessivas e confusas no mapa.
- Tropas livres podiam ser alocadas antes de esgotar o bônus restrito de continente.
- O defensor rolava até 3 dados mesmo quando o atacante atacava com apenas 1 ou 2 dados.
- Eliminar um jogador transferia toda a mão dele (podendo gerar múltiplos combos seguidos de 4–5 cartas), desequilibrando o fim de jogo.

## Decisão
1. **Tabuleiro canônico (81 arestas simétricas, 23 rotas marítimas):** removidas as arestas `moscou ↔ alemanha`, `ottawa ↔ groenlandia` e `california ↔ ottawa` (tanto em `classic-board.ts` quanto em `build-geo.ts`).
2. **RN-14 (bônus obrigatório primeiro):** quando existem reforços em `byContinent`, `getAvailableForTerritory` e `handlePlaceArmies` bloqueiam o uso de tropas `free` até que todos os bônus de continente sejam posicionados.
3. **RN-32 (dados simétricos):** a defesa rola `min(3, exércitosNoDefensor, dadosDoAtacante)` (1×1, 2×2, 3×3).
4. **RN-28 (1 carta na eliminação):** quem elimina um jogador recebe **exatamente 1 carta** aleatória dele (via `RngPort`); as demais cartas da mão do eliminado vão para o descarte, preservando a invariante de 44 cartas (`RN-06`).

## Consequências
- Mapa mais fiel ao fluxo tático esperado na América do Norte e Europa Oriental.
- Combates menores (1 dado) ficam mais justos e previsíveis.
- Menos efeito bola de neve ao eliminar um adversário com mão cheia.
- Todos os documentos normativos (`01-regras-de-negocio.md`, `02-mapa-e-territorios.md`) e testes foram atualizados no mesmo conjunto de mudanças.

