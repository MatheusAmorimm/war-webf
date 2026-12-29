# 04 — Padrões de Código (Clean Code, Modularização e Fine Tuning)

> **Normativo.** Vale para humanos e IAs. Em revisão, violação destes itens bloqueia o merge.

## 1. Stack e ferramentas `[PROPOSTO — ver ADR-002]`

- **TypeScript** com `"strict": true`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `noImplicitOverride`.
- **Vite** (dev server + build), ES modules, sem CDN em produção (o Tailwind CDN do legado é só protótipo).
- **Vitest** (unitário), **fast-check** (propriedades), **Playwright** (e2e multi-cliente).
- **ESLint** (+ `eslint-plugin-boundaries` para camadas) e **Prettier**. Lint e typecheck sem warnings.
- Gerenciador: `pnpm`.

## 2. Clean Code — regras objetivas

### Nomes
- Nomes revelam intenção: `attackerDiceCount`, não `n`, `x`, `tmp`, `data2`.
- Funções são verbos (`calculateReinforcements`), booleanos são perguntas (`isAdjacent`, `hasPendingOccupation`).
- Use os termos do glossário (`00-visao-geral.md`). Não misture sinônimos (`troops` vs `armies`: o padrão é **`armies`**).
- Sem abreviações obscuras. Exceções aceitas: `id`, `rng`, `ui`, `dto`.

### Funções
- **Uma responsabilidade.** Alvo ≤ 25 linhas; acima de 40 exige justificativa.
- ≤ 3 parâmetros posicionais; mais que isso → objeto nomeado.
- Sem *flag arguments* que mudam o comportamento (`attack(isBlitz)` → `attack()` e `blitzAttack()`).
- Funções de domínio são **puras**: sem efeitos colaterais, sem ler estado global.
- *Early return* em vez de `if` aninhado.

### Módulos e arquivos
- **1 arquivo = 1 conceito.** Alvo ≤ 200 linhas; > 300 é sinal para dividir.
- Exports nomeados (sem `export default`), um `index.ts` por pasta só quando ele define a API pública da pasta.
- **Proibido estado global mutável** (`let` no topo de módulo). Estado vive em objetos instanciados na composição.
- Sem dependência circular.

### Tipos
- Proibido `any`. Use `unknown` + validação nas bordas (rede, storage).
- Uniões discriminadas para comandos, eventos, mensagens e fases (`type: 'attack'`), com `switch` exaustivo
  (`assertNever`).
- Tipos de ID *branded* (`TerritoryId`, `PlayerId`) para evitar trocar um pelo outro.
- `readonly` por padrão no domínio.

### Erros
- Fluxo **esperado** (comando inválido) → `Result` com `RuleViolation { code, rule }`. Nunca `throw` para isso.
- Fluxo **impossível** (bug) → `throw` / `assert`. Não engula exceções (`catch (_) {}` é proibido).

### Comentários
- Código autoexplicativo; comente o **porquê**, não o **o quê**.
- Referencie regras: `// RN-34: ocupação limitada aos dados do último ataque`.
- Proibido código comentado e `TODO` sem issue/ID.

### Constantes
- Sem números mágicos: `MAX_ATTACK_DICE = 3`, `MIN_REINFORCEMENT = 3`, `TRADE_VALUES = [4, 6, 8, 10, 12, 15]`.
- Textos de UI só em `presentation/i18n/pt-BR.ts`.

## 3. Segurança (obrigatório)

- **Nunca** `innerHTML`/`insertAdjacentHTML` com dados vindos de usuário ou rede. Use `textContent`, criação de nós ou um
  helper que escapa. Templates de componentes escapam por padrão.
- Sem `onclick="..."` inline no HTML; eventos via `addEventListener` ou framework.
- Toda mensagem de rede é validada por **schema** (ex.: `zod`/`valibot`) antes de virar comando. Campos desconhecidos são descartados.
- Identidade do ator vem **da conexão autenticada pelo token de sessão**, nunca de um campo `playerId` do payload.
- Números de entrada: inteiro, finito, dentro do intervalo (`Number.isSafeInteger(x) && x >= 1 && x <= max`).
- Rate limit simples por conexão no autoritativo (ex.: 20 comandos/s, 1 msg de chat/s).
- Aleatoriedade de jogo: `crypto.getRandomValues` (nunca `Math.random`) via `RngPort`.

