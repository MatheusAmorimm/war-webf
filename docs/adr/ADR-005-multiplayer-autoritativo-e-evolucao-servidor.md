# ADR-005 — Abstração de Transporte Autoritativo (Host P2P + TURN → Servidor)

- **Status:** Aceito
- **Data:** 2026-12-23

## Contexto

O público-alvo são amigos jogando cada um de sua casa pela web, em sessões de 1–3 horas. No Brasil, conexões residenciais
frequentemente ficam atrás de CGNAT/NAT simétrico, onde conexões P2P WebRTC puras (sem TURN) falham. Além disso, no
modelo Host P2P atual, o host precisa manter a aba aberta e tem acesso técnico aos segredos e ao RNG via DevTools.

## Decisão

Desacoplar a sessão autoritativa do meio de rede por meio da porta `TransportPort` ([`05-multiplayer.md`](../05-multiplayer.md)):

1. **Curto prazo (Marco M2 — Vercel):** hospedar o frontend SPA na **Vercel** (`vercel.json` com rewrites e cache imutável) e manter **Host P2P (PeerJS/WebRTC)** com:
   - servidores **TURN** configuráveis em `iceServers` (com endpoint serverless opcional `/api/turn-credentials` na Vercel para emitir credenciais efêmeras sem vazar chaves no bundle);
   - identidade por **`sessionToken`** (128 bits) para reconexão após queda/refresh;
   - autosave contínuo no host com opção "Retomar partida" e bot `caretaker` para desconectados.
2. **Médio prazo (evolução sem reescrever o jogo):** como Vercel Serverless não mantém WebSockets persistentes, adicionar adaptador `ws-transport` apontando para um servidor autoritativo stateful externo
   (ex.: **PartyKit / Cloudflare Durable Objects / Fly.io**) reutilizando diretamente `src/domain/` e `src/application/session/authority.ts`, mantendo o frontend na Vercel.

## Alternativas consideradas

- **Exigir servidor dedicado desde o dia 1:** resolve NAT/segredos/queda do host imediatamente, mas adiciona custo de operação e atrasa a entrega de M1–M3 antes do grupo validar o jogo.
- **Manter PeerJS sem TURN e sem reconexão:** barato, mas inviável na prática para partidas longas entre casas diferentes.

## Consequências

- **Ganhos:** entrega rápida sem custo fixo no início (M2) e migração limpa para servidor real quando o grupo desejar máxima confiabilidade e segredo absoluto.
- **Custos:** no curto prazo (Host P2P), o host continua vendo o estado completo via DevTools e precisa estar online durante a sessão; exige configurar um provedor TURN.

