# 01 — Regras de Negócio (Fonte da Verdade)

> **Normativo.** Este documento define o que o jogo **é**. Código, testes e UI derivam daqui.
> Cada regra tem um ID estável `RN-xx`. **IDs nunca são reutilizados**; regra removida vira *Revogada*.
> Base: manual do WAR (Grow), edição clássica de 42 territórios. Marcadores: `[VERIFICAR]`, `[DIV-xx]` (ver `README.md`).

---

## 1. Partida e jogadores

**RN-01 — Número de jogadores.** Oficial: 3 a 6. Projeto: **mínimo 2, máximo 6** (2 é permitido para partidas de teste e
com bots). Bots contam como jogadores.

**RN-02 — Impérios e cores dos exércitos.** Por decisão de produto, o jogo oferece 8 impérios históricos jogáveis,
cada um com cor única na partida (RN-52). As cartas de objetivo "Destruir" referem-se a esses impérios/cores:

| Imperador | Império | Cor |
|-----------|---------|-----|
| Alexandre | Macedônia | Laranja (`orange`) |
| Napoleão | Francês | Azul (`blue`) |
| Gengis Khan | Mongol | Marrom (`brown`) |
| Julio Cesar | Romano | Roxo (`purple`) |
| Solimão | Otomano | Verde (`green`) |
| Qin ShiHuang | Chinês | Vermelho (`red`) |
| Tokugawa Ieyasu | Japonês | Branco (`white`) |
| Catarina | Russo | Amarelo (`yellow`) |

**RN-03 — Distribuição inicial de territórios.** Os 42 territórios são embaralhados e distribuídos um a um, em rodízio,
entre os jogadores (equivale a distribuir as cartas de território sem os coringas). Com 42 não divisível pelo número
de jogadores, os primeiros da ordem recebem 1 território a mais. Cada território recebe **1 exército**.

**RN-04 — Ordem de jogo.** A ordem dos jogadores é **sorteada** no início da partida e se mantém até o fim.
`[DIV-02]` o legado sempre começa pelo primeiro jogador da lista.

**RN-05 — Sorteio de objetivos.** No modo Objetivo, cada jogador recebe 1 carta do baralho de objetivos (RN-50),
sorteada **sem reposição**. Cartas "Destruir" de cores ausentes na partida são excluídas do sorteio inicial e nenhum
jogador pode receber a própria cor, garantindo que **todos os jogadores comecem com objetivos 100% distintos**
(sem repetição de "24 territórios"). O objetivo é **secreto** (RN-80).

**RN-06 — Invariantes permanentes** (devem valer após qualquer comando; testar como propriedade):
- Todo território tem exatamente 1 dono e **≥ 1 exército** (exceto no instante entre conquista e ocupação, RN-34).
- Jogador sem territórios está **eliminado** e não joga mais. Jogadores que se renderam (RN-57) também estão eliminados e não jogam mais, mas seus territórios restantes permanecem no mapa como guarnição passiva até serem conquistados.
- Total de cartas no jogo = 44 (baralho + mãos + descarte).

---

## 2. Estrutura da vez (turno)

**RN-10 — Fases.** Na sua vez o jogador executa, nesta ordem:
1. `reinforce` — trocar cartas (RN-20…) e posicionar reforços (RN-11…);
2. `attack` — atacar quantas vezes quiser (RN-30…), opcional;
3. `fortify` — remanejar exércitos (RN-40…), opcional;
4. fim da vez — receber carta se conquistou (RN-26) e passar a vez.

Não se volta a uma fase anterior. Avançar de fase é uma ação explícita do jogador.

**RN-11 — Primeira rodada.** Na **primeira rodada** os jogadores **apenas recebem e posicionam reforços** —
**não há ataques**. Remanejamento na primeira rodada: **desabilitado** por padrão (configurável em `rules.firstRoundNoFortify`).
Configuração: `rules.firstRoundNoAttack = true`. `[DIV-03]` o legado permite atacar na rodada 1.

**RN-12 — Rodada.** Uma rodada termina quando todos os jogadores vivos jogaram. O contador de rodadas é público.

---

## 3. Reforços

**RN-13 — Reforço por territórios.** No início da vez: `max(3, floor(territóriosPossuídos / 2))` exércitos,
posicionáveis em **qualquer** território próprio.

**RN-14 — Bônus de continente.** Para cada continente inteiramente dominado no início da vez, o jogador recebe o bônus
da tabela abaixo. **Esses exércitos só podem ser posicionados em territórios daquele continente e devem ser posicionados
antes que as tropas livres (`free`) sejam liberadas.**
`[DIV-04]` o legado soma o bônus ao total livre.

