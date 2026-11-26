# Publicar no GitHub Pages

O site fica em **https://mdionisioo.github.io/investcontrols/** (troque pelo seu usuário/repositório, se forem outros).
A ação **“Publicar no GitHub Pages”** (`.github/workflows/deploy-pages.yml`) monta o app e publica a cada envio para a `main`.

> O GitHub Pages hospeda só o site. O banco, o login e as cotações continuam no **Supabase** — o projeto do Supabase
> precisa estar criado (Parte 1 de [CONFIGURACAO.md](CONFIGURACAO.md)).

## 1. Ligar a publicação por GitHub Actions (uma vez)

1. No repositório: **Settings › Pages**.
2. Em **Build and deployment › Source**, escolha **GitHub Actions** (não “Deploy from a branch”).

## 2. Cadastrar as chaves do Supabase (uma vez)

1. No painel do Supabase: **Project Settings › API Keys**. Copie:
   - a **URL** do projeto (`https://SEU-ID.supabase.co`, também em *Project Settings › Data API*);
   - a **Publishable key** (começa com `sb_publishable_`). **Nunca** use a *secret key*.
2. No GitHub: **Settings › Secrets and variables › Actions › New repository secret** e crie:

   | Name | Value |
   | --- | --- |
   | `VITE_SUPABASE_URL` | `https://SEU-ID.supabase.co` |
   | `VITE_SUPABASE_PUBLISHABLE_KEY` | `sb_publishable_...` |

   Opcionais: `VITE_ENABLE_GOOGLE_LOGIN` (`true`), `VITE_VAPID_PUBLIC_KEY` (notificações push).

## 3. Publicar

1. Aba **Actions › Publicar no GitHub Pages › Run workflow › Run workflow**.
2. Aguarde os dois passos (**build** e **deploy**) ficarem verdes (1–3 minutos).
3. Abra **https://mdionisioo.github.io/investcontrols/**.

Depois disso, cada envio para a `main` publica automaticamente; o app instalado no iPhone se atualiza sozinho.

## 4. Avisar o Supabase sobre o endereço (uma vez)

Supabase › **Authentication › URL Configuration**:

* **Site URL:** `https://mdionisioo.github.io/investcontrols/`
* **Redirect URLs** (Add URL):
  * `https://mdionisioo.github.io/investcontrols/auth/callback`
  * `https://mdionisioo.github.io/investcontrols/redefinir-senha`

Sem isso, os links de confirmação de e-mail e de redefinição de senha não voltam para o app.

## Problemas comuns

| Sintoma | Solução |
| --- | --- |
| Página em branco | Confira o passo 1 (Source = GitHub Actions) e se a última execução em **Actions** está verde |
| “Configuração pendente” | Faltam os segredos do passo 2; depois de criá-los, rode a ação de novo (passo 3) |
| Ação vermelha em **deploy** | Source do Pages não está em “GitHub Actions” (passo 1) |
| Link do e-mail abre erro | Faltam as URLs do passo 4 |
| Domínio próprio no Pages | Em **Settings › Secrets and variables › Actions › Variables**, crie `BASE_PATH` = `/` e rode a ação de novo |
