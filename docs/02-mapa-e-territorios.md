# 02 — Mapa, Territórios e Dados Canônicos do Tabuleiro

> **Normativo (dados).** Os valores abaixo são o contrato do jogo. No código, vivem **apenas** em
> `src/domain/board/` (ex.: `classic-board.ts`) e são importados por todo o resto.
> IDs são usados em rede e em saves: **nunca renomeie um ID**. Para mudar adjacências, crie uma ADR.

## 1. Continentes

| ID | Nome | Territórios | Bônus (RN-14) | Cor de borda (tema UI) |
|----|------|:-----------:|:-------------:|------------------------|
| `na` | América do Norte | 9 | 5 | `#f97316` |
| `sa` | América do Sul | 4 | 2 | `#10b981` |
| `eu` | Europa | 7 | 5 | `#38bdf8` |
| `af` | África | 6 | 3 | `#f59e0b` |
| `as` | Ásia | 12 | 7 | `#f43f5e` |
| `oc` | Oceania | 4 | 2 | `#a855f7` |

> A cor de borda é tema visual (pode mudar sem ADR); o resto é regra.

## 2. Territórios e adjacências

As **figuras das cartas** (▲ = `triangle`, ■ = `square`, ● = `circle`) **não são fixas** no tabuleiro: conforme
`RN-20`, a cada partida o setup sorteia aleatoriamente via `RngPort` exatamente **14 ▲, 14 ■ e 14 ●** entre os 42 territórios
(mais 2 coringas = 44 cartas). Por isso `TerritoryDef` não armazena `cardShape`.

### América do Norte (`na`)

| ID | Nome | Adjacentes |
|----|------|------------|
| `alasca` | Alasca | mackenzie, vancouver, **vladivostok** |
| `mackenzie` | Mackenzie | alasca, vancouver, ottawa, groenlandia |
| `groenlandia` | Groenlândia | mackenzie, ottawa, labrador, **islandia** |
| `vancouver` | Vancouver | alasca, mackenzie, ottawa, california |
| `ottawa` | Ottawa | mackenzie, groenlandia, vancouver, labrador, california, novayork |
| `labrador` | Labrador | groenlandia, ottawa, novayork |
| `california` | Califórnia | vancouver, ottawa, novayork, mexico |
| `novayork` | Nova York | ottawa, labrador, california, mexico |
| `mexico` | México | california, novayork, **venezuela** |

### América do Sul (`sa`)

| ID | Nome | Adjacentes |
|----|------|------------|
| `venezuela` | Venezuela | **mexico**, peru, brasil |
| `peru` | Peru | venezuela, brasil, argentina |
| `brasil` | Brasil | venezuela, peru, argentina, **argelia** |
| `argentina` | Argentina | peru, brasil |

### Europa (`eu`)

| ID | Nome | Adjacentes |
|----|------|------------|
| `islandia` | Islândia | **groenlandia**, inglaterra, suecia |
| `inglaterra` | Inglaterra | islandia, suecia, franca, alemanha |
| `suecia` | Suécia | islandia, inglaterra, alemanha, moscou |
| `franca` | França | inglaterra, alemanha, polonia, **argelia**, **egito** |
| `alemanha` | Alemanha | inglaterra, suecia, franca, polonia, moscou |
| `polonia` | Polônia | franca, alemanha, moscou, **egito**, **orientemedio** |
| `moscou` | Moscou | suecia, alemanha, polonia, **omsk**, **aral**, **orientemedio** |

### África (`af`)

| ID | Nome | Adjacentes |
|----|------|------------|
| `argelia` | Argélia | **brasil**, **franca**, egito, congo, sudao |
| `egito` | Egito | **polonia**, **franca**, argelia, congo, sudao, **orientemedio** |
| `congo` | Congo | argelia, egito, sudao, africasul |
| `sudao` | Sudão | argelia, egito, congo, africasul, madagascar |
| `africasul` | África do Sul | congo, sudao, madagascar |
| `madagascar` | Madagascar | sudao, africasul |

### Ásia (`as`)