| Continente | Territórios | Bônus |
|------------|:-----------:|:-----:|
| América do Sul | 4 | 2 |
| Oceania | 4 | 2 |
| África | 6 | 3 |
| América do Norte | 9 | 5 |
| Europa | 7 | 5 |
| Ásia | 12 | 7 |

**RN-15 — Pools de reforço.** O estado guarda reforços separados em pools: `free` (RN-13 + trocas RN-23) e
`byContinent[continentId]` (RN-14). Posicionar consome do pool compatível; a fase só pode terminar com **todos os pools zerados**.

**RN-16 — Posicionamento.** Cada comando de posicionamento informa território e quantidade (inteiro ≥ 1, ≤ pool disponível).
Desfazer posicionamento antes de sair da fase é permitido apenas se `rules.allowReinforceUndo = true` (padrão: `true` online — conveniência; não altera o resultado).

---

## 4. Cartas de território

**RN-20 — Baralho.** 44 cartas: 42 de território (cada uma com uma figura: triângulo ▲, quadrado ■ ou círculo ●) e
**2 coringas**. A cada partida, as 42 cartas de território recebem figuras **sorteadas aleatoriamente** via `RngPort`,
mantendo equilíbrio exato: **14 ▲ (`triangle`), 14 ■ (`square`), 14 ● (`circle`)**. `[DIV-10]` o legado atribui `i % 3`
fixo pela ordem da lista, sem sortear via `RngPort`.

**RN-21 — Troca válida.** 3 cartas com **figuras iguais** ou **3 figuras diferentes**. O coringa substitui qualquer figura.
Consequência útil: **qualquer mão com 5 cartas sempre contém uma troca válida.**

**RN-22 — Momento da troca.** Somente na fase `reinforce` da própria vez. Pode haver mais de uma troca na mesma vez
se o jogador tiver cartas suficientes.

**RN-23 — Valor da troca (progressão global).** O valor depende do número de trocas **já feitas na partida por todos**:
4, 6, 8, 10, 12, 15, 20, 25, 30… (após a 6ª troca, +5 a cada troca). Fórmula: `n<6 ? [4,6,8,10,12,15][n] : 15 + (n-5)*5`.
Os exércitos vão para o pool `free`.

**RN-24 — Bônus do território da carta.** Para cada carta trocada cujo território pertence ao jogador,
**+2 exércitos são colocados automaticamente naquele território**.

**RN-25 — Troca obrigatória.** Com **5 ou mais cartas** no início da fase de reforço, o jogador **deve** trocar
(repetidamente) até ficar com menos de 5 antes de posicionar exércitos.

**RN-26 — Ganho de carta.** Ao fim da fase de ataque, se o jogador conquistou **ao menos 1 território** nesta vez,
recebe **exatamente 1 carta** do topo do baralho (no máximo 1 por vez).

**RN-27 — Descarte e reembaralhamento.** Cartas trocadas vão para a pilha de **descarte**. Quando o baralho acabar,
o descarte é embaralhado e vira o novo baralho. `[DIV-05]` o legado devolve as cartas ao topo do baralho
(a próxima carta comprada é a recém-trocada).

**RN-28 — Cartas do eliminado.** Quem elimina um jogador recebe **exatamente 1 carta** aleatória dele (as demais cartas
da mão do eliminado vão para o descarte; configurável em `rules.conquerorTakesCards`, padrão `true`).
Se isso levar a 5+ cartas, a troca obrigatória (RN-25) acontece no início da próxima vez desse jogador.

---

## 5. Ataque

**RN-30 — Quem pode atacar.** Apenas na fase `attack` da própria vez, a partir de um território próprio com
**≥ 2 exércitos**, contra um território **adjacente** (grafo de `02`) de **outro** jogador.
Bloqueado na primeira rodada (RN-11). Bloqueado enquanto houver ocupação pendente (RN-34).

**RN-31 — Dados do atacante.** Escolhe de 1 a `min(3, exércitosNaOrigem − 1)` dados. Sempre fica ≥ 1 exército na origem.

**RN-32 — Dados do defensor.** Automático e simétrico ao ataque: `min(3, exércitosNoDefensor, dadosDoAtacante)` dados
(ex.: ataque com 1 dado → defesa joga com 1 dado; ataque com 2 → defesa com até 2; ataque com 3 → defesa com até 3).

**RN-33 — Resolução.** Ordenam-se os dados de cada lado em ordem decrescente e comparam-se em pares (maior com maior…),
até o menor número de dados entre os lados. Em cada par, o maior vence; **empate favorece a defesa**.
Cada par perdido remove 1 exército do lado perdedor.

**RN-34 — Conquista e ocupação.** Se o defensor fica com 0 exércitos, o território é conquistado.
O atacante **deve** mover para ele **no mínimo 1 e no máximo o número de dados usados no ataque que conquistou (≤ 3)**,
sempre deixando ≥ 1 na origem. Enquanto a ocupação não for confirmada, nenhum outro comando de jogo é aceito.
`[DIV-06]` o legado permite mover até `origem − 1`.

