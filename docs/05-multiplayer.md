# 05 — Multiplayer Online (Modelo, Protocolo e Segredos)

> **Normativo.** Cenário-alvo: amigos jogando **cada um em sua casa**, conexões residenciais (muitas atrás de CGNAT),
> sessões longas, quedas e refresh de página acontecem.

## 1. Modelo autoritativo

- Existe **um único autoritativo** por partida que detém o `GameState` completo, rola os dados e valida comandos.
- Hoje: o **navegador do anfitrião** (host P2P via PeerJS/WebRTC). Futuro: **servidor** (ver ADR-005).
- Clientes (inclusive o próprio host, internamente) só enviam **comandos** e recebem **projeções** (`PlayerView`) + **eventos filtrados**.
- O código do autoritativo (`application/session/authority.ts`) é **o mesmo** em qualquer hospedagem; só o `TransportPort` muda.

### Limitações conhecidas do host P2P (documentadas, aceitas temporariamente)
| Limitação | Mitigação atual | Solução definitiva |
|-----------|-----------------|--------------------|
| Host vê todos os segredos (devtools) | Confiança entre amigos | Servidor autoritativo |
| Host controla o RNG | `crypto` RNG + log de rolagens | Servidor autoritativo |
| Host caiu = partida para | Autosave no host + "retomar partida" + reconexão dos clientes | Servidor com persistência |
| NAT simétrico / CGNAT bloqueia WebRTC | Configurar **servidor TURN** nos `iceServers` | Servidor (WebSocket não precisa de TURN) |

## 2. Identidade e assentos

- Ao entrar, o cliente gera (ou recupera do `localStorage`) um **`sessionToken`** aleatório (128 bits) por sala.
- O autoritativo associa `sessionToken → seatId (PlayerId)`. O **peer id** do WebRTC é descartável e **não** identifica jogador.
- Toda mensagem recebida é atribuída ao `seatId` da conexão. Campos `playerId` no payload são **ignorados**.
- Reconectar com o mesmo token recupera o assento (RN-72). Token nunca é enviado a outros jogadores.
- O cliente mantém heartbeat a cada 5 s com *watchdog* de 15 s (aciona reconexão automática se a conexão ficar muda), além de reconexão automática em queda de DataChannel, retorno de rede (`online`) e volta para a aba (`visibilitychange`).
- Em partida já iniciada, se o token local foi perdido (limpeza de cache / outro aparelho), o autoritativo permite recuperar **exclusivamente** um assento humano desconectado ou inativo (> 20 s sem atividade) com nome exato e único, reassociando o novo token com segurança.

## 3. Envelope e versão

```ts
const PROTOCOL_VERSION = 1;

interface Envelope<T> {
  v: typeof PROTOCOL_VERSION;  // incompatível → recusar com mensagem clara
  type: T['type'];
  payload: T;
}
```

## 4. Mensagens

### Cliente → Autoritativo
| `type` | Payload | Observação |
|--------|---------|------------|
| `hello` | `{ roomCode, sessionToken, name, preferredColor, spectate? }` | Entrada, reconexão ou espectador (sem assento) |
| `lobby.setReady` | `{ ready }` | |
| `lobby.updateRules` | `{ rules: Partial<GameRules> }` | Só o anfitrião |
| `lobby.addBot` / `lobby.removeBot` | `{ botId? }` | Só o anfitrião |
| `lobby.start` | `{}` | Só o anfitrião |
| `command` | `{ seq, command: Command }` | `seq` monotônico por cliente (idempotência) |
| `chat` | `{ text }` | ≤ 120 chars, texto puro, rate limit (RN-73) |
| `sync.request` | `{ sinceVersion }` | Pede eventos perdidos ou snapshot |
| `ping` | `{ t }` | Heartbeat a cada 5 s |

### Autoritativo → Cliente
| `type` | Payload | Observação |
|--------|---------|------------|
| `welcome` | `{ seatId \| null, lobby \| null, snapshot \| null }` | Resposta ao `hello` (`seatId: null` para espectador) |
| `lobby.state` | `{ lobby }` | Sempre que o lobby muda |
| `game.snapshot` | `{ version, view: PlayerView }` | Entrada/reconexão/dessincronização |
| `game.events` | `{ fromVersion, toVersion, events: VisibleEvent[], view? }` | Fluxo normal |
| `command.rejected` | `{ seq, code, rule }` | Mostrar mensagem amigável |
| `chat.message` | `{ from, text, at }` | |
| `presence` | `{ seats: { seatId, connected, lastSeen }[] }` | Status online/offline |
| `pong` | `{ t, turnRemainingMs? }` | Inclui ms restantes autoritativos da vez para ressincronização |
| `error` | `{ code, message }` | Sala cheia, partida em andamento, versão incompatível |

