# Tutorial completo: configurar, publicar e instalar o InvestControl

Este guia foi escrito para quem **não tem experiência avançada em programação**. Siga os passos na ordem.
Tempo estimado: 60 a 90 minutos na primeira vez. Tudo usa planos **gratuitos**.

> Você vai criar 4 contas gratuitas: **GitHub** (guardar o código), **Supabase** (banco de dados, login e servidor),
> **Vercel** (hospedagem do site) e **brapi.dev** (cotações da B3). Opcional: **CoinGecko** (chave gratuita para cripto).

---

## Parte 0 — Preparar o computador

1. Instale o **Node.js 22 LTS**: https://nodejs.org (botão “LTS”). Aceite as opções padrão.
2. Instale o **Git**: https://git-scm.com/downloads.
3. Abra o **Terminal** (Mac: aplicativo “Terminal”; Windows: “PowerShell”).
4. Confira as instalações:
   ```bash
   node --version
   ```
   ```bash
   git --version
   ```
5. Entre na pasta do projeto (onde está este arquivo) e instale as dependências:
   ```bash
   cd investcontrol
   ```
   ```bash
   npm install
   ```

---

## Parte 1 — Criar o projeto no Supabase (banco, login e servidor)

1. Acesse https://supabase.com, crie uma conta e clique em **New project**.
   - **Name:** `investcontrol`
   - **Database password:** crie uma senha forte e **guarde-a** (gerenciador de senhas).
   - **Region:** `South America (São Paulo)`.
2. Aguarde a criação (1–2 minutos). Em **Project Settings › General**, copie o **Reference ID** (algo como `abcdefghijklmnop`).
3. No Terminal, faça login e vincule a pasta ao projeto:
   ```bash
   npx supabase login
   ```
   ```bash
   npx supabase link --project-ref SEU_REFERENCE_ID
   ```
   (Será pedida a senha do banco do passo 1.)
4. Crie todas as tabelas, regras de segurança (RLS) e agendamentos:
   ```bash
   npx supabase db push
   ```
   Isso aplica os arquivos de `supabase/migrations/`. Se perguntar algo, responda `Y`.

### 1.1 Configurar o login (Authentication)

No painel do Supabase:

1. **Authentication › Sign In / Providers › Email**: mantenha **Confirm email** ativado.
2. **Authentication › URL Configuration** (preencha depois de publicar na Parte 3; por enquanto use `http://localhost:5173`):
   - **Site URL:** `https://SEU-APP.vercel.app`
   - **Redirect URLs:** adicione `https://SEU-APP.vercel.app/auth/callback` e `https://SEU-APP.vercel.app/redefinir-senha`
     (e também `http://localhost:5173/**` para testes no computador).
3. **E-mails:** o servidor de e-mail embutido do Supabase envia poucas mensagens por hora (serve para testes).
   Para uso contínuo, configure um SMTP gratuito (ex.: Resend ou Brevo) em **Authentication › Emails › SMTP Settings**.
4. **Verificação em duas etapas (TOTP):** já vem habilitada nos projetos do Supabase; o usuário ativa em *Configurações › Conta e segurança*.
5. **Login com Google (opcional):** em **Authentication › Providers › Google**, informe o *Client ID* e *Client Secret*
   criados no Google Cloud Console (tipo “Aplicativo da Web”, com o *Callback URL* que o Supabase mostra). Depois defina
   `VITE_ENABLE_GOOGLE_LOGIN=true` na Parte 3.

### 1.2 Obter as chaves de API das cotações

1. **brapi.dev (obrigatório para a B3):** crie conta em https://brapi.dev e copie o token no painel (*Dashboard*).
   Sem o token, só PETR4, VALE3, ITUB4 e MGLU3 são atualizados.
2. **CoinGecko (recomendado):** crie conta em https://www.coingecko.com/en/api e gere uma **Demo API key** gratuita.
   Sem chave funciona, mas o limite é baixo e oscila (o app espera e tenta novamente automaticamente).
3. **Finnhub (opcional, ativos internacionais):** https://finnhub.io → chave gratuita.

### 1.3 Publicar as funções do servidor (Edge Functions) e seus segredos