**RN-35 — Ataques ilimitados.** Pode-se atacar quantas vezes quiser, de qualquer território elegível, até avançar de fase.

**RN-36 — Ataque rápido (removido).** O modo "Blitz" foi removido por decisão de produto: todo combate usa rolagem
explícita de 1 a 3 dados conforme RN-31…RN-35.

**RN-37 — Aleatoriedade.** Dados são gerados **somente pelo autoritativo**, com RNG criptográfico injetado (`RngPort`),
uniformes em 1..6. Clientes nunca rolam dados.

---

## 6. Remanejamento

**RN-40 — Movimento (apenas adjacentes).** Na fase `fortify`, o único modo ativo é `rules.fortifyMode = 'adjacentOnce'`
(regra clássica Grow): tropas só podem ser remanejadas entre **dois territórios próprios diretamente adjacentes**,
quantas vezes quiser, deixando sempre ≥ 1 exército na origem.

**RN-41 — Uma vez por exército.** Em ambos os modos, cada exército só pode ser remanejado **uma vez por vez**.
Exércitos que **chegaram** a um território por remanejamento nesta vez (`fortifiedIn`) não podem sair dele de novo nesta vez.
Exércitos que entraram por **ocupação** podem ser remanejados por padrão (`rules.occupiedArmiesCanFortify = true`);
se `false`, também são contabilizados em `fortifiedIn`.

**RN-42 — Fim da vez.** Encerrar o remanejamento encerra a vez: aplica RN-26 (se ainda não aplicada), zera marcadores
de movimento e passa para o próximo jogador **vivo** na ordem (RN-04).

---

## 7. Eliminação e vitória

**RN-50 — Baralho de objetivos (14 cartas).**

| # | Tipo (`type`) | Texto |
|---|---------------|-------|
| 1 | `continents` [as, sa] | Conquistar na totalidade a Ásia e a América do Sul. |
| 2 | `continents` [as, af] | Conquistar na totalidade a Ásia e a África. |
| 3 | `continents` [na, af] | Conquistar na totalidade a América do Norte e a África. |
| 4 | `continents` [na, oc] | Conquistar na totalidade a América do Norte e a Oceania. |
| 5 | `continentsPlusOne` [eu, oc] | Conquistar na totalidade a Europa, a Oceania e mais um terceiro continente à sua escolha. |
| 6 | `continentsPlusOne` [eu, sa] | Conquistar na totalidade a Europa, a América do Sul e mais um terceiro continente à sua escolha. |
| 7 | `territories` {24, 1} | Conquistar 24 territórios à sua escolha. |
| 8 | `territories` {18, 2} | Conquistar 18 territórios e ocupar cada um deles com pelo menos 2 exércitos. |
| 9–16 | `destroy` {cor} | Destruir totalmente o império da cor alvo (8 impérios de RN-02). |

`[DIV-07]` o legado só cria objetivos "Destruir" para cores presentes e usa *roxo*.

**RN-51 — Avaliação da vitória.** A vitória é verificada **para o jogador da vez**, após **cada** comando aceito.
Ao cumprir o objetivo, ele vence **imediatamente** e a partida termina. `[DIV-08]` o legado verifica todos os jogadores.

**RN-52 — Objetivo "Destruir".** Cumprido quando o **próprio jogador** elimina o último território da cor alvo.
No sorteio inicial (RN-05), cores ausentes e a própria cor são excluídas para nunca repetir objetivos.
Se, no meio da partida, o alvo for eliminado **por outro jogador** ou **se render** (RN-57), o detentor do objetivo recebe
imediatamente um **novo objetivo secreto não utilizado** na partida (sorteado entre as cartas livres do baralho RN-50;
caso não haja nenhum objetivo livre — cenário extremo — converte-se para "Conquistar 24 territórios").
A substituição é registrada no estado (secreta).

**RN-53 — Objetivos de continentes.** "Na totalidade" = possuir **todos** os territórios do continente no momento da verificação.
"Mais um terceiro continente" = qualquer outro continente além dos nomeados.

**RN-54 — Objetivo 18×2.** Possuir ≥ 18 territórios **com ≥ 2 exércitos cada** (outros territórios podem ter 1).

**RN-55 — Eliminação.** Jogador que perde o último território é eliminado: sai da ordem, suas cartas vão ao eliminador (RN-28),
o evento `PlayerEliminated { by }` é registrado. Se restar um único jogador vivo, ele vence.

**RN-56 — Revelação.** Ao fim da partida, todos os objetivos e mãos são revelados a todos.