- Cliente detecta lacuna de versão (`fromVersion !== localVersion`) → envia `sync.request`.
- `game.events` pode incluir `view` completa enquanto o volume for pequeno (simplicidade); otimizar para diffs só se medido.

## 5. Projeção e filtragem de segredos (RN-80..82)

```ts
function toPlayerView(state: GameState, viewer: PlayerId | 'spectator'): PlayerView
```

| Campo | Dono | Outros |
|-------|------|--------|
| `players[i].hand` | cartas completas | apenas `handCount` |
| `players[i].objective` | objetivo (incl. conversão RN-52) | `null` |
| `deck`, `discard` | — (só `deckCount`) | só `deckCount` |
| Fim de jogo (`winner`) | tudo revelado (RN-56) | tudo revelado |

Eventos também são filtrados: `CardDrawn { card }` vai completo só para o dono; os demais recebem `CardDrawn { count: 1 }`.
**Teste obrigatório**: para cada evento e cada jogador, nada privado de terceiros aparece no JSON serializado.

## 6. Persistência e retomada

- Após cada comando aceito, o autoritativo grava `{ snapshot, version, events recentes }` em `StoragePort`
  (host: `localStorage`/IndexedDB; servidor: banco/Durable Object storage).
- O host pode fechar e reabrir: tela "Retomar partida XYZ123" restaura a sala com o mesmo código e espera os jogadores reconectarem.
- Exportar/importar partida (JSON) para backup manual.

## 7. Conectividade e Hospedagem (Vercel + WebRTC)

- **Hospedagem alvo:** **Vercel** (SPA Vite + TypeScript com `vercel.json` para rewrites de rota e cache imutável de `/assets/` e `/geo/`).
- Como funções serverless da Vercel não mantêm WebSockets persistentes, o multiplayer na Vercel opera inicialmente via
  **Host P2P (WebRTC/PeerJS)** com **`iceServers` contendo STUN público + TURN**. Sem TURN, parte dos amigos
  **não conseguirá conectar** (CGNAT de operadoras é comum no Brasil).
- **Credenciais TURN efêmeras:** endpoint serverless opcional `/api/turn-credentials` na Vercel busca credenciais temporárias
  no provedor TURN (ex.: Cloudflare Calls / Metered) usando variável de ambiente secreta — nada de chave exposta no bundle.
- Servidor de sinalização: PeerJS Cloud no protótipo; para estabilidade, um `peerjs-server` próprio.
- **Evolução futura (WebSocket autoritativo):** quando quiser eliminar dependência da aba do host, basta plugar um adaptador
  `ws-transport` apontando para um serviço stateful externo (**PartyKit / Cloudflare Durable Objects / Fly.io**), mantendo
  o frontend hospedado na Vercel (ver ADR-005).
- HTTPS é automático na Vercel (obrigatório para WebRTC e Clipboard API).

## 8. Regras de tempo e presença

- Heartbeat 5 s; conexão considerada caída após 15 s sem `ping`.
- Vez de jogador desconectado → RN-70. Tempo de vez opcional → RN-71.
- UI mostra presença (● online / ○ offline / ⏳ reconectando) ao lado de cada jogador.
- Quando `rules.turnTimeLimitSec` está ativo (`RN-71`), o autoritativo envia `turnRemainingMs` (ms restantes relativos no instante do envio) tanto nas projeções `PlayerView` quanto em cada `pong` (heartbeat de 5 s). Cada cliente ancora o contador no próprio relógio local compensando metade do RTT (`rtt / 2`) e ressincroniza se houver desvio > 250 ms — tornando o cronômetro imune a relógios desajustados entre dispositivos. Se o host detectar tempo vencido ao receber `ping`, força o encerramento da vez automaticamente (proteção contra throttling de aba em segundo plano).
- Espectadores (`spectate: true`) recebem `PlayerView` e eventos filtrados como `'spectator'`, e nunca são registrados em `connToSeat` (não podem enviar comandos).

## 9. Anti-trapaça mínima (mesmo entre amigos)

- Validação completa de comandos no autoritativo (fase, vez, posse, adjacência, quantidades inteiras e limites).
- Nenhum segredo na projeção de terceiros.
- Log público de todas as rolagens de dados com `version` (auditável no fim da partida).

