# ADR-001 — Clean Architecture com Domínio Puro e Fluxo por Comandos

- **Status:** Aceito
- **Data:** 2026-12-23

## Contexto

O protótipo legado (`war_jogo_de_estrat_gia_t_tico.html`) mistura regras de jogo, estado global mutável, rede PeerJS,
UI, áudio e bots em um único arquivo de 2.486 linhas. Isso gerou divergências de regra silenciosas (`DIV-01..10`),
falhas de segurança (`SEC-01..06`), bugs de sincronização e impossibilidade de escrever testes unitários ou trocar
o transporte de rede.

## Decisão

Adotar Clean Architecture com `src/domain/` 100% puro e imutável:

- Toda mudança de estado passa por `applyCommand(state, command, rng) → Result<{ state, events }, RuleViolation>`.
- Dependências apontam para dentro (`presentation`/`infrastructure` → `application` → `domain` → `shared`).
- I/O (rede, storage, RNG, relógio, áudio, renderizador de mapa) entra exclusivamente por portas/interfaces.
- Modo local (hot-seat) e modo online executam o **mesmo** `Authority`, variando apenas o adaptador de `TransportPort`.

## Alternativas consideradas

- **Refatorar o arquivo único em alguns módulos JS mantendo estado global mutável:** mais rápido inicialmente, mas mantém acoplamento, dificulta testes determinísticos e impede migrar para servidor autoritativo no futuro.
- **Framework ECS / game engine completa (Phaser/Godot):** desnecessário para um jogo de estratégia em turnos; adiciona peso e acoplamento no domínio.

## Consequências

- **Ganhos:** testes determinísticos rápidos, replay/autosave triviais, segurança centralizada no autoritativo, troca futura de Host P2P para servidor sem reescrever regras.
- **Custos:** mais arquivos iniciais e disciplina explícita de fronteiras (fiscalizada por lint).

