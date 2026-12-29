# ADR-004 — Dados Canônicos do Tabuleiro e Desacoplamento Geometria ≠ Regra

- **Status:** Aceito
- **Data:** 2026-12-23

## Contexto

No legado, coordenadas de desenho (`cx`, `cy`, `pts`) vivem misturadas ao grafo de adjacência e às regras. Além disso, a
simetria das adjacências é "corrigida" em runtime e as figuras das cartas são atribuídas dinamicamente por índice.
Ao introduzir contornos geográficos reais em 3D, existe o risco de a geometria real interferir nas regras oficiais do WAR.

## Decisão

- `src/domain/board/classic-board.ts` é a única fonte de verdade para continentes, bônus, IDs, nomes e grafo de adjacência (`82` arestas simétricas). As figuras das cartas (14 ▲, 14 ■, 14 ●) são sorteadas equilibradamente a cada partida via `RngPort` (`RN-20`).
- IDs de território são slugs em pt-BR sem acento já definidos (`africasul`, `orientemedio`, etc.) e funcionam como contrato imutável de rede e saves.
- Coordenadas, polígonos, âncoras e curvas de rotas marítimas vivem apenas nos assets gerados em `assets/geo/`.
- **Geometria ≠ Regra:** o grafo manda na jogabilidade; o mapa geográfico apenas desenha. Arestas sem fronteira terrestre são derivadas automaticamente como rotas marítimas no build (`pnpm geo:verify`).

## Alternativas consideradas

- **Inferir adjacências pela geometria real (fronteiras compartilhadas):** quebraria regras clássicas do WAR (fronteiras marítimas e simplificações históricas do tabuleiro Grow) e acoplaria o domínio a arquivos geográficos.
- **Renomear IDs para inglês:** quebraria compatibilidade com a documentação e com qualquer save/estado migrado do protótipo.

## Consequências

- **Ganhos:** domínio independente de geometria, fácil suporte futuro a outros mapas (novo `BoardDef` + novo asset geo), validação automática de consistência entre mapa e grafo.
- **Custos:** manter sincronia via script `pnpm geo:verify` sempre que o mapeamento geográfico mudar.

