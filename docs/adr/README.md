# ADRs — Registros de Decisão de Arquitetura

Cada arquivo registra uma decisão técnica relevante, seu contexto, alternativas e consequências.
**Nunca reescreva uma ADR antiga para mudar o rumo:** crie uma nova ADR e marque a anterior como *Substituída por ADR-xxx*.

## Índice

| ID | Título | Status |
|----|--------|--------|
| [ADR-001](ADR-001-arquitetura-dominio-puro.md) | Clean Architecture com domínio puro e fluxo por comandos | Aceito |
| [ADR-002](ADR-002-stack-typescript-vite-vitest.md) | Stack TypeScript estrito, Vite, Vitest, fast-check, Playwright e pnpm | Aceito |
| [ADR-003](ADR-003-mapa-3d-threejs-natural-earth.md) | Mapa 3D em mesa tática com Three.js, Natural Earth 50m e fallback SVG | Aceito |
| [ADR-004](ADR-004-dados-canonicos-e-desacoplamento-geometria.md) | Dados canônicos do tabuleiro e desacoplamento Geometria ≠ Regra | Aceito |
| [ADR-005](ADR-005-multiplayer-autoritativo-e-evolucao-servidor.md) | Abstração de transporte autoritativo na Vercel (Host P2P + TURN → Servidor externo) | Aceito |
| [ADR-006](ADR-006-adjacencia-congo-egito-e-remanejamento-adjacente.md) | Adjacência Congo ↔ Egito e remanejamento apenas entre adjacentes | Aceito |
| [ADR-007](ADR-007-adjacencia-egito-franca.md) | Adjacência marítima Egito ↔ França e rotas canônicas | Aceito |
| [ADR-008](ADR-008-ajustes-adjacencias-combate-eliminacao.md) | Ajustes de adjacências, bônus primeiro, dados simétricos e 1 carta na eliminação | Aceito |

## Template mínimo

```markdown
# ADR-XXX — Título curto

- **Status:** Proposto | Aceito | Substituído por ADR-YYY | Rejeitado
- **Data:** AAAA-MM-DD

## Contexto
Problema e restrições que motivam a decisão.

## Decisão
O que foi escolhido.

## Alternativas consideradas
Opções descartadas e por quê.

## Consequências
Ganhos, custos e riscos aceitos.
```

