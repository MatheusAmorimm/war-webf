# ADR-002 — Stack TypeScript Estrito, Vite, Vitest, fast-check, Playwright e pnpm

- **Status:** Aceito
- **Data:** 2026-12-23

## Contexto

O legado usa JavaScript sem tipagem, dependências via CDN sem SRI (incluindo Tailwind CDN, não recomendado para produção),
nenhum bundler, nenhum lint e nenhum teste. Como o código será evoluído por pessoas e diferentes IAs, precisamos de
verificações automáticas rigorosas e rápidas para impedir regressões de regra e violações de arquitetura.

## Decisão

Adotar:

- **Linguagem:** TypeScript com `"strict": true`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`.
- **Build/Dev:** Vite (ES modules, *code splitting* para carregar o mapa 3D sob demanda).
- **Estilos:** Tailwind empacotado localmente via build (ou CSS modular) — sem CDN em produção.
- **Testes:** Vitest (unitário), `fast-check` (propriedades / invariantes `RN-06`), Playwright (E2E multi-aba/sala).
- **Qualidade:** ESLint (incluindo `eslint-plugin-boundaries` para impor `03-arquitetura.md`) + Prettier.
- **Gerenciador de pacotes:** `pnpm`.

## Alternativas consideradas

- **JavaScript com JSDoc:** menor setup, mas mais frágil para refatorações e menos confiável quando múltiplas IAs editam o código.
- **Webpack/Parcel:** mais configuração ou menor integração nativa com Vitest.

## Consequências

- **Ganhos:** erros de tipo, fronteiras de camada e violações de regra detectados imediatamente em CI/local; bundle enxuto com lazy loading.
- **Custos:** etapa de build obrigatória e curva mínima de configuração inicial (Marco M0).

