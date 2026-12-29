# 09 — Mapa 3D com Contornos Oficiais do Mapa-Múndi

> **Normativo (Aceito)** — ver [ADR-003](adr/ADR-003-mapa-3d-threejs-natural-earth.md) e [ADR-004](adr/ADR-004-dados-canonicos-e-desacoplamento-geometria.md).
> Define a fonte cartográfica, o mapeamento dos 42 territórios para polígonos reais, o pipeline offline de build,
> a arquitetura Three.js, o fallback 2D e os orçamentos de performance.

---

## 1. Visão e Princípio Fundamental

- **Geometria ≠ Regra.** O grafo de adjacência em `src/domain/board/classic-board.ts` ([`02-mapa-e-territorios.md`](02-mapa-e-territorios.md)) é a **única verdade** de jogabilidade. Os contornos geográficos oficiais do mapa-múndi servem exclusivamente para desenhar o tabuleiro.
  - Uma fronteira real na geografia que **não** está no grafo **não** permite ataque nem remanejamento.
  - Uma aresta do grafo que **não** compartilha fronteira terrestre no mapa vira uma **rota marítima desenhada**.
- **Por que mesa tática 3D em vez de globo esférico?**
  Em um jogo de estratégia por turnos como WAR, o jogador precisa enxergar **todos os 42 territórios, frentes de batalha, bônus de continentes e rotas intercontinentais simultaneamente**. Um globo esconde metade do planeta a cada instante. Por isso o formato alvo é um **tabuleiro/mesa tática 3D plana em relevo**, com continentes extrudados, chanfro metálico/cartográfico, oceano estilizado e câmera inclinada com órbita controlada.

---

## 2. Fonte Geográfica Oficial e Licenciamento

| Camada | Dataset | Uso | Licença |
|--------|---------|-----|---------|
| Países | **Natural Earth `50m`** (`ne_50m_admin_0_countries`) | Maioria dos países e ilhas | Domínio Público (sem chave de API, uso livre) |
| Estados/Províncias | **Natural Earth `50m`** (`ne_50m_admin_1_states_provinces`) | Recortes sub-nacionais obrigatórios (Alasca, Canadá, EUA, Rússia, Indonésia/Malásia) | Domínio Público |

> **Por que `50m` e não `110m` ou `10m`?**
> `110m` perde detalhes reconhecíveis de ilhas e penínsulas (Japão, Islândia, Madagascar, Indonésia).
> `10m` é pesado demais para web (dezenas de MB). `50m` entrega contornos oficiais fiéis que, após simplificação com preservação topológica, cabem com folga no orçamento de **≤ 350 KB gzip** ([`04-padroes-de-codigo.md`](04-padroes-de-codigo.md)).

---

## 3. Mapeamento Canônico dos 42 Territórios → Polígonos Reais

O arquivo declarativo `tools/geo/territory-mapping.json` deve implementar o agrupamento abaixo. Quando um país real é dividido entre vários territórios do WAR, o recorte usa divisões `admin_1` (preferencial) ou cortes meridianos/paralelos explícitos.

### América do Norte (`na` — 9 territórios)

| `TerritoryId` | Origem Geográfica (Natural Earth `50m`) | Tipo de Recorte |
|---------------|-----------------------------------------|-----------------|
| `alasca` | EUA — estado do Alasca | `admin_1` |
| `mackenzie` | Canadá — Yukon, Northwest Territories e Nunavut (exceto ilhas árticas extremas se prejudicarem leitura) | `admin_1` |
| `groenlandia` | Groenlândia (`GRL`) | `admin_0` |
| `vancouver` | Canadá — British Columbia, Alberta, Saskatchewan | `admin_1` |
| `ottawa` | Canadá — Manitoba, Ontario | `admin_1` |
| `labrador` | Canadá — Quebec, Newfoundland and Labrador, províncias atlânticas (NB, NS, PE) | `admin_1` |
| `california` | EUA — estados contíguos a oeste do meridiano/fronteira TX-OK-KS-NE-SD-ND (incl. WA, OR, CA, NV, ID, MT, WY, UT, AZ, CO, NM) | `admin_1` |
| `novayork` | EUA — estados contíguos a leste (TX, OK, KS, NE, SD, ND e todos a leste até ME/FL) | `admin_1` |
| `mexico` | México + América Central (Belize, Guatemala, Honduras, El Salvador, Nicarágua, Costa Rica, Panamá) | `admin_0` |

