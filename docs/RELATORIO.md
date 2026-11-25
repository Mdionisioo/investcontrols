# Relatório final — InvestControl

## O que foi entregue

Um PWA completo e independente (não depende do Claude nem de assinatura de IA para funcionar):

* **Frontend** React 19 + TypeScript + Tailwind 4 + Vite 8 + Recharts, instalável no iPhone, com modo claro/escuro,
  menu inferior no celular e lateral no computador (`src/`).
* **Banco** PostgreSQL no Supabase com 5 migrations (`supabase/migrations/`): schema, regras de negócio (motor de
  preço médio em PL/pgSQL, saldos, reinvestimentos, auditoria), RLS em todas as tabelas, agendamentos (pg_cron) e helpers.
* **Servidor**: 8 Edge Functions (`supabase/functions/`) — cotações, indicadores/Tesouro, proventos, registro patrimonial
  diário, notificações/push, atualização manual, busca/cadastro de ativos e exclusão de conta.
* **Biblioteca de domínio** compartilhada entre app e servidor (`supabase/functions/_shared/domain/`): posições,
  saldos, alocação, rebalanceamento, renda fixa, TWR/XIRR, dividendos, simulador, calendário de dias úteis.
* **Importador** da planilha com leitura dos “tipos de dados vinculados” do Excel (`src/features/import/`).
* **Documentação**: tutorial de configuração/publicação, instalação no iPhone, APIs, custos e checklist (`docs/`).

## Sua planilha

A análise completa da planilha resultou em:

* 8 ações/FIIs/FIAGROs (PETR4, VULC3, EMBJ3, BBAS3, KNCR11, MXRF11, SNAG11, VGIA11), 7 criptomoedas
  (SHIB, ADA, SOL, LINK, MANA, ETH, MDT) e 3 posições de renda fixa só com valor (CDI R$ 250,00; Tesouro IPCA+ R$ 107,00;
  Tesouro Selic R$ 180,43). Tesouro Prefixado com valor zero não gera posição.
* As células “#VALUE!” eram ações vinculadas do Excel; os tickers foram recuperados dos metadados do arquivo.
* **Proventos:** 59 linhas; 4 duplicados exatos (linhas 53, 55, 56 e 57 repetem 46, 50, 51 e 52) ignorados e
  1 possível duplicidade (linha 54 × 49, VGIA11 em maio) que só entra se você confirmar.
* **Reinvestimentos:** as 2 compras de “Controle de compra” (SNAG11 12/01/2026 e VGIA11 28/01/2026) são as mesmas do
  quadro de reinvestimento — registradas uma única vez, pagas com dividendos (não contam como aporte).
* **Saldos iniciais:** SNAG11 13, VGIA11 21, MXRF11 16 e as demais posições inteiras entram com custo desconhecido,
  porque a planilha não tem o histórico de compra. Nenhum preço médio foi inventado.
* **Metas:** Ações 35%, FIIs+FIAGROs 40%, CDI 10%, Tesouro Selic 5%, Tesouro IPCA+ 5%, Cripto 5%, Prefixado 0%,
  com as tolerâncias da planilha (5; 5; 2; 2; 2; 1,25; 0 p.p.) e as metas individuais de ações e FIIs. As metas
  individuais de criptomoedas estavam vazias e ficam para você definir.
* As cotações da planilha (de 24/08/2026) servem só como referência.

## Testes realizados

| Tipo | Resultado |
| --- | --- |
| Unitários (Vitest) — preço médio, vendas, desdobramentos, custo desconhecido, saldos, alocação, rebalanceamento (inclui 500 cenários aleatórios de orçamento), renda fixa, TWR/XIRR, dividendos, simulador, calendário | 31/31 |
| Importador contra a planilha real | 8/8 |
| Banco (SQL): motor de posições, venda acima do saldo, reinvestimento, caixa, recálculo após edição, isolamento entre usuários, papel anônimo | aprovado |
| E2E (Playwright; iPhone 13 emulado e computador 1440 px) — cadastro, verificação de e-mail, importação real, reimportação idempotente, cotações reais, 15 telas sem rolagem horizontal, R$ 300 sem estourar, venda bloqueada, persistência, PDF/XLSX/CSV, backup e restauração (com rejeição de arquivo adulterado), PWA/offline, isolamento, exclusão de conta, recuperação de senha, logout | 44/44 |
| Fontes ao vivo: brapi, CoinGecko, BCB, Tesouro Transparente | 5/5 |
| Agendamento pg_cron → pg_net → Edge Function (Vault) | aprovado |

Os testes rodaram em um Supabase local (mesmos componentes do Supabase hospedado) com as APIs financeiras reais.

## Pendências e dependências de configuração

O que depende de você (passo a passo em `docs/CONFIGURACAO.md`):

1. Criar o projeto no Supabase, aplicar as migrations, publicar as funções e cadastrar os segredos (inclusive no Vault).
2. **Token gratuito da brapi** — sem ele, só PETR4/VALE3/ITUB4/MGLU3 recebem cotação; Ibovespa e IFIX também dependem dele.
3. Recomendado: chave Demo gratuita da CoinGecko (sem ela o limite é baixo; o app espera e tenta de novo sozinho).
4. Publicar na Vercel (ou Netlify/Cloudflare Pages) e cadastrar as URLs de redirecionamento no Supabase.
5. Opcionais: SMTP próprio para e-mails, Google OAuth, chaves VAPID (push), Finnhub (internacionais).

Limitações conhecidas e itens não testados:

* **iPhone físico:** os testes emularam o iPhone no Chromium. Instalação pelo Safari, áreas seguras e push no iOS
  seguem as especificações da Apple, mas devem ser conferidos no seu aparelho.
* **Push real** (APNs/FCM), **login com Google** e **Finnhub** foram implementados, mas não testados de ponta a ponta
  (dependem de credenciais externas).
* **Proventos automáticos** não estão disponíveis no plano gratuito da brapi; o cadastro manual está completo.
* **Tesouro Direto:** a fonte oficial aberta publica os preços com alguns dias de atraso (data-base sempre exibida).
* Operações feitas sem internet ficam na fila apenas enquanto o app permanece aberto.
* Não há cálculo de IR sobre ganho de capital em ações/DARF (não solicitado).

## Próximos passos sugeridos

1. Seguir o tutorial, importar a planilha e completar os dados de renda fixa.
2. Informar o custo dos saldos iniciais (notas de corretagem) para liberar lucro e rentabilidade desde a compra.
3. Definir as metas individuais de criptomoedas.
