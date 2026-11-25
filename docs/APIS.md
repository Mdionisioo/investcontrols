# Integrações financeiras

Todas as chamadas às APIs acontecem **no servidor** (Edge Functions do Supabase). As chaves ficam nos *secrets*
do Supabase e nunca chegam ao navegador. Cada fonte é um módulo independente em
`supabase/functions/_shared/providers/`, com a mesma interface (`ProviderResult`), para permitir trocar de fornecedor.

| Fonte | Uso | Chave | Limites considerados |
| --- | --- | --- | --- |
| [brapi.dev](https://brapi.dev) | Ações, FIIs, FIAGROs, ETFs, BDRs, Ibovespa (`^BVSP`), IFIX (`IFIX.SA`), busca de ativos | `BRAPI_TOKEN` (gratuito) | Gratuito: 15.000 req/mês, **1 ativo por requisição**, dados a cada 30 min, histórico de 3 meses, sem dividendos/fundamentos |
| [CoinGecko](https://www.coingecko.com/en/api) | Criptomoedas em BRL (consulta agrupada) e histórico de 90 dias | `COINGECKO_API_KEY` (Demo, opcional) | Demo: 30 req/min e 10.000/mês. Sem chave: limite baixo e variável |
| [BCB — SGS](https://dadosabertos.bcb.gov.br) | CDI (12), Selic (11), meta Selic (432), CDI anual (4389), IPCA (433), dólar PTAX (1), euro PTAX (21619) | não precisa | Séries diárias: janelas de até 10 anos por consulta |
| [Tesouro Transparente](https://www.tesourotransparente.gov.br) | Preços (PU) e taxas de todos os títulos do Tesouro Direto | não precisa | Arquivo publicado com alguns dias de atraso (a data-base é exibida) |
| [Finnhub](https://finnhub.io) | Ações/ETFs internacionais (USD), convertidas pela PTAX | `FINNHUB_API_KEY` (gratuito) | 60 req/min |

## Como o consumo é controlado

* **Orçamento mensal** (`app_config.brapi_monthly_budget = 14000`): antes de cada execução, a função calcula
  quantos pregões restam no mês e aumenta o intervalo entre atualizações se necessário (nunca abaixo de 30 min).
* **Cache compartilhado**: uma cotação é buscada uma vez e servida a todos os usuários (`public.quotes`).
* **Atualização manual** (botão ↻): só busca cotações vencidas, com intervalo mínimo de 2 minutos por usuário.
* **Falhas**: novas tentativas com intervalo progressivo; em `429` a fonte entra em espera (`provider_state.backoff_until`).
  A última cotação válida é preservada e marcada como desatualizada — **nunca** substituída por zero.
* **Registro**: toda execução grava `public.sync_logs` (visível em *Configurações › Integrações*).

## Proventos automáticos

`sync-dividends` pede `dividends=true` à brapi. No plano gratuito esse recurso não está disponível: o app registra a
limitação, verifica de novo semanalmente e mantém o **cadastro manual**. Com um plano que cubra dividendos (Startup ou
superior), os proventos anunciados entram como “Anunciado”, com a **quantidade elegível calculada na data-com**
e IRRF estimado (JCP: 17,5% desde 01/2026 — editável em *Configurações › Preferências*).

## Trocar de fornecedor

1. Crie um módulo em `_shared/providers/` que devolva `ProviderResult` (`NormalizedQuote[]`).
2. Use-o em `_shared/quotesSync.ts` no grupo correspondente.
3. Ativos guardam `provider` e `provider_id`; uma migração simples pode remapear os identificadores.

## Verificar as integrações ao vivo

```bash
npm run test:providers
```