### América do Sul (`sa` — 4 territórios)

| `TerritoryId` | Origem Geográfica (Natural Earth `50m`) | Tipo de Recorte |
|---------------|-----------------------------------------|-----------------|
| `venezuela` | Venezuela, Colômbia, Guiana, Suriname, Guiana Francesa (e Caribe opcional se visível) | `admin_0` |
| `peru` | Equador, Peru, Bolívia, norte/centro do Chile (opcionalmente todo o Chile ou separado abaixo) | `admin_0` |
| `brasil` | Brasil | `admin_0` |
| `argentina` | Argentina, Uruguai, Paraguai, Chile | `admin_0` |

### Europa (`eu` — 7 territórios)

| `TerritoryId` | Origem Geográfica (Natural Earth `50m`) | Tipo de Recorte |
|---------------|-----------------------------------------|-----------------|
| `islandia` | Islândia | `admin_0` |
| `inglaterra` | Reino Unido, Irlanda | `admin_0` |
| `suecia` | Noruega, Suécia, Finlândia | `admin_0` |
| `franca` | França, Espanha, Portugal, Itália, Suíça (padrão WAR Grow: bloco ibero-franco-italiano) | `admin_0` |
| `alemanha` | Alemanha, Dinamarca, Países Baixos, Bélgica, Luxemburgo, Áustria, República Tcheca | `admin_0` |
| `polonia` | Polônia, Eslováquia, Hungria, Romênia, Bulgária, Grécia, ex-Iugoslávia, Albânia, Moldávia, Ucrânia ocidental, Estados Bálticos, Bielorrússia (ajustar leste com Moscou) | `admin_0` / recorte |
| `moscou` | Rússia europeia (a oeste dos Montes Urais / ~60°E) + parte leste da Ucrânia/Bielorrússia conforme recorte estético | `admin_1` (Rússia) |

### África (`af` — 6 territórios)

| `TerritoryId` | Origem Geográfica (Natural Earth `50m`) | Tipo de Recorte |
|---------------|-----------------------------------------|-----------------|
| `argelia` | Marrocos, Saara Ocidental, Argélia, Tunísia, Mauritânia, Mali, Níger, Senegal, Gâmbia, Guiné-Bissau, Guiné, Serra Leoa, Libéria, Costa do Marfim, Gana, Togo, Benim, Burquina Fasso, Nigéria | `admin_0` |
| `egito` | Líbia, Egito | `admin_0` |
| `congo` | Camarões, Guiné Equatorial, Gabão, Rep. do Congo, Rep. Dem. do Congo, Rep. Centro-Africana, Chade (parte sul), Angola | `admin_0` |
| `sudao` | Sudão, Sudão do Sul, Eritreia, Djibuti, Etiópia, Somália, Quênia, Uganda, Tanzânia, Ruanda, Burundi | `admin_0` |
| `africasul` | África do Sul, Namíbia, Botsuana, Zimbábue, Zâmbia, Malaui, Moçambique, Lesoto, Essuatíni | `admin_0` |
| `madagascar` | Madagascar | `admin_0` |

### Ásia (`as` — 12 territórios)

| `TerritoryId` | Origem Geográfica (Natural Earth `50m`) | Tipo de Recorte |
|---------------|-----------------------------------------|-----------------|
| `omsk` | Rússia — Urais / Sibéria Ocidental (~60°E a ~85°E) + norte do Cazaquistão (se esteticamente alinhado) | `admin_1` |
| `dudinka` | Rússia — Sibéria Central (~85°E a ~110°E, faixa norte) | `admin_1` |
| `siberia` | Rússia — Iacútia/Sibéria Oriental (~110°E a ~140°E, faixa norte) | `admin_1` |
| `vladivostok` | Rússia — Extremo Oriente (~140°E a ~180°E, incl. Kamchatka, Chukotka, Primorsky) + Península da Coreia | `admin_1` + `admin_0` |
| `aral` | Cazaquistão, Uzbequistão, Turcomenistão, Quirguistão, Tajiquistão, Afeganistão | `admin_0` |
| `mongolia` | Mongólia (e ajuste de fronteira norte com `dudinka`/`omsk` se necessário) | `admin_0` |
| `tchita` | Rússia — Transbaikalia/Buriácia/Amur (faixa sul entre ~105°E e ~135°E) | `admin_1` |
| `orientemedio` | Turquia, Chipre, Síria, Líbano, Israel, Palestina, Jordânia, Iraque, Irã, Arábia Saudita, Iêmen, Omã, Emirados Árabes, Catar, Bahrein, Kuwait | `admin_0` |
| `india` | Paquistão, Índia, Sri Lanka, Nepal, Butão, Bangladesh | `admin_0` |
| `china` | China, Taiwan | `admin_0` |
| `japao` | Japão | `admin_0` |
| `vietna` | Mianmar, Tailândia, Laos, Camboja, Vietnã, Malásia peninsular | `admin_0` |

