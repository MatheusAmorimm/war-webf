# 11 — Guia passo a passo: Banco DEV, Banco PROD e Deploy na Vercel

> Objetivo: ter **dois bancos Supabase isolados** (DEV e PROD) e o app **no ar na Vercel**, gastando **R$ 0 / mês** (Free Tier no Supabase + Hobby na Vercel), com segurança e CI/CD automatizado.

---

## 1. Visão geral da arquitetura ($0 / mês)

| Ambiente | Onde roda | Banco Supabase | Variáveis de ambiente |
|----------|-----------|----------------|------------------------|
| **Local / DEV** | `pnpm dev` (`http://localhost:5173`) | `war-tatico-dev` (Free) | `.env.local` (ignorado pelo Git) |
| **Preview (PR / branches)** | Vercel Preview (`*.vercel.app`) | `war-tatico-dev` (Free) | Vercel → Env Vars (**Preview**) |
| **Produção (PROD)** | Vercel Production (`https://<seu-dominio>`) | `war-tatico` (Free, `sa-east-1`) | Vercel → Env Vars (**Production**) |

### Por que isso custa R$ 0?
- **Supabase Free Tier** permite até **2 projetos gratuitos simultâneos** ($0, sem cobrança automática por uso excedente):
  1. `war-tatico-dev` (testes locais e previews)
  2. `war-tatico` (produção — já criado na organização `War-Webf`, ref `qozsfqnoptnfvtlkkqsa`, região `sa-east-1`, migration `001` aplicada)
- **Vercel Hobby** é gratuito para projetos pessoais com deploy automático via GitHub (`MatheusAmorimm/war-webf`).
- **GitHub Actions** é gratuito em repositórios públicos (e possui cota mensal gratuita em privados).

### Regras de segurança inegociáveis
- **NUNCA** commite `.env.local` nem `.env` (já estão no `.gitignore`).
- **NUNCA** exponha `SUPABASE_SERVICE_ROLE_KEY` no frontend — o [`vite.config.ts`](../vite.config.ts) injeta **apenas** `SUPABASE_URL` e `SUPABASE_PUBLISHABLE_KEY` via *allowlist* explícita (`define`), **sem** usar `envPrefix`.
- As duas variáveis públicas aceitas no frontend (sem prefixo `VITE_`) são:
  - `SUPABASE_URL`
  - `SUPABASE_PUBLISHABLE_KEY` *(padrão atual do botão Connect do Supabase; também aceita `SUPABASE_ANON_KEY` como fallback)* — protegidas por Row Level Security no Postgres.
- A variável server-only (`SUPABASE_SERVICE_ROLE_KEY`), usada opcionalmente por [`api/matches.ts`](../api/matches.ts), fica **apenas** no painel da Vercel e **nunca** é injetada no bundle do navegador.

---

## 2. Criar e conectar o banco de DEV (`war-tatico-dev`)