## 4. Testes

- **Domínio: cobertura ≥ 90%** de linhas e 100% dos `RN-xx` implementados (cada regra tem ao menos um teste nomeado com o ID).
- Testes de **propriedade** (fast-check) para invariantes RN-06:
  conservação de exércitos (exceto perdas de combate e reforços), nenhum território com 0 exércitos fora de ocupação,
  44 cartas no total, adjacência simétrica.
- `SeededRng` para testes determinísticos e **replays dourados** (partida gravada → mesmo resultado).
- Aplicação: projeção nunca vaza segredos (teste para cada jogador × cada campo privado).
- E2E: 2 contextos de navegador na mesma sala, partida curta com seed fixa.
- Teste quebrou por mudança de regra? Atualize `01` primeiro, depois o teste, depois o código.

## 5. Fine tuning — performance e qualidade de execução

### Orçamentos (verificados em CI quando possível)
| Item | Orçamento |
|------|-----------|
| JS inicial (lobby), gzip | ≤ 120 KB |
| Chunk do mapa 3D (Three.js + renderer), gzip, *lazy* | ≤ 250 KB |
| Geodados `board.geo.json`, gzip | ≤ 350 KB |
| Triângulos do mapa 3D | ≤ 200 k |
| Draw calls por quadro | ≤ 80 |
| Quadro em notebook médio (iGPU) | ≤ 16 ms (60 fps); celular médio ≥ 30 fps |
| Aplicar comando no domínio | ≤ 1 ms (exceto blitz longa ≤ 5 ms) |
| Mensagem de rede típica | ≤ 2 KB (eventos), snapshot ≤ 20 KB |

### Práticas
- **Render sob demanda**: o canvas 3D só renderiza quando algo mudou ou há animação ativa (sem loop infinito ocioso).
- **Atualização incremental**: a UI recebe eventos/diffs e atualiza só o que mudou (nada de recriar a lista inteira via `innerHTML` a cada ação).
- Three.js: geometria por território criada **uma vez**; mudança de dono troca só cor/uniform; tokens de tropas com `InstancedMesh`;
  `dispose()` de geometrias/materiais/texturas ao sair; `devicePixelRatio` limitado a 2; sombras com mapa único e estático.
- Geodados: simplificados e quantizados **no build**, nunca em runtime.
- Rede: enviar **eventos** e versão; snapshot completo só na entrada/reconexão.
- Carregamento: lobby carrega rápido; Three.js e geodados via `import()` dinâmico ao entrar no jogo, com prefetch no lobby.
- Medir antes de otimizar: use o painel de performance e `renderer.info`; registre ganhos no PR.

## 6. Git e PR

- Conventional Commits. PR pequeno e focado (≤ ~400 linhas de diff quando possível).
- PR descreve: o quê, por quê, `RN-xx` afetados, como testar, impacto em performance.
- Checklist obrigatório: [`checklist-pr.md`](checklist-pr.md).

## 7. Anti-padrões explicitamente proibidos (vistos no legado)

| Anti-padrão | Substituir por |
|-------------|----------------|
| Arquivo único de 2.500 linhas misturando HTML, CSS, regras, rede e UI | Estrutura modular de `03-arquitetura.md` |
| Variáveis globais (`let fullGameState`, `let peer`…) | Instâncias injetadas na composição |
| Motor de regras chamando `addLog`, `broadcast`, `renderGame` | Domínio retorna eventos; sessão publica; UI renderiza |
| `onclick="fn()"` no HTML | `addEventListener` / componentes |
| `innerHTML` com nome/chat | `textContent` / escape |
| `executeGameAction(msg.playerId, ...)` | ator resolvido pela conexão |
| `Math.random()` para dados | `RngPort` criptográfico |
| `catch (_) {}` | tratar ou propagar |
| Corrigir simetria do grafo em runtime | dados corretos + teste |
| `document.execCommand('copy')` | `navigator.clipboard.writeText` |