### Oceania (`oc` — 4 territórios)

| `TerritoryId` | Origem Geográfica (Natural Earth `50m`) | Tipo de Recorte |
|---------------|-----------------------------------------|-----------------|
| `sumatra` | Indonésia ocidental — Sumatra, Java, Bali, pequenas ilhas a oeste | `admin_1` |
| `borneu` | Ilha de Bornéu (Indonésia/Kalimantan + Malásia oriental + Brunei) + Filipinas + Sulawesi | `admin_1` + `admin_0` |
| `novaguine` | Ilha de Nova Guiné (Papua Ocidental + Papua-Nova Guiné) + Molucas | `admin_1` + `admin_0` |
| `australia` | Austrália, Tasmânia, Nova Zelândia | `admin_0` |

> **Nota de legibilidade:** O mapeamento exato de `admin_1` e pequenos ajustes de ilhas são refinados em `tools/geo/territory-mapping.json` sem alterar `src/domain/board/classic-board.ts`. A Antártida é sempre omitida.

---

## 4. Pipeline Offline de Geodados (`tools/geo/`)

Os dados geográficos **nunca** são baixados, projetados ou simplificados em tempo de execução no navegador. Tudo é pré-processado em build (`pnpm geo:build`):

```mermaid
flowchart LR
  NE["Natural Earth 50m<br/>(admin_0 + admin_1)"] --> F["1. Filtrar<br/>(sem Antártida / micro-ilhas)"]
  MAP["territory-mapping.json"] --> D["2. Agrupar & Dissolver<br/>(TopoJSON / mapshaper)"]
  F --> D
  D --> P["3. Projetar<br/>(Natural Earth ou Robinson)"]
  P --> S["4. Simplificar Arcos<br/>(Visvalingam-Whyatt)"]
  S --> L["5. Âncoras Internas<br/>(polylabel)"]
  L --> Q["6. Quantizar & Exportar"]
  Q --> G["assets/geo/board.geo.json"]
  Q --> M["assets/geo/board.meta.json"]
```

1. **Filtragem**: remove Antártida, territórios ultramarinos distantes fora do enquadramento e ilhas com área menor que o limiar visual (mantendo ilhas icônicas como Islândia, Japão, Madagascar, Grã-Bretanha, Irlanda, Nova Zelândia, Sumatra, Bornéu, Nova Guiné, Tasmânia).
2. **Dissolve com preservação topológica**: converte para TopoJSON (`topojson-server` / `mapshaper`), faz *dissolve* das fronteiras internas por `TerritoryId` (`topojson.merge`) e mantém os arcos compartilhados entre territórios vizinhos. **Resultado: zero fendas e zero sobreposição entre fronteiras.**
3. **Projeção cartográfica**: usar projeção **Natural Earth** ou **Robinson** (centralizada em `lon ≈ 10°`, ajustada para bom balanço visual entre Alasca e Vladivostok).
   - **Por que não Mercator pura?** Mercator infla Groenlândia, Canadá e Sibéria de forma desproporcional, espremendo Europa, África e América do Sul e desperdiçando metade da tela no oceano ártico.
