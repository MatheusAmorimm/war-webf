# Documentação — WAR Tático

Índice e ordem de leitura. Se você é uma IA, comece por [`../AGENTS.md`](../AGENTS.md).

| Arquivo | Conteúdo | Tipo |
|---------|----------|------|
| [00-visao-geral.md](00-visao-geral.md) | Produto, público, objetivos, escopo, glossário | Contexto |
| [01-regras-de-negocio.md](01-regras-de-negocio.md) | **Regras oficiais do WAR + variantes do projeto (IDs `RN-xx`)** | **Normativo** |
| [02-mapa-e-territorios.md](02-mapa-e-territorios.md) | 42 territórios, continentes, adjacências, rotas marítimas, formas das cartas | **Normativo (dados)** |
| [03-arquitetura.md](03-arquitetura.md) | Clean Architecture, camadas, pastas, fluxo de comandos | **Normativo** |
| [04-padroes-de-codigo.md](04-padroes-de-codigo.md) | Clean Code, TypeScript, modularização, performance (fine tuning), testes | **Normativo** |
| [05-multiplayer.md](05-multiplayer.md) | Modelo autoritativo, protocolo de mensagens, segredos, reconexão | **Normativo** |
| [06-bots.md](06-bots.md) | Contrato e heurísticas da IA dos bots | Normativo |
| [07-estado-atual.md](07-estado-atual.md) | Mapa do código legado e bugs/divergências conhecidos | Diagnóstico |
| [08-proposta-de-melhorias.md](08-proposta-de-melhorias.md) | Roadmap priorizado de melhorias de código e jogo | Proposta |
| [09-mapa-3d.md](09-mapa-3d.md) | Especificação do mapa 3D com contornos geográficos reais | **Normativo (proposto)** |
| [10-supabase-contas.md](10-supabase-contas.md) | Contas, histórico, conquistas e amigos via Supabase | Guia / Arquitetura |
| [11-deploy-dev-prod-vercel.md](11-deploy-dev-prod-vercel.md) | Passo a passo: bancos DEV/PROD (Supabase Free) e deploy na Vercel | Operação / Deploy |
| [12-resend-emails-war.md](12-resend-emails-war.md) | Resend (SMTP gratuito) + templates HTML estilizados de WAR | Operação / E-mail |
| [adr/](adr/) | Registros de decisões de arquitetura | Decisões |
| [checklist-pr.md](checklist-pr.md) | Definição de Pronto para qualquer mudança | Processo |

## Hierarquia em caso de conflito

1. `01-regras-de-negocio.md` (o que o jogo **é**)
2. `02-mapa-e-territorios.md` (dados canônicos do tabuleiro)
3. ADRs com status **Aceito**
4. `03`, `04`, `05`, `09`
5. Código existente (o legado **não** é referência de regra — ele tem divergências catalogadas em `07`)

## Como manter

- Mudou uma regra? Atualize `01` **no mesmo commit** e o teste que cita o `RN-xx`.
- Mudou o protocolo de rede? Atualize `05` e incremente `PROTOCOL_VERSION`.
- Mudou uma decisão técnica? Crie uma nova ADR (não reescreva a antiga; marque-a como *Substituída*).
- Marcadores usados nos documentos:
  - **`[VERIFICAR]`** — regra cuja redação oficial ainda precisa ser confirmada no manual físico; implemente o comportamento indicado como *padrão* e deixe configurável.
  - **`[DIV-xx]`** — divergência conhecida entre o legado e a regra (ver `07-estado-atual.md`).
  - **`[PROPOSTO]`** — decisão ainda não aprovada pelo dono do projeto.

