# AGENTS.md — Leia ANTES de escrever qualquer linha de código

> Este arquivo é a porta de entrada para **qualquer IA ou pessoa** que vá mexer neste repositório
> (Antigravity/Gemini, Claude, Copilot, Cursor, Codex, Windsurf etc.).
> Ele é curto de propósito. Os detalhes estão em [`docs/`](docs/README.md) — **leia na ordem indicada**.

## 1. O que é o projeto

**WAR Tático** — versão web do jogo de tabuleiro WAR (Grow), para um grupo de amigos jogar
**online, cada um na sua casa**, pelo navegador. Inspirações: WAR de tabuleiro (Grow) e o WAR online da Grow Games.

- Público: grupo pequeno de amigos (2–6 jogadores humanos, opcionalmente com bots).
- Prioridades, em ordem: **(1) regras corretas → (2) partida online estável → (3) mapa 3D bonito com contornos reais → (4) UX/efeitos**.
- Estado atual: estrutura modular em migração; protótipo original preservado em `legacy/war_jogo_de_estrat_gia_t_tico.html`. Veja [`docs/07-estado-atual.md`](docs/07-estado-atual.md).

## 2. Ordem de leitura obrigatória

| # | Documento | Quando é obrigatório |
|---|-----------|----------------------|
| 1 | [`docs/01-regras-de-negocio.md`](docs/01-regras-de-negocio.md) | **Sempre.** Fonte da verdade das regras (IDs `RN-xx`). |
| 2 | [`docs/03-arquitetura.md`](docs/03-arquitetura.md) | Sempre que criar/mover arquivos ou dependências. |
| 3 | [`docs/04-padroes-de-codigo.md`](docs/04-padroes-de-codigo.md) | Sempre que escrever código. |
| 4 | [`docs/02-mapa-e-territorios.md`](docs/02-mapa-e-territorios.md) | Ao tocar territórios, adjacências, cartas ou mapa. |
| 5 | [`docs/09-mapa-3d.md`](docs/09-mapa-3d.md) | Ao tocar renderização do mapa / geodados. |
| 6 | [`docs/05-multiplayer.md`](docs/05-multiplayer.md) | Ao tocar rede, sala, sincronização, segredos. |
| 7 | [`docs/06-bots.md`](docs/06-bots.md) | Ao tocar IA dos bots. |
| 8 | [`docs/07-estado-atual.md`](docs/07-estado-atual.md) | Ao mexer no legado ou migrar algo dele. |
| 9 | [`docs/08-proposta-de-melhorias.md`](docs/08-proposta-de-melhorias.md) | Para saber o que vem a seguir (roadmap). |
| 10 | [`docs/adr/`](docs/adr/) | Antes de mudar uma decisão técnica. |

## 3. Regras de ouro (inegociáveis)

1. **Regras de negócio não se inventam.** Toda regra de jogo implementada deve citar seu ID (`RN-xx`) em teste e/ou comentário.
   Se a regra não existe em `01-regras-de-negocio.md`, **pare e pergunte** ao dono do projeto. Nunca "adivinhe" regra do WAR.
2. **Domínio puro.** `src/domain/` não importa DOM, rede, `window`, `Math.random`, `Date.now`, Three.js nem nada de UI.
   Aleatoriedade e tempo entram por **portas injetadas** (`RngPort`, `ClockPort`).
3. **Toda mudança de estado do jogo passa por um Comando** (`applyCommand(state, command, ctx) → { state, events } | erro`).
   Nada de mutar estado do jogo a partir da UI ou da camada de rede.
4. **Quem decide é o autoritativo** (host hoje, servidor amanhã). Clientes só enviam **intenções** (comandos) e
   recebem **projeções filtradas** do estado. Objetivos e cartas de outros jogadores **nunca** saem do autoritativo.
5. **Nunca confie no cliente.** Valide tudo no autoritativo: identidade do ator pela conexão (não pelo payload),
   inteiros positivos, adjacência, fase, posse, limites.
6. **Nunca injete texto de usuário com `innerHTML`.** Nomes, chat e log usam `textContent` ou `escapeHtml`.
7. **Dados do tabuleiro são canônicos.** IDs de territórios (`brasil`, `novayork`…), continentes e adjacências
   vivem em um único módulo de dados (`src/domain/board/`). Não duplique, não "corrija" sem ADR.
   As figuras das cartas (▲ ■ ●) são sorteadas equilibradamente a cada partida (`RN-20`).
8. **Geometria ≠ regra.** O grafo de adjacência é a verdade do jogo; o contorno geográfico só desenha.
   Fronteira real que não está no grafo **não** é jogável; aresta do grafo sem fronteira terrestre vira rota marítima desenhada.
9. **Clean Code + Clean Architecture** conforme `04-padroes-de-codigo.md`: funções pequenas, nomes claros, sem globais,
   sem `any`, sem código morto, sem comentários óbvios, um módulo = uma responsabilidade.
10. **Performance é requisito** (fine tuning): render sob demanda, sem re-render total a cada evento, geometria mesclada,
    orçamento de bundle e de triângulos (ver `04` e `09`).
11. **Não amplie o legado.** O arquivo HTML único só recebe hotfix crítico. Código novo vai para a estrutura modular.
12. **Mudou regra, protocolo ou decisão técnica? Atualize a doc no mesmo commit** (regras → `01`, protocolo → `05`, decisão → nova ADR).

## 4. Convenções rápidas

- **Código** (identificadores, arquivos, commits): inglês. **Textos de UI e documentação**: português (pt-BR).
- **IDs de território**: slugs em pt-BR sem acento já existentes (`africasul`, `orientemedio`) — são contrato de rede/save, **não renomear**.
- Glossário PT → EN (use sempre estes nomes no código): Território=`Territory`, Exército/Tropa=`Army`,
  Reforço=`Reinforcement`, Ataque=`Attack`, Remanejamento=`Fortify`, Conquista/Ocupação=`Occupation`,
  Carta=`Card`, Coringa=`Wildcard`, Troca=`CardTrade`, Objetivo=`Objective`, Rodada=`Round`, Vez/Jogada=`Turn`, Fase=`Phase`.
- Commits: [Conventional Commits](https://www.conventionalcommits.org/) (`feat(domain): ...`, `fix(net): ...`).

## 5. Definição de Pronto (DoD) — resumo

Antes de entregar, confira [`docs/checklist-pr.md`](docs/checklist-pr.md). No mínimo:

- [ ] Regras citadas por ID e cobertas por teste unitário no domínio.
- [ ] Nenhuma dependência proibida entre camadas (ver `03-arquitetura.md`).
- [ ] Sem `innerHTML` com dado de usuário; entradas de rede validadas.
- [ ] Lint, typecheck e testes passando.
- [ ] Documentação atualizada se regra/protocolo/decisão mudou.

## 6. Na dúvida

Pergunte. É melhor uma pergunta do que uma regra de WAR errada ou uma camada contaminada.