4. **Simplificação topológica**: algoritmo **Visvalingam-Whyatt** aplicado sobre os **arcos compartilhados** (antes da conversão para polígonos finais), preservando exatamente os encaixes entre vizinhos e respeitando o orçamento de vértices/triângulos.
5. **Âncoras de rótulos e tropas (`polylabel`)**: calcula o *pole of inaccessibility* (ponto interno mais distante da costa) sobre o maior polígono de cada território. Evita que centróides simples caiam no mar em territórios côncavos ou arquipélagos (ex.: Japão, Vietnã, Indonésia).
6. **Quantização e saída**:
   - `assets/geo/board.geo.json`: TopoJSON quantizado (ou GeoJSON pré-projetado em coordenadas normalizadas de tabuleiro) — **alvo ≤ 350 KB gzip**.
   - `assets/geo/board.meta.json`:
     - `bounds` globais do tabuleiro e por continente;
     - `anchor: [x, y]` e `bbox` por `TerritoryId` (para posicionar fichas, labels e foco de câmera);
     - `seaRoutes`: lista gerada na etapa de validação (§5), com pontos de controle para curvas Bézier e flag `wrap: true` para `alasca ↔ vladivostok`.

---

## 5. Validação Automática e Derivação de Rotas Marítimas

O script `pnpm geo:verify` roda no build (e em CI) comparando `assets/geo/` contra `src/domain/board/classic-board.ts`:

- **Integridade de IDs**: exatamente os **42 IDs** canônicos presentes — nenhum faltando, nenhum extra.
- **Qualidade geométrica**: zero polígonos vazios, zero coordenadas `NaN`/`Infinity`, área positiva e orientação de anéis válida (anti-horário para exterior, horário para furos — exigência de triangulação limpa com Earcut/Three.js).
- **Âncoras**: toda âncora `[x, y]` deve estar **estritamente dentro** de um polígono do seu respectivo território.
- **Derivação automática de rotas marítimas** (referenciada em [`02-mapa-e-territorios.md`](02-mapa-e-territorios.md) §4):
  1. Inspeção dos arcos compartilhados do TopoJSON define o conjunto de pares com fronteira terrestre real.
  2. Para cada aresta `{A, B}` do grafo canônico em `classic-board.ts`:
     - Se `{A, B}` **não** compartilha arco terrestre → é emitida em `board.meta.json.seaRoutes` com os pontos costeiros mais próximos entre `A` e `B` (ou bordas oeste/leste do mapa no caso `alasca ↔ vladivostok` com `wrap: true`).
  3. O script também emite um relatório informativo de pares que têm fronteira terrestre real mas **não** são adjacentes no grafo (para reforçar visualmente a separação com borda espessa/oceânica e nunca confundir o jogador).
- **Orçamento**: falha se `board.geo.json` gzipado ultrapassar 350 KB ou se a contagem de triângulos estimada ultrapassar 200k.

---

## 6. Arquitetura da Cena 3D (`src/presentation/map3d/`)

Implementa a porta `MapRendererPort` definida em [`03-arquitetura.md`](03-arquitetura.md) §6. A UI e o domínio nunca importam Three.js.

### Direção visual aprovada: estilo misto tabuleiro + militar
- **Moldura e mesa de guerra:** borda sutil em madeira escura com filetes de latão escovado, remetendo ao tabuleiro físico.
- **Oceano tático:** azul-petróleo/ardósia profundo com batimetria suave nas costas e grade cartográfica náutica discreta.
- **Continentes e territórios:** extrusão física em relevo com acabamento acetinado tático (sem plástico brilhante), chanfro suave e filete colorido/metálico ao redor de cada continente.
- **Fichas e rotas:** peças 3D estilo ficha militar (disco/puck chanfrado com emblema e número nítido) e rotas marítimas tracejadas em estilo carta náutica.

### Componentes da cena

| Camada | Implementação Three.js | Detalhes visuais e técnicos |
|--------|------------------------|-----------------------------|
| **Base / Oceano** | Plano estilizado + `ShaderMaterial` leve | Gradiente de oceano profundo com halo de batimetria perto das costas, grade cartográfica discreta e moldura de mesa tática |
| **Territórios 3D** | `ExtrudeGeometry` (ou extrusão customizada + Earcut) | Um `Mesh` por território (criado 1× no `mount()`), espessura base + chanfro (`bevel`) sutil. Mudança de dono altera apenas cor/emissivo do material |
| **Contornos** | `LineSegments` / linhas elevadas (`y + ε`) | Borda fina interna entre territórios e borda **mais destacada com a cor do continente** ao redor do perímetro externo de cada continente |
| **Rotas Marítimas** | `QuadraticBezierCurve3` + linha tracejada animada | Arcos suaves sobre o oceano ligando os pontos costeiros; rotas de `alasca ↔ vladivostok` terminam nas bordas oeste/leste com marcador de continuidade. Brilham quando o território de origem está selecionado |
| **Tropas / Fichas** | `InstancedMesh` + badges numéricos (`CSS2DRenderer` ou sprites em atlas) | Base/disco 3D colorido por dono em **1 draw call** (`InstancedMesh`) + número de exércitos e nome legível escalando suavemente com o zoom |
| **Iluminação** | `HemisphereLight` + `DirectionalLight` principal + luz de recorte sutil | Sombras com mapa estático único (sem recalcular toda frame quando nada move) |