1. Copie o modelo de segredos e preencha:
   ```bash
   cp supabase/functions/.env.example supabase/functions/.env
   ```
   Abra `supabase/functions/.env` em um editor de texto e preencha:
   - `CRON_SECRET`: um texto aleatório longo (ex.: gere em https://www.uuidgenerator.net e junte dois).
   - `BRAPI_TOKEN`, `COINGECKO_API_KEY` (e `FINNHUB_API_KEY`, se usar).
   - `APP_ORIGINS`: o endereço do app (ex.: `https://seu-app.vercel.app`) — pode deixar `*` no início.
2. Envie os segredos para o Supabase (eles **nunca** vão para o navegador):
   ```bash
   npx supabase secrets set --env-file supabase/functions/.env
   ```
3. Publique as funções:
   ```bash
   npx supabase functions deploy
   ```

### 1.4 Ligar as tarefas automáticas (Supabase Cron)

As tarefas já foram criadas pela migration; falta informar o endereço do projeto e o segredo do agendador.
No painel: **SQL Editor › New query**, cole e execute (troque os valores):

```sql
select vault.create_secret('https://SEU_REFERENCE_ID.supabase.co', 'project_url');
select vault.create_secret('O_MESMO_VALOR_DO_CRON_SECRET', 'cron_secret');
```

Faça a **primeira carga** de indicadores (CDI, Selic, IPCA, câmbio e Tesouro) — leva até 1 minuto:

```sql
select public.invoke_edge_function('sync-indicators');
```

Confira (após ~1 minuto) os registros de execução:

```sql
select job, status, items_ok, requests_made, message, started_at from public.sync_logs order by id desc limit 10;
```

Agendamentos criados (horários de Brasília):

| Tarefa | Frequência |
| --- | --- |
| Ações, FIIs, ETFs, BDRs | a cada 30 min, 10h–18h30, seg–sex (ajuste automático ao limite mensal) |
| Fechamento + histórico diário B3 | 19h, seg–sex |
| Criptomoedas | a cada 5 min |
| Internacionais | de hora em hora no pregão americano |
| Indicadores BCB + Tesouro | 9h20 e 20h40 |
| Proventos anunciados | 7h50 (se o plano da brapi cobrir) |
| Registro diário do patrimônio | 20h10 |
| Notificações | a cada hora |

Para ver as tarefas: `select jobname, schedule, active from cron.job;`

---

## Parte 2 — Testar no seu computador (opcional)

1. Crie o arquivo de configuração do app:
   ```bash
   cp .env.example .env.local
   ```
2. Preencha em `.env.local` (painel do Supabase › **Project Settings › API Keys**):
   - `VITE_SUPABASE_URL=https://SEU_REFERENCE_ID.supabase.co`
   - `VITE_SUPABASE_PUBLISHABLE_KEY=` a **Publishable key** (`sb_publishable_...`) — ou a chave `anon` legada.
   - **Nunca** use a *secret key*/*service_role* aqui.
3. Rode:
   ```bash
   npm run dev
   ```
   Abra http://localhost:5173, crie sua conta, confirme o e-mail e entre.

---

## Parte 3 — Publicar na internet (Vercel, gratuito, com HTTPS)

> Prefere o **GitHub Pages**? Siga [PUBLICAR-GITHUB-PAGES.md](PUBLICAR-GITHUB-PAGES.md) no lugar desta parte.

1. Crie um repositório **privado** no GitHub (https://github.com/new), por exemplo `investcontrol`.
2. Envie o código (na pasta do projeto):
   ```bash
   git remote add origin https://github.com/SEU_USUARIO/investcontrol.git
   ```
   ```bash
   git push -u origin main
   ```
   > O arquivo `.gitignore` impede o envio de `.env.local`, `supabase/functions/.env` e planilhas `.xlsx`.
3. Em https://vercel.com, entre com o GitHub e clique **Add New › Project › Import** no repositório.
4. Em **Environment Variables**, adicione:
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_PUBLISHABLE_KEY`
   - `VITE_ENABLE_GOOGLE_LOGIN` (`true` ou `false`)
   - `VITE_VAPID_PUBLIC_KEY` (opcional, para push — Parte 5)
5. Clique **Deploy**. Ao final, você terá um endereço como `https://investcontrol-xxxx.vercel.app`.
6. Volte à **Parte 1.1, passo 2** e cadastre esse endereço em *Site URL* e *Redirect URLs*.
7. Cada `git push` publica uma nova versão; o app instalado no iPhone se atualiza sozinho.

> Alternativas também gratuitas: **Netlify** (`netlify.toml` incluso) e **Cloudflare Pages** (`public/_redirects` e `_headers` inclusos).
> Comando de build: `npm run build`; pasta: `dist`.

---

## Parte 4 — Primeiro uso e importação da planilha

1. Abra o app, crie a conta e confirme o e-mail.
2. Vá em **Mais › Importação e exportação › Importar planilha** e selecione `Controlador de investimentos.xlsx`.
3. Revise a prévia (nada é gravado antes da confirmação):
   - **Verificações:** células com erro, tipos vinculados do Excel, duplicidades, divergências.
   - **Posições:** quantidade da planilha × compras registradas; a diferença vira **saldo inicial com custo desconhecido**.
   - **Proventos:** duplicados exatos são ignorados; “possíveis duplicidades” só entram se você ligar a opção.
   - **Metas**, **Renda fixa** e **Watchlist**.
4. Ajuste a **data de referência dos saldos iniciais**, se quiser, e toque em **Confirmar importação**.
5. Ao final, o app confere se as quantidades da carteira batem com a planilha.
6. Próximos passos recomendados:
   - **Renda fixa:** complete os dados (taxa, data de aplicação, vencimento, valor aplicado) do CDI e dos títulos do Tesouro,
     que vieram da planilha apenas com o valor.
   - **Custos:** se tiver as notas de corretagem, edite os “Saldos iniciais” em *Movimentações* e informe o custo.
   - **Metas de cripto:** a planilha não tinha metas individuais para criptomoedas; defina em *Aportes › Metas*.
   - **Corretoras:** cadastre em *Configurações › Corretoras*.

Para desfazer uma importação: *Importação e exportação › Histórico de importações › Desfazer*.

---

## Parte 5 — Notificações push (opcional)

1. Gere as chaves VAPID:
   ```bash
   npx web-push generate-vapid-keys
   ```
2. Coloque a **Public Key** em `VAPID_PUBLIC_KEY` (segredos do Supabase) **e** em `VITE_VAPID_PUBLIC_KEY` (Vercel);
   a **Private Key** apenas em `VAPID_PRIVATE_KEY` (segredos do Supabase). Defina `VAPID_SUBJECT=mailto:seu-email`.
3. Reenvie os segredos (`npx supabase secrets set --env-file supabase/functions/.env`) e faça um novo deploy na Vercel.
4. No iPhone: instale o app na tela de início (Parte 6), abra-o e ative em *Configurações › Notificações*.
   Use **Enviar notificação de teste** para conferir.

---

## Parte 6 — Instalar no iPhone

Veja [INSTALAR-IPHONE.md](INSTALAR-IPHONE.md).

---

## Problemas comuns

| Sintoma | Solução |
| --- | --- |
| Tela “Configuração pendente” | Faltam `VITE_SUPABASE_URL`/`VITE_SUPABASE_PUBLISHABLE_KEY` na Vercel. Refaça o deploy. |
| Link do e-mail abre página de erro | Cadastre as *Redirect URLs* (Parte 1.1). |
| Não chega e-mail | Limite do e-mail embutido do Supabase — configure SMTP próprio. |
| Ativos da B3 “sem cotação” | Confira `BRAPI_TOKEN` e veja *Configurações › Integrações*. |
| Nada atualiza sozinho | Confira os segredos do Vault (Parte 1.4) e `select * from cron.job_run_details order by start_time desc limit 20;` |
| Cripto “em espera” | Limite da CoinGecko; cadastre a chave Demo. O app tenta novamente sozinho. |
| “Saldo de dividendos insuficiente” | O reinvestimento é maior que os proventos recebidos registrados. |
| “Quantidade superior à disponível” | A venda é maior que a posição na data; registre as compras anteriores. |

## Atualizações futuras do código

```bash
git pull
```
```bash
npx supabase db push
```
```bash
npx supabase functions deploy
```
```bash
git push
```
