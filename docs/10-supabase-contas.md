# 10 — Supabase: Contas, Histórico, Conquistas, Amigos e Banco de Produção ($0 Free Tier)

O backend usa **Supabase** (Postgres + Auth + RLS) integrado à **Vercel** com foco em **custo zero ($0/mês)**.

---

## 1. Garantia de custo $0 (Free Tier)

O plano **Free** do Supabase e o plano **Hobby** da Vercel **não pedem cartão de crédito** e **não cobram automaticamente** se algum limite for atingido:

| Recurso | Limite Gratuito Supabase | O que acontece se atingir |
|---------|--------------------------|---------------------------|
| Projetos ativos | Até **2** projetos | Ideal para `dev` + `prod` |
| Banco Postgres | **500 MB** | Milhares de partidas (cada partida ocupa poucos KB) |
| Usuários ativos (MAU) | **50.000 / mês** | Sobra para grupo de amigos e comunidade |
| Tráfego (Egress) | **5 GB / mês** | Apenas JSON leve de perfis/histórico/amigos |
| Inatividade | Pausa após **7 dias** sem uso | Não cobra nada; basta clicar em **Restore** no painel |

> **Resumo:** enquanto você permanecer no plano **Free** (sem cadastrar cartão e sem fazer upgrade manual), **a fatura é sempre R$ 0,00**.

---

## 2. Passo a passo para o Banco de Dados de Produção

### Passo 1 — Criar o projeto de produção (separado do dev)
1. Acesse [supabase.com](https://supabase.com) → sua organização (**War-Webf**).
2. *(O projeto `war-tatico` / `qozsfqnoptnfvtlkkqsa` já criado pode servir como **Produção** imediatamente, ou você pode criar um 2º projeto gratuito chamado `war-tatico-dev` para testes.)*
3. Escolha a região **`sa-east-1` (São Paulo)** para menor latência.

### Passo 2 — Aplicar o schema SQL (com RLS)
1. No projeto de produção, abra **SQL Editor → New query**.
2. Cole o conteúdo de [`supabase/migrations/001_accounts_history_achievements_friends.sql`](../supabase/migrations/001_accounts_history_achievements_friends.sql) e clique em **Run**.
3. Vá em **Database → Advisors** (Security e Performance) e confirme **`0` alertas de segurança**.

### Passo 3 — Configurar Autenticação para o domínio oficial
1. Vá em **Authentication → URL Configuration**:
   - **Site URL:** `https://war.seudominio.com.br`
   - **Redirect URLs:** adicione `https://war.seudominio.com.br` e `https://*.vercel.app`
2. Vá em **Authentication → Providers → Email**:
   - Para facilitar a entrada dos amigos, desative **Confirm email** *(opcional; manter ativo aumenta segurança contra cadastros falsos)*.
3. Em **Authentication → Rate Limits**, mantenha os limites padrão (protege contra brute-force e spam).

### Passo 4 — Variáveis de Ambiente na Vercel (nunca no código!)
Em **Vercel → seu projeto → Settings → Environment Variables**, configure:

| Variável | Ambiente | Valor |
|----------|----------|-------|
| `SUPABASE_URL` | Production | `https://SEU-REF-PROD.supabase.co` |
| `SUPABASE_PUBLISHABLE_KEY` | Production | `sb_publishable_...` *(chave pública — injetada via allowlist explícita em `vite.config.ts`)* |
| `SUPABASE_SERVICE_ROLE_KEY` | Production | Chave `service_role` *(**secreta — estritamente server-only, nunca entra no bundle**)* |

> **Segurança:** o [`vite.config.ts`](../vite.config.ts) usa uma *allowlist* explícita via `define` apenas para `SUPABASE_URL` e `SUPABASE_PUBLISHABLE_KEY` (não usa `envPrefix`), garantindo que `SUPABASE_SERVICE_ROLE_KEY` nunca vaze para o navegador. **Nunca** comite `.env.local` no GitHub (ele já está listado no `.gitignore`).

### Passo 5 — Deploy & Verificação
1. Faça push para `main` (o **GitHub Actions** [`.github/workflows/ci.yml`](../.github/workflows/ci.yml) roda typecheck, lint, geo:verify, testes unitários/segurança/bots, build e E2E automaticamente).
2. A Vercel publica a nova versão automaticamente.
3. Abra `https://war.seudominio.com.br/api/health` e confirme `{ "ok": true }`.
4. Crie sua conta pela tela de Login, jogue uma partida teste e confirme que o registro aparece em **Table Editor → `matches` / `profiles`**.

---

## 3. Segurança aplicada

- **Sem SQL Injection:** todas as queries usam PostgREST/SDK parametrizado + validação estrita de `UUID` e `Zod`.
- **Sem Code Injection / XSS:** zero `innerHTML` com dados de usuário (testado automaticamente em `tests/security/security-hardening.test.ts`) + `Content-Security-Policy` rígida em [`vercel.json`](../vercel.json).
- **Sem vazamento na URL:** `?room=` é lido em memória e removido imediatamente da barra de endereço via `history.replaceState`.
- **Sem painel admin público:** não existe rota `/admin`; `api/health.ts` retorna apenas `{ ok: true }`.
- **Timeouts estritos:** todos os formulários, chamadas Supabase e funções serverless abortam em 5–10 s (`AbortController` / `withTimeout`).
- **Headers de segurança:** HSTS, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `Permissions-Policy` e CSP.
