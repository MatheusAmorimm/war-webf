# 03 — Arquitetura (Clean Architecture)

> **Normativo.** Define camadas, direção de dependências, estrutura de pastas e o fluxo de uma ação.
> Decisões de stack estão nas ADRs (`adr/`). Itens `[PROPOSTO]` aguardam aprovação.

## 1. Princípios

1. **Domínio no centro, puro e determinístico.** Dado `(estado, comando, rng)`, o resultado é sempre o mesmo.
   Isso habilita: testes, replays, saves, reconexão, e mover a autoridade do host para um servidor **sem reescrever regras**.
2. **Dependências apontam para dentro.** Camadas externas conhecem as internas; nunca o contrário.
3. **Portas e adaptadores.** Tudo que é I/O (rede, storage, aleatoriedade, tempo, áudio, renderização) é uma *interface*
   (porta) definida dentro e implementada fora (adaptador).
4. **Comandos entram, eventos saem.** UI e rede só falam com o jogo por comandos; reagem a eventos/projeções.
5. **Uma fonte de verdade por informação.** Regras em `01`, dados do tabuleiro em `domain/board`, estado no autoritativo.

## 2. Camadas

```mermaid
flowchart TD
  P["presentation<br/>UI, mapa 3D/2D, áudio, input"] --> A["application<br/>casos de uso, sessão, projeções, bots, portas"]
  I["infrastructure<br/>PeerJS/WebSocket, storage, crypto RNG, relógio"] --> A
  A --> D["domain<br/>regras puras, estado, comandos, eventos, tabuleiro"]
  P -.-> S["shared<br/>tipos utilitários, Result, assert, escapeHtml"]
  A -.-> S
  D -.-> S
  I -.-> S
```

| Camada | Pode importar | **Não** pode importar |
|--------|---------------|-----------------------|
| `domain` | `shared` | qualquer outra camada, DOM, `window`, rede, Three.js, `Math.random`, `Date` |
| `application` | `domain`, `shared` | `presentation`, `infrastructure` concreta, DOM |
| `infrastructure` | `application` (portas), `domain` (tipos), `shared` | `presentation` |
| `presentation` | `application`, `domain` (tipos e consultas puras), `shared` | `infrastructure` concreta (recebe via composição) |
| `main.ts` (composição) | tudo | — é o único lugar que instancia adaptadores concretos |

As regras acima devem ser **verificadas por lint** (`eslint-plugin-boundaries` ou `dependency-cruiser`).

## 3. Estrutura de pastas (alvo) `[PROPOSTO]`

```text
war/
├─ AGENTS.md                      # instruções para IAs
├─ docs/                          # esta documentação
├─ legacy/
│  └─ war_jogo_de_estrat_gia_t_tico.html   # protótipo original (somente leitura/hotfix)
├─ src/
│  ├─ main.ts                     # composição (injeção de dependências) e bootstrap
│  ├─ shared/
│  │  ├─ result.ts                # Result<T, E> (ok/err) — sem exceptions para fluxo esperado
│  │  ├─ assert.ts
│  │  └─ html.ts                  # escapeHtml, el() helper seguro
│  ├─ domain/
│  │  ├─ board/                   # dados canônicos (02) + índices
│  │  │  ├─ types.ts
│  │  │  └─ classic-board.ts
│  │  ├─ model/                   # GameState, PlayerState, TerritoryState, Card, Objective, GameRules
│  │  ├─ rules/                   # funções puras por assunto (1 arquivo = 1 assunto)
│  │  │  ├─ reinforcement.ts      # RN-13..16
│  │  │  ├─ cards.ts              # RN-20..28
│  │  │  ├─ combat.ts             # RN-30..37
│  │  │  ├─ fortify.ts            # RN-40..42
│  │  │  ├─ objectives.ts         # RN-50..56
│  │  │  └─ turn-flow.ts          # RN-10..12, troca de vez
│  │  ├─ commands/                # um handler por comando: validate → apply → events
│  │  │  ├─ command.ts            # união discriminada de comandos
│  │  │  ├─ place-armies.ts
│  │  │  ├─ trade-cards.ts
│  │  │  ├─ attack.ts
│  │  │  ├─ occupy.ts
│  │  │  ├─ fortify.ts
│  │  │  ├─ end-phase.ts
│  │  │  └─ apply-command.ts      # dispatcher
│  │  ├─ events/                  # união discriminada de eventos de domínio
│  │  ├─ setup/                   # createGame (RN-03..05), baralhos
│  │  └─ ports.ts                 # RngPort (único "I/O" que o domínio conhece, como parâmetro)
│  ├─ application/
│  │  ├─ ports/                   # TransportPort, StoragePort, ClockPort, AudioPort, MapRendererPort
│  │  ├─ session/
│  │  │  ├─ authority.ts          # recebe comandos, aplica, persiste, publica projeções
│  │  │  ├─ client-session.ts     # envia comandos, recebe projeções/eventos
│  │  │  └─ player-view.ts        # projeção com filtro de segredos (RN-80..82)
│  │  ├─ lobby/                   # criar/entrar sala, assentos, cores, regras da sala
│  │  ├─ bots/                    # estratégia de bots (06) — só emite comandos
│  │  └─ store/                   # estado de UI derivado (seleção, modais) — sem regras
│  ├─ infrastructure/
│  │  ├─ net/peerjs-transport.ts  # adaptador WebRTC (atual)
│  │  ├─ net/ws-transport.ts      # adaptador servidor (futuro)
│  │  ├─ storage/local-storage.ts
│  │  ├─ rng/crypto-rng.ts        # crypto.getRandomValues; seeded-rng.ts para testes/replay
│  │  └─ audio/web-audio.ts
│  └─ presentation/
│     ├─ app/                     # telas: lobby, jogo, vitória
│     ├─ components/              # HUD, painel lateral, modais (combate, cartas, objetivo)
│     ├─ map3d/                   # renderizador Three.js (09)
│     ├─ map2d/                   # renderizador SVG fallback (mesma interface)
│     ├─ i18n/pt-BR.ts            # todos os textos de UI
│     └─ styles/
├─ assets/geo/                    # board.geo.json / board.meta.json (gerados — não editar à mão)
├─ tools/geo/                     # pipeline Natural Earth → board.geo.json (09)
├─ tests/
│  ├─ domain/                     # unitários + propriedades (fast-check)
│  ├─ application/                # sessão, projeções, bots
│  └─ e2e/                        # Playwright: 2+ navegadores na mesma sala
└─ server/                        # [futuro] autoritativo em servidor reutilizando src/domain
```