### Câmera e controles

- `OrbitControls` configurado para sensação de **mesa de guerra**:
  - `minPolarAngle ≈ 20°` e `maxPolarAngle ≈ 65°` (nunca entra debaixo da mesa nem fica totalmente travado).
  - `enablePan = true` com limites (`clamp`) para não perder o mapa de vista.
  - Zoom suave (`enableDamping`) com foco no cursor e limites `minDistance`/`maxDistance`.
  - Ações rápidas: resetar câmera (enquadramento geral) e focar continente/combate (interpolação curta e opcional).

### Interação e feedback visual

- **Raycasting otimizado**: testa apenas os meshes dos 42 territórios (nunca oceano/bordas/labels) e apenas em `pointermove`/`pointerdown` com throttle.
- **Hover**: elevação suave do território (`y` interpolado) + realce sutil de brilho.
- **Seleção e alvos**:
  - Território selecionado: elevação fixa + contorno branco brilhante.
  - Alvos válidos de ataque: contorno/halo pulsante **vermelho** + rota destacada.
  - Alvos válidos de remanejamento: contorno/halo pulsante **ciano** + rota destacada.
- **Efeitos pontuais (`playEffect`)**:
  - `attack`: arco/pulso luminoso da origem até o destino + leve tremor de impacto.
  - `conquest`: flash na cor do conquistador + onda expansiva na base do território.
  - `reinforce`: pulso vertical rápido no território reforçado.

---

## 7. Fine Tuning, Orçamentos e Fallback 2D

Alinhado com [`04-padroes-de-codigo.md`](04-padroes-de-codigo.md) §5:

| Métrica | Orçamento | Estratégia |
|---------|-----------|------------|
| Chunk `map3d` (Three.js + renderer), gzip | ≤ 250 KB | Importação dinâmica (`import()`) ao entrar na partida; prefetch silencioso no lobby |
| `board.geo.json`, gzip | ≤ 350 KB | TopoJSON quantizado + Visvalingam-Whyatt no build |
| Triângulos totais | ≤ 200 k | Simplificação no build + bevel de 1 segmento |
| Draw calls por quadro | ≤ 80 | 42 territórios + `InstancedMesh` de tokens + linhas agrupadas por continente |
| Quadro (desktop iGPU / celular médio) | ≤ 16 ms (60 fps) / ≥ 30 fps | `devicePixelRatio` limitado a 2; sombras estáticas |

### Render sob demanda (crucial para economia de bateria/GPU)
- **Proibido** `requestAnimationFrame` rodando continuamente com a cena parada.
- Um único método `requestRender()` agenda o próximo quadro somente quando:
  - o estado visual do jogo muda;
  - o usuário move/gira/dá zoom na câmera (damping ativo);
  - existe animação ou efeito ativo (`playEffect`, pulso de alvos).
- `dispose()` completo de geometrias, materiais, texturas, listeners e `WebGLRenderer` ao sair da tela do jogo.

### Qualidade adaptativa e Fallback 2D (`src/presentation/map2d/`)
- Seletor de qualidade nas configurações: **Alta (3D)**, **Média (3D sem sombras/bevel simples)** e **Leve (2D SVG)**.
- Se o navegador não suportar WebGL2 ou sofrer perda de contexto (`webglcontextlost`), a aplicação cai automaticamente para `map2d` — um renderizador SVG que implementa a **mesma porta `MapRendererPort`** e consome o **mesmo `assets/geo/board.geo.json`**, garantindo contornos reais do mapa-múndi mesmo em dispositivos fracos ou sem aceleração 3D.

