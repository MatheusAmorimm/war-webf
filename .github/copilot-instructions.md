# Instruções para o GitHub Copilot

Antes de sugerir ou gerar código neste repositório, siga **`AGENTS.md`** (raiz) e os documentos em **`docs/`**:

1. `docs/01-regras-de-negocio.md` — regras do WAR (IDs `RN-xx`). Não invente regras.
2. `docs/03-arquitetura.md` — camadas e direção de dependências (domínio puro).
3. `docs/04-padroes-de-codigo.md` — Clean Code, TypeScript estrito, performance.

Resumo inegociável: domínio sem DOM/rede/`Math.random`; toda mudança de estado via comando validado no autoritativo;
nunca `innerHTML` com texto de usuário; IDs de território são contrato e não mudam.

