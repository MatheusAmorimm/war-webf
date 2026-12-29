# 12 — Resend + E-mails Estilizados do WAR Tático (Supabase Auth)

> Passo a passo completo para substituir o SMTP padrão limitado do Supabase pelo **Resend** (plano gratuito: **R$ 0/mês**) e aplicar **templates HTML com a identidade visual do WAR Tático**.

---

## 1. Por que usar o Resend? ($0 / mês)

| Recurso | SMTP padrão do Supabase | Resend Free Tier |
|---------|-------------------------|------------------|
| Custo | R$ 0 | **R$ 0** *(sem cartão de crédito)* |
| Limite | Muito baixo (apenas testes internos) | **3.000 e-mails/mês** e **100 e-mails/dia** |
| Domínio próprio | Não | **Sim** (SPF, DKIM e DMARC) |
| Entregabilidade / Anti-spam | Baixa | **Alta** |

---

## 2. Criar conta no Resend e verificar domínio no Registro.br

### Passo 2.1 — Criar conta e adicionar domínio
1. Acesse [https://resend.com](https://resend.com) e crie sua conta gratuita.
2. No menu lateral, vá em **Domains → Add Domain**.
3. **Recomendação:** use um **subdomínio dedicado** para e-mails transacionais, por exemplo:
   - `mail.seudominio.com.br`
   *(Isso protege a reputação do seu domínio principal caso algum provedor sinalize e-mail automatizado.)*
4. Escolha a região mais próxima disponível (ex.: **South America `sa-east-1`**, se disponível no plano, ou `us-east-1`).
5. Clique em **Add** — o Resend vai exibir os registros DNS necessários.

### Passo 2.2 — Configurar os registros DNS no Registro.br
Abra o painel do **Registro.br** → seu domínio → **DNS → Editar zona** e adicione exatamente os registros exibidos pelo Resend (o exemplo abaixo ilustra os tipos mais comuns):

| Tipo | Nome / Host | Valor / Destino | Finalidade |
|------|-------------|-----------------|------------|
| `TXT` | `resend._domainkey.mail` | `p=MIGf...` *(copie exato do Resend)* | **DKIM** (assinatura criptográfica) |
| `MX` | `send.mail` | `feedback-smtp.<regiao>.amazonses.com` (Prioridade `10`) | Retorno de bounce |
| `TXT` | `send.mail` | `v=spf1 include:amazonses.com ~all` | **SPF** (autoriza envio) |
| `TXT` | `_dmarc` *(ou `_dmarc.mail`)* | `v=DMARC1; p=none; rua=mailto:seu@email.com` | **DMARC** (política anti-spoofing) |

> **Dica no Registro.br:** não repita `.seudominio.com.br` no campo **Nome** — o Registro.br já adiciona o domínio raiz automaticamente.

6. Salve a zona DNS e clique em **Verify DNS Records** no Resend. Aguarde até o status ficar **Verified** (normalmente 5–30 min, às vezes até algumas horas).

---

## 3. Criar API Key com menor privilégio

1. No Resend, vá em **API Keys → Create API Key**.
2. Preencha:
   - **Name**: `war-tatico-supabase-smtp`
   - **Permission**: **Sending access** *(não use Full access)*
   - **Domain**: selecione apenas `mail.seudominio.com.br`
3. Copie a chave gerada (`re_...`) — ela só aparece uma vez.
4. **Segurança:** nunca commite essa chave no GitHub e nunca coloque em `.env` do frontend.

---

## 4. Conectar o Resend como Custom SMTP no Supabase

Repita este passo em **DEV (`war-tatico-dev`)** e em **PROD (`war-tatico`)**:

1. No dashboard do Supabase, abra **Project Settings → Authentication → SMTP Settings** (ou **Authentication → Emails → SMTP Settings**).
2. Ative **Enable Custom SMTP**.
3. Preencha exatamente:

| Campo | Valor |
|-------|-------|
| **Sender email** | `comando@mail.seudominio.com.br` *(precisa ser do domínio verificado no Resend)* |
| **Sender name** | `WAR Tático — Comando Geral` |
| **Host** | `smtp.resend.com` |
| **Port number** | `465` *(SSL — recomendado)* ou `587` *(STARTTLS)* |
| **Username** | `resend` |
| **Password** | `<SUA_API_KEY_RESEND>` *(cole a chave `re_...`)* |
| **Minimum interval per user** | `60` *(segundos — evita spam de reenvio)* |

4. Clique em **Save**.
5. Quando quiser exigir confirmação de e-mail no cadastro, ative **Confirm email** em **Authentication → Sign In / Providers → Email**.

---

## 5. Aplicar os templates estilizados de WAR Tático

Os 3 templates já estão prontos e versionados em `supabase/templates/` — feitos em **tabela HTML + CSS 100% inline**, compatíveis com **Gmail, Outlook e Apple Mail** (inclusive dark mode), usando a paleta militar do WAR Tático (`#07111b`, `#0e1b2a`, `#c4a259`, `#edd26f`).

No dashboard do Supabase, vá em **Authentication → Email Templates** e cole cada arquivo:

| Template no Supabase | Subject (Assunto) | Arquivo no repositório |
|----------------------|-------------------|------------------------|
| **Confirm signup** | `⚔️ Confirme seu alistamento — WAR Tático` | [`supabase/templates/confirm-signup.html`](../supabase/templates/confirm-signup.html) |
| **Reset password** | `🔐 Recuperação de credenciais — WAR Tático` | [`supabase/templates/reset-password.html`](../supabase/templates/reset-password.html) |
| **Magic Link** | `🎖️ Acesso tático imediato — WAR Tático` | [`supabase/templates/magic-link.html`](../supabase/templates/magic-link.html) |

1. Para cada aba acima, substitua **Subject heading** pelo assunto indicado.
2. Substitua **Message body** pelo HTML completo do arquivo correspondente em `supabase/templates/`.
3. Clique em **Save**.

### Variáveis oficiais do Supabase usadas nos templates
- `{{ .ConfirmationURL }}` — link seguro de confirmação, reset ou acesso direto.
- `{{ .Email }}` — e-mail do jogador destinatário.
- `{{ .SiteURL }}` — URL configurada em **Authentication → URL Configuration**.

### Referência rápida — `Confirm signup` (resumo)
O arquivo completo está em [`supabase/templates/confirm-signup.html`](../supabase/templates/confirm-signup.html). Basta abrir, selecionar tudo (`Ctrl+A`), copiar (`Ctrl+C`) e colar no editor HTML do Supabase.

---

## 6. Testar e monitorar

### Teste ponta a ponta
1. No ambiente de **DEV** (`http://localhost:5173`), abra a aba **Criar Conta Grátis** e cadastre um e-mail real seu.
2. Abra **Resend → Emails** (ou **Logs**) e verifique o status **`Delivered`**.
3. Confira no seu e-mail: visual naval/latão do **WAR Tático**, botão dourado **Confirmar Alistamento** e link de fallback.
4. Clique no botão e valide que o redirecionamento volta para `Site URL` corretamente.

### Troubleshooting rápido

| Sintoma | Causa provável | Como resolver |
|---------|----------------|---------------|
| Erro `Sender email not verified` | `Sender email` usa domínio diferente do verificado no Resend | Use exatamente `@mail.seudominio.com.br` (ou o domínio com status **Verified**). |
| E-mail caindo na caixa de spam | DNS de SPF, DKIM ou DMARC pendente/incorreto | Confirme os 4 registros no Registro.br e clique em **Verify** no Resend. |
| Timeout / falha SMTP | Porta ou usuário incorretos | Confirme `Host: smtp.resend.com`, `Username: resend`, `Port: 465` e `Password: re_...`. |
| Link abre em `localhost` em produção | `Site URL` em PROD ainda está como localhost | Em **Supabase PROD → Authentication → URL Configuration**, ajuste `Site URL` e `Redirect URLs` para o domínio final. |
| Botão não redireciona após clicar | URL de destino não está na allowlist | Adicione `https://<seu-dominio>/**` em **Redirect URLs**. |

