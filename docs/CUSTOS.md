# Estimativa de custos de manutenção

Para **uso pessoal**, o InvestControl roda com **custo zero** nos planos gratuitos abaixo (valores de nov/2026 —
confira as páginas oficiais antes de contratar qualquer coisa).

| Serviço | Plano | Custo | Consumo estimado do InvestControl |
| --- | --- | --- | --- |
| Supabase | Free | R$ 0 | Banco < 50 MB; ~11 mil chamadas de Edge Functions/mês (limite: 500 mil); 1 usuário (limite: 50 mil) |
| Vercel (ou Netlify / Cloudflare Pages) | Hobby/Free | R$ 0 | Site estático pequeno (~3 MB) |
| brapi.dev | Gratuito | R$ 0 | ~6–9 mil req/mês para ~20 ativos da B3 (limite: 15 mil) |
| CoinGecko | Demo | R$ 0 | ~8,6 mil req/mês com atualização a cada 5 min (limite: 10 mil) |
| Banco Central / Tesouro | Dados abertos | R$ 0 | ~60 req/mês |
| GitHub | Free (repositório privado) | R$ 0 | — |
| **Total** | | **R$ 0/mês** | |

## Pontos de atenção do plano gratuito

* **Pausa por inatividade (Supabase Free):** projetos gratuitos podem ser pausados após 1 semana sem atividade.
  Abrir o app regularmente mantém o projeto ativo. Se pausar, basta clicar em **Restore** no painel (os dados são mantidos).
* **E-mails:** o serviço de e-mail embutido do Supabase é limitado; um SMTP gratuito (Resend, Brevo) resolve.
* **Atualização das ações a cada 30 min** e **3 meses de histórico** são limites do plano gratuito da brapi.

## Upgrades opcionais (somente se você quiser)

| Upgrade | Custo aproximado | Benefício |
| --- | --- | --- |
| brapi Startup | ~R$ 100/mês | Dividendos automáticos, até 10 ativos por requisição, dados a cada 15 min, 1 ano de histórico |
| Supabase Pro | US$ 25/mês | Sem pausa por inatividade, backups diários, mais limites |
| Domínio próprio (.com.br) | ~R$ 40/ano | Endereço personalizado |

Nenhum serviço pago foi contratado na construção do projeto.
