# InvestControl

Aplicativo **PWA** de gestão de investimentos pessoais — carteira, dividendos, aportes inteligentes, renda fixa e
rentabilidade — com cotações reais atualizadas no servidor. Em português, moeda BRL, fuso de São Paulo.
Substitui a planilha “Controlador de investimentos” e importa os dados dela.

> Uso pessoal; não constitui recomendação de investimento.

## Comece por aqui

| Documento | Conteúdo |
| --- | --- |
| [docs/CONFIGURACAO.md](docs/CONFIGURACAO.md) | **Tutorial passo a passo**: Supabase, chaves das APIs, publicação na Vercel, primeiro uso |
| [docs/PUBLICAR-GITHUB-PAGES.md](docs/PUBLICAR-GITHUB-PAGES.md) | **Publicar no GitHub Pages** (endereço mdionisioo.github.io/investcontrols) |
| [docs/COMO-USAR.md](docs/COMO-USAR.md) | **Guia de uso**: primeira vez, rotina mensal, dividendos, aportes e acompanhamento |
| [docs/INSTALAR-IPHONE.md](docs/INSTALAR-IPHONE.md) | Instalar na tela de início do iPhone |
| [docs/APIS.md](docs/APIS.md) | Fontes de dados, limites gratuitos e como trocar de fornecedor |
| [docs/CUSTOS.md](docs/CUSTOS.md) | Estimativa de custos (R$ 0/mês nos planos gratuitos) |
| [docs/CHECKLIST.md](docs/CHECKLIST.md) | Todas as funcionalidades pedidas e o status de cada uma |
| [docs/RELATORIO.md](docs/RELATORIO.md) | Relatório final: o que foi feito, testes, pendências |

## Arquitetura

```
Navegador / iPhone (PWA)                       Supabase
┌──────────────────────────┐   RLS    ┌───────────────────────────────────────────┐
│ React + TS + Tailwind    │◄────────►│ PostgreSQL: dados privados por usuário     │
│ React Query (cache)      │  HTTPS   │  + cotações/indicadores públicos           │
│ Service Worker (estático)│          │ Auth: e-mail, Google, TOTP                 │
│ Biblioteca de domínio ───┼── mesma ─┤ Edge Functions (Deno) ── biblioteca domínio│
└──────────────────────────┘  lógica  │ Cron (pg_cron+pg_net) ── agenda as funções │
                                      └──────────────┬────────────────────────────┘
                                                     │ chaves só no servidor
                       brapi.dev · CoinGecko · Banco Central (SGS) · Tesouro Transparente · Finnhub
```

* **Movimentações são a fonte de verdade.** Posições/preço médio são recalculados por trigger no banco (PL/pgSQL)
  e pelo mesmo algoritmo em TypeScript para prévias e validação.
* **Cotações nunca inventadas:** falhas preservam a última cotação válida, marcada como desatualizada.
* **Privacidade:** RLS em todas as tabelas; nenhum dado financeiro fica no aparelho, salvo se você ativar o modo offline.

## Estrutura

```
src/                       app (páginas, componentes, dados, importador, exportação)
supabase/migrations/       schema, funções/triggers, RLS, agendamentos, helpers
supabase/functions/        Edge Functions + _shared (provedores e biblioteca de domínio)
tests/unit, tests/db, tests/e2e   testes
scripts/                   testes de banco, servidor local de funções, ícones, verificação das APIs
docs/                      documentação
```

## Desenvolvimento

```bash
npm install
```
```bash
npx supabase start
```
```bash
npm run dev
```

Testes:

```bash
npm run typecheck
```
```bash
npm test
```
```bash
npm run test:db
```
```bash
npm run test:providers
```

E2E (com `npx supabase start`, `npm run dev:functions` e `npm run build && npx vite preview --port 4173` rodando):

```bash
IMPORT_FIXTURE=/caminho/Controlador_de_investimentos.xlsx npm run test:e2e
```

## Licença

Uso pessoal.