**RN-57 — Rendição.** Qualquer jogador humano vivo pode se render (`Surrender`) a qualquer momento da partida em andamento
(inclusive fora da sua vez), após confirmação explícita na UI:
1. O jogador é eliminado imediatamente (`alive = false`, `surrendered = true`, `eliminatedBy = null`) e sai da ordem de turnos.
2. Seus territórios permanecem no mapa como **guarnição passiva**: mantêm cor e exércitos atuais, não recebem reforços,
   não atacam e não remanejam, mas defendem normalmente (RN-32/RN-33) quando atacados.
3. Todas as cartas na mão do desistente vão para o **descarte** (preservando RN-06 = 44 cartas).
4. Qualquer jogador vivo cujo objetivo era "Destruir" a cor do desistente recebe imediatamente um novo objetivo único não
   utilizado (RN-52, `reason: 'targetSurrendered'`).
5. Se o desistente estava na vez (ou se a rendição encerrar a partida), qualquer ocupação pendente (`pendingOccupation`) é
   concluída automaticamente com o mínimo (`min`, preservando RN-06), os marcadores `fortifiedIn` são zerados e a vez passa
   para o próximo jogador vivo (RN-42).
6. Se restar apenas 1 jogador vivo, ele vence imediatamente (`reason: 'lastStanding'`, RN-55).

---

## 8. Variantes do projeto (house rules) — sempre explícitas e configuráveis

**RN-60 — Modo Dominação.** Sem objetivos secretos; vence quem possuir os 42 territórios.

**RN-61 — Objeto de configuração.** Toda variação vive em `GameRules` definido na criação da sala, imutável durante a partida
e visível a todos no lobby:

```ts
interface GameRules {
  victoryMode: 'objective' | 'domination';      // RN-50 / RN-60
  minPlayers: 2 | 3;                             // RN-01
  firstRoundNoAttack: boolean;                   // RN-11 (padrão true)
  firstRoundNoFortify: boolean;                  // RN-11 (padrão true)
  occupationMax: 'diceUsed' | 'allButOne';       // RN-34 (padrão 'diceUsed' = oficial)
  continentBonusRestricted: boolean;             // RN-14 (padrão true = oficial)
  conquerorTakesCards: boolean;                  // RN-28 (padrão true)
  fortifyMode: 'adjacentOnce';                   // RN-40 (apenas adjacentes)
  occupiedArmiesCanFortify: boolean;             // RN-41 (padrão true)
  allowReinforceUndo: boolean;                   // RN-16 (padrão true)
  turnTimeLimitSec: number | null;               // RN-71 (padrão null)
}
```

Padrões = regra oficial. Qualquer nova variante exige: novo campo aqui, novo `RN-xx`, teste e exibição no lobby.

---

## 9. Regras da sessão online

**RN-70 — Jogador desconectado.** Partida não para por desconexão. Quando chega a vez de um jogador desconectado:
aguardar `disconnectGraceSec` (padrão 60 s); depois o autoritativo **joga por ele no modo bot conservador**
(ou pula a vez, conforme configuração da sala). Ao reconectar, ele retoma o controle na próxima ação.

**RN-71 — Tempo de vez (opcional).** Se `turnTimeLimitSec` definido, ao estourar: fase atual é finalizada automaticamente
(reforços restantes distribuídos pelo bot conservador; ocupação pendente usa o mínimo).

**RN-72 — Reconexão.** O jogador é identificado por um **token secreto de sessão** (não pelo peer id). Recarregar a página
com o mesmo token recupera seu assento, cor, cartas e objetivo. Caso o jogador perca o armazenamento local (ex.: aba anônima ou troca de dispositivo) durante uma partida em andamento, pode recuperar seu assento informando o **mesmo nome exato** somente se o assento estiver desconectado/inativo e não houver duplicidade de nome — assentos ativos nunca podem ser tomados.

**RN-73 — Chat.** Disponível a qualquer momento para jogadores da sala; mensagem ≤ 120 caracteres, texto puro, com limite de taxa.

---

## 10. Visibilidade de informação

**RN-80 — Privado:** objetivo de cada jogador; cartas na mão (figura e território); ordem do baralho; conversões de objetivo (RN-52).
**RN-81 — Público:** dono e exércitos de cada território; quantidade de cartas de cada jogador; número de trocas feitas e
valor da próxima troca; fase, vez e rodada; log de ações; resultado dos dados.
**RN-82 —** Informação privada **nunca** deve ser enviada a quem não é o dono — nem "escondida na UI". Ver `05-multiplayer.md`.

---

## Rastreabilidade

Todo teste de domínio deve citar o ID no nome: `it('RN-34: ocupação limitada aos dados usados', ...)`.
Toda divergência `[DIV-xx]` tem item correspondente em `07-estado-atual.md` e tarefa em `08-proposta-de-melhorias.md`.

