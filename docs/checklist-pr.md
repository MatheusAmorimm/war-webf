# Checklist de PR — Definição de Pronto (DoD)

Use antes de abrir/entregar qualquer alteração ou tarefa concluída por IA.

## Regras de Negócio (`01-regras-de-negocio.md` e `02-mapa-e-territorios.md`)
- [ ] Nenhuma regra foi inventada ou alterada sem atualizar `docs/01-regras-de-negocio.md` no mesmo commit.
- [ ] Código e testes citam explicitamente os IDs `RN-xx` afetados.
- [ ] Dados do tabuleiro vêm exclusivamente de `src/domain/board/`; nenhum ID de território foi renomeado.
- [ ] Invariantes do jogo (`RN-06`) e do grafo (`02` §3) continuam válidos.

## Arquitetura (`03-arquitetura.md`)
- [ ] `src/domain/` permanece puro (zero imports de DOM, rede, `window`, Three.js, `Math.random`, `Date.now`).
- [ ] Nenhuma dependência proibida entre camadas (lint de fronteiras passando).
- [ ] Toda alteração de estado de jogo passa por `applyCommand(state, command, rng)`.
- [ ] Nenhum caminho paralelo entre modo local e modo online.

## Clean Code e TypeScript (`04-padroes-de-codigo.md`)
- [ ] Sem `any`, sem estado global mutável, sem `catch (_) {}`, sem código morto ou comentado.
- [ ] Funções pequenas e coesas (alvo ≤ 25 linhas); arquivos ≤ ~200–300 linhas.
- [ ] Textos de UI centralizados em `presentation/i18n/pt-BR.ts`; termos seguem o glossário.
- [ ] Sem números mágicos nem `onclick` inline.

## Segurança (`04` §3 e `05-multiplayer.md`)
- [ ] Nenhum `innerHTML`/`insertAdjacentHTML` com texto vindo de usuário ou rede (uso de `textContent` / escape).
- [ ] Toda entrada de rede é validada por schema antes de virar comando; números são inteiros finitos dentro do intervalo.
- [ ] Identidade do ator vem da conexão/token de sessão, **nunca** do payload.
- [ ] `RngPort` criptográfico em produção (nunca `Math.random()` para regras/dados).

## Multiplayer e Segredos (`05-multiplayer.md`)
- [ ] Projeção (`PlayerView`) e eventos filtrados não vazam objetivo, cartas, baralho ou token de terceiros.
- [ ] Mudança no protocolo atualizou `docs/05-multiplayer.md` e incrementou `PROTOCOL_VERSION`.
- [ ] Reconexão e desconexão não travam a partida.

## Performance e Mapa 3D (`04` §5 e `09-mapa-3d.md`)
- [ ] Render 3D sob demanda (`requestRender()`), sem loop ocioso infinito.
- [ ] Recursos Three.js descartados (`dispose()`) ao desmontar.
- [ ] Atualizações de UI incrementais (sem recriar listas/log/chat inteiros).
- [ ] Orçamentos respeitados (bundle, `board.geo.json`, triângulos, draw calls) e medidos quando aplicável.

## Testes e Qualidade
- [ ] `pnpm typecheck`, `pnpm lint` e `pnpm test` passando sem warnings.
- [ ] Novos comandos/regras têm testes unitários (cobertura de domínio ≥ 90%) e de propriedade quando relevante.
- [ ] Se mexeu em geodados, `pnpm geo:verify` passou.

## Documentação e Legado
- [ ] `legacy/war_jogo_de_estrat_gia_t_tico.html` (legado) **não** foi ampliado com funcionalidade nova.
- [ ] Decisão técnica nova/alterada gerou uma ADR em `docs/adr/`.
- [ ] Mensagem de commit segue Conventional Commits (`feat(domain): ...`, `fix(net): ...`).