| ID | Nome | Adjacentes |
|----|------|------------|
| `omsk` | Omsk | **moscou**, dudinka, mongolia, aral, china |
| `dudinka` | Dudinka | omsk, siberia, tchita, mongolia |
| `siberia` | Sibéria | dudinka, vladivostok, tchita |
| `vladivostok` | Vladivostok | siberia, tchita, china, japao, **alasca** |
| `aral` | Aral | **moscou**, omsk, china, india, orientemedio |
| `mongolia` | Mongólia | omsk, dudinka, tchita, china |
| `tchita` | Tchita | dudinka, siberia, vladivostok, mongolia, china |
| `orientemedio` | Oriente Médio | **polonia**, **moscou**, **egito**, aral, india |
| `india` | Índia | orientemedio, aral, china, vietna, **sumatra** |
| `china` | China | omsk, aral, mongolia, tchita, vladivostok, india, vietna, japao |
| `japao` | Japão | vladivostok, china |
| `vietna` | Vietnã | india, china, **borneu** |

### Oceania (`oc`)

| ID | Nome | Adjacentes |
|----|------|------------|
| `sumatra` | Sumatra | **india**, australia |
| `borneu` | Bornéu | **vietna**, novaguine, australia |
| `novaguine` | Nova Guiné | borneu, australia |
| `australia` | Austrália | sumatra, borneu, novaguine |

**Negrito** = fronteira intercontinental.

## 3. Invariantes do grafo (testar automaticamente)

- 42 territórios; contagem por continente conforme tabela da seção 1.
- **84 arestas**, todas **simétricas** (se A→B então B→A). O código **não** deve "consertar" simetria em runtime
  (o legado faz isso); a simetria é verificada por teste.
- Grafo **conexo**.
- Nenhuma aresta de um território para ele mesmo; nenhum ID desconhecido.

`[VERIFICAR]` Algumas arestas variam entre edições do tabuleiro físico (ex.: `groenlandia–ottawa`, `alemanha–moscou`,
`polonia–egito`, `franca–polonia`). O grafo acima é o **canônico do projeto** até que o dono confirme com o tabuleiro.

## 4. Ligações marítimas (desenho)

Arestas do grafo **sem fronteira terrestre** no mapa geográfico são desenhadas como rotas marítimas tracejadas.
A lista é **derivada automaticamente** no build do mapa (ver `09-mapa-3d.md` §5), mas espera-se no mínimo:

`groenlandia–islandia`, `islandia–inglaterra`, `islandia–suecia`, `inglaterra–franca`, `inglaterra–alemanha`,
`inglaterra–suecia`, `brasil–argelia`, `franca–argelia`, `franca–egito`, `polonia–egito`, `africasul–madagascar`, `sudao–madagascar`,
`india–sumatra`, `vietna–borneu`, `sumatra–australia`, `borneu–australia`, `novaguine–australia`, `borneu–novaguine`,
`japao–vladivostok`, `japao–china`, `alasca–vladivostok` (atravessa a borda do mapa — "wrap").

## 5. Formato no código (alvo)

```ts
// src/domain/board/types.ts
export type ContinentId = 'na' | 'sa' | 'eu' | 'af' | 'as' | 'oc';
export type CardShape = 'triangle' | 'square' | 'circle';

export interface ContinentDef { id: ContinentId; name: string; bonus: number; }
export interface TerritoryDef {
  id: TerritoryId;            // slug estável
  name: string;               // nome exibido (pt-BR)
  continent: ContinentId;
  neighbors: readonly TerritoryId[];
}
export interface BoardDef {
  id: 'classic-42';
  continents: readonly ContinentDef[];
  territories: readonly TerritoryDef[];
}
```

- Coordenadas de desenho (polígonos, centróides, posição de rótulos/tokens) **não pertencem ao domínio**:
  ficam no asset gerado `board.geo.json` + `board.meta.json` consumido pela apresentação (ver `09`).
- O `BoardDef` é `readonly`/congelado (`Object.freeze`) e exposto com índices auxiliares pré-calculados
  (`territoriesByContinent`, `neighborSet`) para consultas O(1).