### Passo 2.1 — Criar o projeto no Supabase
1. Acesse [https://supabase.com/dashboard](https://supabase.com/dashboard) e entre na organização `War-Webf`.
2. Clique em **New project**.
3. Preencha:
   - **Name**: `war-tatico-dev`
   - **Database Password**: gere uma senha forte e guarde em um gerenciador de senhas.
   - **Region**: `South America (São Paulo) — sa-east-1` (mesma região de PROD).
   - **Plan**: **Free** ($0/mês).
4. Clique em **Create new project** e aguarde provisionar (~1–2 min).

### Passo 2.2 — Aplicar a migration inicial no DEV
1. No menu lateral do `war-tatico-dev`, abra **SQL Editor** → **New query**.
2. Abra localmente o arquivo [`supabase/migrations/001_accounts_history_achievements_friends.sql`](../supabase/migrations/001_accounts_history_achievements_friends.sql), copie **todo o conteúdo** e cole no SQL Editor.
3. Clique em **Run**. Deve finalizar sem erros.
4. Confira em **Table Editor** se as **6 tabelas** existem com cadeado de **RLS ativo**:
   - `profiles`
   - `matches`
   - `match_participants`
   - `player_achievements`
   - `friendships`
   - `room_invites`
5. Abra **Advisors → Security Advisor** e confirme **0 alertas críticos**.

### Passo 2.3 — Configurar URLs de Auth no DEV
1. No menu lateral do `war-tatico-dev`, vá em **Authentication → URL Configuration**.
2. Defina:
   - **Site URL**: `http://localhost:5173`
   - **Redirect URLs**:
     - `http://localhost:5173/**`
     - `https://*-war-webf*.vercel.app/**` (opcional, para testar Preview Deploys da Vercel)
3. Clique em **Save**.
4. *(Opcional, facilita testes em DEV)*: em **Authentication → Sign In / Providers → Email**, você pode desativar **Confirm email** no DEV para entrar imediatamente após cadastrar contas de teste.

### Passo 2.4 — Apontar o `.env.local` para o DEV
1. No `war-tatico-dev`, vá em **Project Settings → API Keys** (ou **Connect**).
2. Copie a **Project URL** e a **Publishable Key** (`sb_publishable_...`).
3. Edite `c:\war\.env.local` (não versionado) com os dados do **DEV**:

```env
SUPABASE_URL=https://<PROJECT_REF_DEV>.supabase.co
SUPABASE_PUBLISHABLE_KEY=<SUA_PUBLISHABLE_KEY_DEV>
```
*(Sem prefixo `VITE_`. Também aceita `SUPABASE_ANON_KEY` ou os nomes legados `VITE_SUPABASE_*`.)*

> **Dica:** mantenha as credenciais de PROD somente na Vercel (escopo **Production**), assim você nunca polui o banco de produção testando localmente.

### Passo 2.5 — Testar o DEV localmente
No PowerShell em `c:\war`:

```powershell
pnpm dev
```

Abra `http://localhost:5173`, crie uma conta de teste, verifique se ela aparece em **Table Editor → `profiles`** no projeto **`war-tatico-dev`**, e teste:
- Jogar uma partida rápida contra bot e confirmar registro em **Histórico** (`matches` / `match_participants`) e **Conquistas** (`player_achievements`).

---

## 3. Conferir e configurar o banco de PROD (`war-tatico`)

O projeto de produção **`war-tatico`** (`https://qozsfqnoptnfvtlkkqsa.supabase.co`, `sa-east-1`) já foi criado e já possui a migration `001` aplicada.

### Passo 3.1 — Checagem rápida de tabelas e segurança
1. Abra o projeto **`war-tatico`** no dashboard Supabase.
2. Em **Table Editor**, confirme as 6 tabelas (`profiles`, `matches`, `match_participants`, `player_achievements`, `friendships`, `room_invites`) com RLS habilitado.
3. Em **Advisors → Security Advisor**, confirme **0 alertas**.

### Passo 3.2 — Configurar URLs de Auth em PROD
1. Vá em **Authentication → URL Configuration**.
2. Defina:
   - **Site URL**: `https://war.seudominio.com.br` (ou `https://<seu-app>.vercel.app`, caso ainda não tenha ligado o domínio próprio).
   - **Redirect URLs**:
     - `https://war.seudominio.com.br/**`
     - `https://<seu-app>.vercel.app/**`
3. Clique em **Save**.

### Passo 3.3 — Configurar provedor de Email em PROD
1. Vá em **Authentication → Sign In / Providers → Email**.
2. Escolha conforme o seu grupo de amigos:
   - **Recomendado para grupo fechado de amigos**: desabilitar **Confirm email** inicialmente (o SMTP gratuito do Supabase tem limite baixo de e-mails/hora) — ou manter ligado se o grupo for pequeno.
   - Depois de configurar um domínio próprio, se quiser confirmação de e-mail confiável, conecte um SMTP gratuito (ex.: Resend).
3. Confira em **Authentication → Rate Limits** se os limites padrão estão ativos (proteção contra abuso).

### Passo 3.4 — Pegar as chaves de PROD (para colar na Vercel)
Em **Project Settings → API Keys** no projeto `war-tatico`:
- **Project URL**: `https://qozsfqnoptnfvtlkkqsa.supabase.co`
- **Publishable Key**: `<SUA_PUBLISHABLE_KEY_PROD>` (`sb_publishable_...`)
- *(Opcional, apenas para `api/matches.ts` no servidor Vercel)*: **Service Role / Secret Key** (`SUPABASE_SERVICE_ROLE_KEY`).

> **Lembrete do Free Tier:** projetos gratuitos do Supabase **pausam automaticamente após 7 dias sem uso**. Se pausar, basta entrar no dashboard e clicar em **Restore project** — nenhum dado é perdido.

---

## 4. Subir todas as mudanças para o GitHub

### Passo 4.1 — Validar localmente (mesma bateria do CI)
No PowerShell em `c:\war`:

```powershell
pnpm typecheck; if ($LASTEXITCODE -ne 0) { exit 1 }
pnpm lint; if ($LASTEXITCODE -ne 0) { exit 1 }
pnpm geo:verify; if ($LASTEXITCODE -ne 0) { exit 1 }
pnpm test:coverage; if ($LASTEXITCODE -ne 0) { exit 1 }
pnpm build; if ($LASTEXITCODE -ne 0) { exit 1 }
pnpm test:e2e
```

### Passo 4.2 — Conferir que nenhum segredo vai subir

```powershell
git status
```

Confirme que `.env.local` **NÃO** aparece na lista de arquivos.

### Passo 4.3 — Commitar e enviar para `origin/main`
Você pode separar em commits temáticos (Conventional Commits) ou fazer o push após revisar:

```powershell
git add -A
git status
git commit -m "feat: separated auth/hub, Supabase backend and deploy docs"
git push origin main
```

*(Opcional)* Acompanhe a aba **Actions** no GitHub (`https://github.com/MatheusAmorimm/war-webf/actions`): o workflow [`.github/workflows/ci.yml`](../.github/workflows/ci.yml) executa `typecheck`, `lint`, `geo:verify`, `test:coverage`, `build` e `test:e2e`.

---

## 5. Subir e configurar na Vercel

### Passo 5.1 — Importar o repositório
1. Acesse [https://vercel.com/dashboard](https://vercel.com/dashboard) e clique em **Add New → Project**.
2. Importe **`MatheusAmorimm/war-webf`**.
3. Confira as configurações de build (já definidas em [`vercel.json`](../vercel.json)):
   - **Framework Preset**: `Vite`
   - **Build Command**: `pnpm build`
   - **Output Directory**: `dist`
   - **Install Command**: `pnpm install --frozen-lockfile` *(padrão)*

### Passo 5.2 — Configurar Environment Variables (PROD vs PREVIEW)
Antes (ou logo depois) do primeiro deploy, vá em **Project Settings → Environment Variables** e cadastre:

| Variável | Escopo | Valor |
|----------|--------|-------|
| `SUPABASE_URL` | **Production** | `https://qozsfqnoptnfvtlkkqsa.supabase.co` |
| `SUPABASE_PUBLISHABLE_KEY` | **Production** | `<SUA_PUBLISHABLE_KEY_PROD>` |
| `SUPABASE_URL` | **Preview** | `https://<PROJECT_REF_DEV>.supabase.co` |
| `SUPABASE_PUBLISHABLE_KEY` | **Preview** | `<SUA_PUBLISHABLE_KEY_DEV>` |
| `SUPABASE_SERVICE_ROLE_KEY` *(opcional, server-only)* | **Production** | `<SUA_SECRET_KEY_PROD>` |

> **Importante:** `SUPABASE_URL` e `SUPABASE_PUBLISHABLE_KEY` são injetadas **durante o build** via *allowlist* explícita em [`vite.config.ts`](../vite.config.ts) (`SUPABASE_SERVICE_ROLE_KEY` **nunca** vai para o frontend). Sempre que criar ou alterar uma variável, faça **Deployments → ... → Redeploy** (desmarque *Use existing Build Cache*).

### Passo 5.3 — Configurar subdomínio no Registro.br
1. Na Vercel, abra **Project Settings → Domains**.
2. Adicione seu subdomínio, por exemplo: `war.seudominio.com.br`.
3. A Vercel vai mostrar um registro **CNAME** (normalmente: nome `war` → destino `cname.vercel-dns.com`).
4. No painel do **Registro.br** → seu domínio → **DNS → Editar zona**:
   - Adicione uma nova entrada:
     - **Tipo**: `CNAME`
     - **Nome**: `war`
     - **Dados**: valor exato exibido pela Vercel (ex.: `cname.vercel-dns.com`).
   - Salve e aguarde a propagação DNS (de alguns minutos a algumas horas).
5. Assim que a Vercel marcar o domínio como **Valid Configuration**, volte ao **Supabase PROD (`war-tatico`) → Authentication → URL Configuration** e confirme que **Site URL** e **Redirect URLs** incluem `https://war.seudominio.com.br`.

---

## 6. Checklist pós-deploy e troubleshooting

### Checklist final
- [ ] `https://<seu-dominio>/api/health` responde `200` com `{"ok":true}`.
- [ ] Tela inicial abre no **Auth** (ou **Hub** ao entrar como convidado), sem erro no console do navegador e sem violações de CSP.
- [ ] Cadastro / login cria linha em `profiles` no **Supabase PROD (`war-tatico`)**.
- [ ] Criar sala online e abrir em outra aba / outro dispositivo sincroniza lobby, escolha de império e partida.
- [ ] Finalizar uma partida grava em `matches` / `match_participants` e desbloqueia conquistas em `player_achievements`.
- [ ] Enviar convite de sala para amigo funciona e não expõe dados na URL.
- [ ] GitHub Actions (`.github/workflows/ci.yml`) está verde no commit em `main`.

### Troubleshooting rápido

| Sintoma | Causa provável | Como resolver |
|---------|----------------|---------------|
| Site no ar diz que Supabase não está configurado | `SUPABASE_URL` / `SUPABASE_PUBLISHABLE_KEY` criadas depois do build | Faça **Redeploy** na Vercel (sem cache). |
| Erro de redirect ou link inválido ao confirmar e-mail | Domínio final não está cadastrado no Auth do Supabase | Adicione `https://<seu-dominio>/**` em **Authentication → URL Configuration → Redirect URLs**. |
| `401` / erro de permissão ao consultar perfil ou partidas | Migration `001` não aplicada naquele projeto ou RLS incorreta | Re-execute [`001_accounts_history_achievements_friends.sql`](../supabase/migrations/001_accounts_history_achievements_friends.sql) no SQL Editor do projeto correto. |
| `503` em `POST /api/matches` | `SUPABASE_URL` ou `SUPABASE_SERVICE_ROLE_KEY` ausentes na Vercel | Se quiser gravação via API serverless, adicione `SUPABASE_SERVICE_ROLE_KEY` no escopo Production (server-only) e faça Redeploy. |
| Erro `404` ao recarregar uma rota SPA | Falta regra de rewrite | Confirme que [`vercel.json`](../vercel.json) está no repositório e foi incluído no deploy. |
| Banco PROD fora do ar após semanas sem jogar | Pausa automática do Supabase Free (7 dias ocioso) | No dashboard Supabase, abra `war-tatico` e clique em **Restore project**. |
| CSP bloqueando algum recurso no console | Nova origem externa usada no código | Atualize `connect-src` em [`vercel.json`](../vercel.json) e valide os testes de segurança. |

