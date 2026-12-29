# 06 — Bots (IA)

> **Normativo.** Bots são jogadores como os outros: **só emitem comandos** pela mesma porta que os humanos.
> Nunca leem segredos alheios nem chamam funções internas do domínio para "pular" validações.

## 1. Contrato

```ts
interface BotStrategy {
  readonly id: 'easy' | 'normal' | 'hard' | 'caretaker';
  decide(view: PlayerView, ctx: BotContext): Command; // uma decisão por chamada
}
interface BotContext { board: BoardDef; rng: RngPort; rules: GameRules; }
```

- Entrada: **`PlayerView` do próprio bot** (mesma projeção de um humano). Sem acesso a `deck`, mãos ou objetivos de outros.
- Saída: exatamente **um** comando válido. Se o comando for rejeitado, o orquestrador registra o erro e força `EndPhase`
  (com ocupação mínima se pendente) — **o jogo nunca pode travar por causa de bot** (watchdog).
- O orquestrador (`application/bots/bot-runner.ts`) agenda decisões com atraso configurável (padrão 400–800 ms) para
  ficar legível para humanos; em testes, atraso 0.

## 2. Níveis

| Nível | Comportamento |
|-------|---------------|
| `caretaker` | Assume jogador desconectado (RN-70): reforça fronteiras ameaçadas, não ataca (ou só ataques com vantagem ≥ 3:1), não remaneja agressivamente. |
| `easy` | Reforço aleatório em fronteiras, ataques com vantagem ≥ 2. |
| `normal` | Heurísticas da §3 sem leitura de objetivo próprio. |
| `hard` | Heurísticas da §3 **orientadas ao próprio objetivo** + probabilidades de combate pré-calculadas. |

## 3. Heurísticas (normal/hard)

1. **Cartas**: troca sempre que obrigatório (RN-25); se opcional, troca quando o valor da troca ≥ 8 ou quando há bônus de território (RN-24).
2. **Reforço**: pontuação por território de fronteira = ameaça inimiga adjacente − exércitos próprios + peso de continente
   quase completo / objetivo. Bônus de continente vai ao território mais ameaçado **daquele continente** (RN-14).
3. **Ataque**: atacar se a probabilidade de conquista (tabela pré-calculada por `atk × def`) ≥ limiar do nível;
   priorizar completar continente, quebrar continente inimigo, cumprir objetivo, garantir 1 conquista por vez (carta).
4. **Ocupação**: mover o máximo permitido se a origem não for fronteira ameaçada; senão o mínimo.
5. **Remanejamento**: mover exércitos de territórios internos (sem inimigos adjacentes) em direção à fronteira mais ameaçada,
   respeitando RN-41.

## 4. Testes

- Partidas bot × bot com `SeededRng` precisam **terminar** (sem travar) em ≤ N rodadas em 100% de 200 seeds.
- Nenhum comando de bot rejeitado nessas partidas (rejeição = bug de heurística).
- Bot nunca acessa campo privado de outro jogador (a projeção já impede; teste garante).