## 4. Modelo de estado (domínio)

```ts
interface GameState {
  readonly version: number;                 // incrementa a cada comando aceito (ordem e reconexão)
  readonly rules: GameRules;                // RN-61
  readonly boardId: 'classic-42';
  readonly players: readonly PlayerState[]; // na ordem de jogo (RN-04)
  readonly territories: Readonly<Record<TerritoryId, TerritoryState>>;
  readonly deck: readonly Card[];           // privado
  readonly discard: readonly Card[];        // RN-27
  readonly tradeCount: number;              // RN-23
  readonly round: number;                   // RN-12
  readonly currentPlayerIndex: number;
  readonly phase: 'reinforce' | 'attack' | 'fortify' | 'gameOver';
  readonly reinforcements: { free: number; byContinent: Partial<Record<ContinentId, number>> }; // RN-15
  readonly conqueredThisTurn: boolean;      // RN-26
  readonly pendingOccupation: { from: TerritoryId; to: TerritoryId; min: number; max: number } | null; // RN-34
  readonly winner: { playerId: PlayerId; reason: ObjectiveId | 'lastStanding' | 'domination' } | null;
}
interface TerritoryState { ownerId: PlayerId; armies: number; fortifiedIn: number; } // fortifiedIn → RN-41
interface PlayerState {
  id: PlayerId; name: string; color: ArmyColor; kind: 'human' | 'bot';
  alive: boolean; eliminatedBy: PlayerId | null;
  hand: readonly Card[];                    // privado
  objective: Objective | null;              // privado (inclui conversão RN-52)
}
```

- Estado é **imutável** no domínio: cada comando retorna um novo estado (cópia estrutural rasa nos ramos alterados).
- Log textual **não** é estado de domínio: é derivado dos **eventos** na camada de apresentação (i18n).
- Status de conexão **não** é domínio: pertence à sessão (`application/session`).

## 5. Fluxo de um comando

```mermaid
sequenceDiagram
  participant UI as presentation (cliente)
  participant CS as ClientSession
  participant T as TransportPort
  participant AU as Authority (host/servidor)
  participant D as domain.applyCommand
  UI->>CS: intent Attack(from,to,dice)
  CS->>T: send {type:'command', seq, command}
  T->>AU: entrega (com identidade da conexão)
  AU->>AU: resolve actorId pela conexão/token
  AU->>D: applyCommand(state, {actorId,...}, rng)
  alt rejeitado
    D-->>AU: err(code)
    AU-->>T: {type:'rejected', seq, code}
  else aceito
    D-->>AU: ok(newState, events)
    AU->>AU: persiste snapshot + eventos
    AU-->>T: para cada jogador: {type:'events', version, events filtrados, view}
  end
  T-->>CS: entrega
  CS-->>UI: atualiza store → render incremental
```

Assinatura central do domínio:

```ts
type CommandResult = Result<{ state: GameState; events: DomainEvent[] }, RuleViolation>;
function applyCommand(state: GameState, cmd: Command, rng: RngPort): CommandResult;
```

- `RuleViolation` tem `code` estável (ex.: `NOT_YOUR_TURN`, `NOT_ADJACENT`, `INVALID_AMOUNT`, `OCCUPATION_PENDING`) e o `RN-xx` violado.
- Modo local (hot-seat) usa **o mesmo** `Authority` com um `TransportPort` em memória (loopback). Não existe "caminho local" paralelo.

## 6. Renderização desacoplada

```ts
interface MapRendererPort {
  mount(container: HTMLElement): Promise<void>;
  update(view: MapViewModel): void;           // posse, tropas, destaques — incremental
  onTerritoryPointer(cb: (e: { id: TerritoryId; kind: 'click' | 'hover' | 'leave' }) => void): Unsubscribe;
  playEffect(effect: MapEffect): void;        // ataque, conquista, reforço
  dispose(): void;
}
```

`map3d` (Three.js) e `map2d` (SVG) implementam a mesma porta; a escolha acontece em `main.ts`
(capacidade do dispositivo / preferência do usuário). A UI nunca conhece Three.js.

## 7. Extensibilidade prevista

- Novo tabuleiro (ex.: outro mapa) = novo `BoardDef` + novo asset geográfico; nenhuma regra muda.
- Servidor autoritativo = novo adaptador `ws-transport` + `server/` importando `src/domain` e `src/application/session/authority.ts`.
- Nova variante = campo em `GameRules` + `RN-xx` (ver `01` §8).

