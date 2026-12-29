# 00 — Visão Geral

## Produto

**WAR Tático** é uma adaptação para navegador do jogo de estratégia **WAR** (Grow), com o mapa-múndi clássico de
**42 territórios em 6 continentes**, objetivos secretos, cartas de território e combate por dados.

## Para quem

Um grupo de amigos que quer jogar **cada um na sua casa**, pela web, sem instalar nada:

- Partidas de 2 a 6 jogadores (humanos + bots opcionais).
- Uma pessoa cria a sala e envia um **link de convite**; os outros entram pelo link.
- Sessões longas (1–3 h): conexão precisa sobreviver a quedas, refresh de página e troca de rede.
- Comunicação por chat no jogo (voz normalmente fica no Discord/WhatsApp).

## Objetivos (em ordem de prioridade)

1. **Fidelidade às regras** do WAR de tabuleiro (Grow), com variantes opcionais e explícitas.
2. **Multiplayer online confiável**: reconexão, ninguém trava a partida, segredos realmente secretos, sem trapaça trivial.
3. **Mapa 3D** com **contornos geográficos reais** do mapa-múndi, continentes em relevo, leitura clara de posse e tropas.
4. **Experiência**: animações de combate, sons, feedback de turno, funcionar bem em notebook e razoavelmente em celular.
5. **Código sustentável**: domínio puro e testado, arquitetura limpa, modular, fácil de evoluir por humanos e IAs.

## Fora de escopo (por enquanto)

- Matchmaking público, ranking global, contas/login, monetização.
- Mapas alternativos (WAR II, Império Romano etc.) — a arquitetura deve **permitir**, mas não é meta.
- Voz embutida.

## Modos de jogo

| Modo | Descrição |
|------|-----------|
| Online (sala) | Cada jogador no seu dispositivo. Um autoritativo (host P2P hoje; servidor no futuro) valida tudo. |
| Local (hot-seat) | Vários humanos revezando o mesmo dispositivo e/ou contra bots. |
| Vitória por Objetivo | Clássico: cada jogador recebe um objetivo secreto (`RN-50`). |
| Vitória por Dominação | Variante: vence quem conquistar os 42 territórios (`RN-60`). |

## Glossário

| Termo (pt-BR) | Código (en) | Definição |
|---------------|-------------|-----------|
| Território | `Territory` | Uma das 42 regiões do mapa. Sempre tem exatamente 1 dono e ≥ 1 exército. |
| Continente | `Continent` | Grupo fixo de territórios; dominar todos dá bônus de reforço. |
| Exército / Tropa | `Army` | Unidade militar posicionada em um território. |
| Rodada | `Round` | Ciclo em que todos os jogadores vivos jogam uma vez. |
| Vez / Jogada | `Turn` | A vez de um jogador dentro de uma rodada. |
| Fase | `Phase` | Etapa da vez: `reinforce` → `attack` → `fortify`. |
| Reforço | `Reinforcement` | Exércitos recebidos no início da vez. |
| Ataque | `Attack` | Uma rolagem de dados entre um território seu e um vizinho inimigo. |
| Ocupação | `Occupation` | Movimento obrigatório de exércitos para o território recém-conquistado. |
| Remanejamento | `Fortify` | Movimento de exércitos entre seus territórios vizinhos no fim da vez. |
| Carta de território | `TerritoryCard` | Carta com um território e uma figura (▲ ■ ●). |
| Coringa | `Wildcard` | Carta que substitui qualquer figura. |
| Troca | `CardTrade` | Entregar 3 cartas válidas em troca de exércitos. |
| Objetivo | `Objective` | Missão secreta que define a vitória. |
| Autoritativo | `Authority` | Processo que detém o estado completo e valida comandos (host ou servidor). |
| Projeção | `PlayerView` | Estado filtrado enviado a um jogador (sem segredos alheios). |
| Comando | `Command` | Intenção de um jogador (ex.: `Attack`). Pode ser rejeitado. |
| Evento | `DomainEvent` | Fato ocorrido após um comando aceito (ex.: `TerritoryConquered`). |

