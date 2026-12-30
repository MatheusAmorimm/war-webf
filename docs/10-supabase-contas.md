# 10 — Supabase: Contas, Histórico, Conquistas, Amigos e LGPD ($0 Free Tier)

O backend usa **Supabase** (Postgres + Auth + `pgcrypto`/Vault + RLS restrito) integrado à **Vercel** com foco em **custo zero ($0/mês)** e conformidade com a **LGPD**.

---

## 1. Garantia de custo $0 (Free Tier)

O plano **Free** do Supabase e o plano **Hobby** da Vercel **não pedem cartão de crédito** e **não cobram automaticamente**:

| Recurso | Limite Gratuito Supabase | Uso no Fronteira Global |
|---------|--------------------------|-------------------------|
| Projetos ativos | Até **2** projetos | Ideal para `dev` + `prod` |
| Banco Postgres | **500 MB** | Milhares de partidas + avatares compactados (160×160 JPEG) |
| Usuários ativos (MAU) | **50.000 / mês** | Sobra para lançamento público |
| Tráfego (Egress) | **5 GB / mês** | Apenas JSON leve e RPCs seguras |
| Inatividade | Pausa após **7 dias** sem uso | Não cobra; clique em **Restore** no painel |

---

## 2. Migrations SQL (aplicar em ordem no SQL Editor)

1. Execute [`supabase/migrations/001_accounts_history_achievements_friends.sql`](../supabase/migrations/001_accounts_history_achievements_friends.sql).
2. Execute [`supabase/migrations/002_lgpd_pgcrypto_avatars_moderation.sql`](../supabase/migrations/002_lgpd_pgcrypto_avatars_moderation.sql).
3. Execute [`supabase/migrations/003_fix_match_history_rls_and_stats.sql`](../supabase/migrations/003_fix_match_history_rls_and_stats.sql).
4. Execute [`supabase/migrations/004_fix_account_delete_auth_user.sql`](../supabase/migrations/004_fix_account_delete_auth_user.sql).

### O que a Migration `004` corrige (Exclusão completa LGPD)
- Atualiza `public.delete_my_account_data()` para remover também o registro em `auth.users` (além de `public.profiles`), garantindo que o mesmo e-mail possa se recadastrar e receber o e-mail de confirmação mesmo quando o fallback RPC for usado.

### O que a Migration `003` corrige (Histórico & Stats)
- **Fim da recursão infinita de RLS (`42P17`):** substitui as policies mutuamente recursivas entre `public.matches` e `public.match_participants` por helpers `SECURITY DEFINER` no schema não exposto `private` (`private.is_match_participant` e `private.is_match_creator`), estritamente restritos a `(select auth.uid())`.
- **RPC `public.get_my_match_history(p_limit)`:** retorna o histórico de partidas com `winner_name` descriptografado e todas as estatísticas do jogador (`battles`, `conquests`, `eliminations`, `cards_traded`, `armies_lost_attacking`, `armies_inflicted`).

### O que a Migration `002` entrega (LGPD & Segurança)
- **Criptografia em repouso (`pgcrypto` + AES-256):** nomes de exibição (`display_name_enc`), fotos de perfil (`avatar_photo_enc`), vencedores (`winner_name_enc`) e nomes de participantes (`seat_name_enc`) são criptografados com chave de 256 bits via schema não exposto `private` (prefere **Supabase Vault** `fg_pii_encryption_key` quando configurado).
- **Blind-hash SHA-256:** busca de amigos (`lookup_player_for_friend_request`) usa hashes indexados (`username_hash`, `friend_code_hash`) para impedir enumeração de usuários.
- **RLS restrito (sem `USING (true)`):** cada usuário lê apenas o próprio perfil, amigos, convites recebidos e próprias conquistas.
- **Códigos de amigo `FRT-XXXX`:** novos cadastros recebem `FRT-XXXX` (compatibilidade retroativa com `WAR-XXXX`).
- **Avatares e fotos:** suporte a 8 emblemas militares + foto personalizada (JPEG/PNG/WebP ≤ 3 MB, validada por *magic bytes*, redimensionada em canvas 160×160 sem EXIF/GPS e armazenada criptografada).
- **Moderação no banco:** `public.is_clean_name()` bloqueia nomes ofensivos e figuras extremistas/criminosas.
- **Direitos do titular (LGPD Art. 18):**
  - Exportar dados em JSON via `public.export_my_lgpd_data()`.
  - Excluir conta/dados definitivamente via [`api/account-delete.ts`](../api/account-delete.ts) + `public.delete_my_account_data()`.

---

## 3. Política de Senhas (Configurar também no painel do Supabase Auth)

O app exige e valida em tempo real (alinhado ao Supabase Auth):
- **Mínimo de 8 caracteres**
- **1 letra maiúscula (`A-Z`)**
- **1 letra minúscula (`a-z`)**
- **1 número (`0-9`)**
- **1 símbolo especial (`!@#$%&*...` — conjunto ASCII padrão do Supabase Auth)**

No Supabase Dashboard → **Authentication → Providers → Email**, configure **Minimum password length = 8** e selecione **Lowercase, uppercase, digits and symbols** para espelhar exatamente a validação do cliente.

---

## 4. Segurança para Divulgação Pública

- **HTTPS estrito + Headers:** `Strict-Transport-Security` (HSTS preload), `upgrade-insecure-requests`, `Content-Security-Policy` rígida, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `Cross-Origin-Opener-Policy: same-origin`, `Cross-Origin-Resource-Policy: same-origin` em [`vercel.json`](../vercel.json).
- **Anti-Bot invisível (sem CAPTCHA):** campos *honeypot* + tempo mínimo de submissão + *cooldown* nos formulários de login/cadastro + rate-limiting por IP e validação de `Origin` em [`api/_lib/security.ts`](../api/_lib/security.ts).
- **Criptografia em trânsito ponta a ponta:** partidas online usam WebRTC (`DTLS-SRTP`) nativo entre pares, e chamadas HTTPS/WSS com Supabase e Vercel.
- **Sem SQL Injection / XSS:** queries parametrizadas, RPCs com `search_path = ''`, validação Zod, zero `innerHTML` inseguro (verificado em `tests/security/security-hardening.test.ts`).
- **Idiomas:** suporte completo a **Português (`pt-BR`)** e **Inglês (`en-US`)** com alternador `🇧🇷 PT / 🇺🇸 EN`.
