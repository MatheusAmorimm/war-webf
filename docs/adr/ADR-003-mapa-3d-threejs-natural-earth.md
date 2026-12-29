# ADR-003 — Mapa 3D em Mesa Tática com Three.js, Natural Earth 50m e Fallback SVG

- **Status:** Aceito
- **Data:** 2026-12-23

## Contexto

O protótipo legado usa polígonos retangulares desenhados à mão (4–5 pontos por território) em SVG. O objetivo do projeto é
exibir os **continentes desenhados em 3D com contornos oficiais do mapa-múndi**, mantendo ótima performance em
notebooks médios/celulares e total legibilidade tática de todos os 42 territórios.

## Decisão

- Usar **Three.js** (`src/presentation/map3d/`) atrás da porta `MapRendererPort`.
- Formato visual: **mesa tática 3D em relevo** (extrusão dos polígonos reais com chanfro, câmera inclinada com `OrbitControls` limitado), e não globo esférico, com **estilo misto tabuleiro + militar** (moldura madeira escura/latão, oceano azul-petróleo com grade náutica, continentes acetinados e fichas militares).
- Fonte cartográfica: **Natural Earth `50m`** (`admin_0` + `admin_1`, domínio público), pré-processada **offline** em `tools/geo/` (TopoJSON/dissolve sem fendas, projeção Natural Earth ou Robinson, simplificação Visvalingam-Whyatt, âncoras via `polylabel`).
- Carregamento *lazy* do chunk 3D + geodados (`board.geo.json` ≤ 350 KB gzip) e render **sob demanda** (`requestRender()`).
- Manter **fallback 2D SVG** (`src/presentation/map2d/`) consumindo o mesmo `assets/geo/board.geo.json` e a mesma porta `MapRendererPort`.

## Alternativas consideradas

- **Globo 3D esférico:** bonito visualmente, mas esconde metade dos territórios e dificulta leitura de continentes e rotas estratégicas durante a partida.
- **CesiumJS / Mapbox / Leaflet:** pesados demais, orientados a tiles de mapa ao vivo (exigem rede/chaves de API ou distorcem estética de tabuleiro).
- **Natural Earth `110m` / `10m`:** `110m` simplifica demais ilhas (Japão, Islândia, Indonésia); `10m` excede o orçamento de bundle web.
- **Mercator pura:** distorção extrema das regiões polares (Groenlândia/Sibéria).

## Consequências

- **Ganhos:** contornos oficiais reconhecíveis, zero fendas entre territórios vizinhos, 60 fps em desktop médio com render sob demanda, fallback leve para dispositivos sem WebGL2.
- **Custos:** requer um pipeline offline `tools/geo/` e ajuste fino do mapeamento `territory-mapping.json` para recortes sub-nacionais (Alasca, Canadá, EUA, Rússia, Indonésia).

