# Checklist de funcionalidades

Legenda:
**✅ T** implementado e coberto por teste automatizado (unitário, banco ou E2E) ·
**✅** implementado e verificado manualmente/por compilação ·
**⚙️** implementado; depende de configuração externa (chave, conta ou serviço) ·
**⚠️** implementado com limitação documentada ·
**❌** não implementado.

Testes: 39 unitários (Vitest, incluindo a planilha real), testes SQL de banco/RLS, 44 verificações E2E (Playwright, iPhone 13 emulado + computador) e verificação ao vivo das 4 fontes públicas.

## 1. Identidade
| Item | Status |
| --- | --- |
| Nome InvestControl, português, BRL, America/Sao_Paulo, DD/MM/AAAA | ✅ T |
| PWA instalável, prioridade para celular, iPhone/iPad/Android/computador | ✅ T (manifest/SW testados; iPhone real não testado — ver relatório) |
| Design premium, modo claro e escuro | ✅ |

## 2. Tecnologias
| Item | Status |
| --- | --- |
| React 19, TypeScript, Tailwind 4, Vite 8, Recharts 3 | ✅ |
| Shadcn/UI | ⚠️ componentes no padrão shadcn (Radix + Tailwind + CVA) escritos no projeto, sem o CLI |
| Supabase (PostgreSQL, Auth, Edge Functions, Cron/pg_cron + pg_net, Vault) | ✅ T |
| Service Worker (Workbox) e Web App Manifest | ✅ T |
| Importação XLSX (leitor próprio com tipos vinculados) / exportação XLSX (write-excel-file) | ✅ T |

## 3. PWA
| Item | Status |
| --- | --- |
| Instalação pelo Safari, ícone, Apple Touch Icon, 192/512 + maskable, standalone, áreas seguras | ✅ T |
| Tela de instruções de instalação (iPhone/Android/computador) | ✅ T |
| Atualização automática do código | ✅ (autoUpdate + aviso “versão atualizada”) |
| Cache só de arquivos estáticos; dados financeiros offline apenas se o usuário ativar | ✅ |
| Abrir sem internet e sinalizar conexão indisponível | ✅ T |
| Sincronização após reconectar | ✅ (consultas recarregam; operações feitas offline ficam pausadas e são enviadas ao reconectar enquanto o app estiver aberto) |
| Limpeza de dados locais no logout | ✅ T |
| Cotações independentes do Service Worker (servidor) | ✅ T |

## 4. Autenticação e segurança
| Item | Status |
| --- | --- |
| Cadastro, login, verificação de e-mail, sessão persistente, logout | ✅ T |
| Recuperação de senha por e-mail | ✅ T |
| Alteração de senha | ✅ |
| Login com Google | ⚙️ (requer credenciais OAuth; não testado) |
| Dois fatores (TOTP) — ativar, desafio no login, desativar | ✅ (não coberto pelo E2E) |
| Exclusão de conta com confirmação | ✅ T |
| Exportação dos dados pessoais | ✅ T |
| RLS em todas as tabelas; validação também nas funções; anon sem acesso | ✅ T |
| Nenhuma chave privada no frontend; segredos via Supabase secrets/Vault | ✅ |

## 5. Dashboard
| Item | Status |
| --- | --- |
| Patrimônio, capital próprio, saldo disponível, lucro realizado/não realizado | ✅ T |
| Rentabilidade acumulada, mensal e anual (TWR) | ✅ (exibe “histórico insuficiente” sem registros) |
| Variação diária atribuída ao mercado | ✅ T |
| Dividendos mês/ano/total/reinvestidos/disponíveis, próximos anunciados | ✅ T |
| Meta mensal de aporte e progresso | ✅ T |
| Data/hora da última atualização das cotações | ✅ T |
| Gráficos: evolução patrimonial, distribuição, aportes, dividendos, rentabilidade, por categoria, investido × patrimônio | ✅ T |
| Filtros 7D/30D/3M/6M/1A/início/personalizado | ✅ |
| Ocultar valores | ✅ |
| Sem histórico inventado | ✅ T |

## 6. Portfólio
| Item | Status |
| --- | --- |
| 15 categorias iniciais; criar/editar/excluir categorias | ✅ T |
| Campos por ativo (nome, ticker, logo, categoria, segmento, qtd, PM, cotação, investido, posição, variação R$/%, lucro, rentabilidade, proventos, % carteira, % categoria, meta, corretora, horário) | ✅ T |
| Pesquisar, ordenar, filtrar, favoritar | ✅ |
| Página do ativo (histórico, gráfico, movimentações, proventos, indicadores, eventos societários) | ✅ |

## 7. Importação da planilha
| Item | Status |
| --- | --- |
| Leitura das 8 abas e tickers dos tipos de dados vinculados do Excel | ✅ T (planilha real) |
| Ativos, quantidades, saldos, categorias, metas por categoria e por ativo, tolerâncias | ✅ T |
| Compras, proventos, reinvestimentos, watchlist, estimativas | ✅ T |
| Assistente com prévia; erros de fórmula; tipos vinculados; tickers ausentes; incompletos | ✅ T |
| Duplicados (4 exatos) e possível duplicidade (1) com decisão do usuário | ✅ T |
| Divergência portfólio × compras → saldo inicial com custo desconhecido | ✅ T |
| Reinvestimento = compra (sem contar duas vezes) | ✅ T |
| Valores desatualizados sinalizados; preços da planilha só como referência | ✅ T |
| Reimportação idempotente; desfazer importação | ✅ T |

## 8–9. Cotações e automação
| Item | Status |
| --- | --- |
| brapi (ações, FIIs, FIAGROs, ETFs, BDRs, variação, máx./mín., histórico) | ✅ T ao vivo para ativos de teste; ⚙️ demais exigem `BRAPI_TOKEN` gratuito |
| Dividendos/indicadores via brapi | ⚠️ não cobertos pelo plano gratuito: limitação registrada, cadastro manual mantido |
| CoinGecko em BRL por id único | ✅ T ao vivo |
| BCB: CDI, Selic, IPCA, câmbio | ✅ T ao vivo |
| Tesouro: preços e taxas | ✅ T ao vivo (Tesouro Transparente; data-base com atraso) |
| Internacionais + câmbio | ⚙️ Finnhub implementado, não testado ao vivo (requer chave) |
| Provedores desacoplados | ✅ |
| Supabase Cron + Edge Functions, cache compartilhado, consultas agrupadas, orçamento, backoff, logs, monitoramento | ✅ T (cadeia pg_cron → pg_net → função testada) |
| Atualização ao abrir o app e botão manual com intervalo mínimo | ✅ T |
| Última atualização, horário da cotação, fonte, mercado aberto/fechado, atrasada, indisponível, erro | ✅ T |
| Preserva última cotação válida; nunca zero; não apresenta atraso como tempo real | ✅ T |

## 10. Movimentações
| Item | Status |
| --- | --- |
| Compras, vendas, aportes, saques, transferências, reinvestimentos, bonificações, desdobramentos, grupamentos, amortizações, resgates (+ saldo inicial e retirada de proventos) | ✅ T |
| Campos (data, qtd, preço, bruto, taxas, impostos, líquido, corretora, observações) | ✅ T |
| Preço médio com custos; resultado na venda pelo custo médio; PM das restantes preservado | ✅ T |
| Edição/exclusão com confirmação e recálculo | ✅ T |
| Bloqueio de venda acima do disponível (app e banco) | ✅ T |

## 11–12. Dividendos e reinvestimento
| Item | Status |
| --- | --- |
| Tipos, campos e status (anunciado, estimado, pendente, recebido, cancelado) | ✅ |
| Integração automática | ⚙️ depende do plano da brapi (limitação informada no app) |
| Valor previsto pela quantidade na data-com | ✅ T |
| Confirmação manual, anti-duplicidade | ✅ T |
| Mensal, anual, total, média, por ativo, por categoria, DY e YoC com metodologia, reinvestimentos, saldo | ✅ |
| Calendário mensal separando recebido / anunciado / estimativa | ✅ |
| Carteira de dividendos: manter, reinvestir (total/parcial), retirar; não conta como aporte | ✅ T |

## 13–14. Alocação e aportes
| Item | Status |
| --- | --- |
| Metas da planilha; FIIs+FIAGROs com meta combinada e opção de separar | ✅ T |
| Valor/percentual atual, meta, diferença, valor necessário, tolerância, status colorido | ✅ T |
| Metas por ativo; validação de 100% (categorias e ativos) | ✅ T |
| Rebalanceamento: patrimônio projetado, déficits, proporção, ativos, lotes, mínimos, taxas, bloqueados, sobras | ✅ T (500 cenários aleatórios) |
| Nunca ultrapassa o disponível; déficit zero tratado | ✅ T |
| Estratégias fixa, inteligente e manual; simulação sem alterar a carteira; explicação | ✅ T |

## 15–19. Renda fixa, watchlist, rentabilidade, simulador, metas
| Item | Status |
| --- | --- |
| Renda fixa: cadastro completo, curva CDI/Selic/IPCA+/prefixado, IR regressivo, IOF, vencimento, marcação a mercado do Tesouro, contratos incompletos sem inventar | ✅ T (cálculos) |
| Watchlist com cotação, variação, abertura, máx./mín., segmento, indicadores da fonte, preço-alvo, notas, histórico, alertas, compra | ✅ |
| Rentabilidade: TWR, XIRR, mensal/anual, por ativo/categoria, aportes × mercado | ✅ T (cálculos) |
| Comparação CDI, Selic, IPCA | ✅ |
| Comparação Ibovespa e IFIX | ⚙️ requer `BRAPI_TOKEN` (histórico de 3 meses no plano gratuito) |
| Simulador (1/3/5/10/15/20 anos e personalizado, inflação, aumento de aportes, reinvestimento, cenários editáveis) | ✅ T |
| Metas financeiras com progresso, restante e projeção | ✅ |

## 20. Notificações
| Item | Status |
| --- | --- |
| 11 tipos gerados no servidor, configuráveis individualmente | ✅ (geração executada; nem todos os tipos testados individualmente) |
| Notificações internas | ✅ T |
| Push PWA (inclusive iPhone 16.4+ instalado) | ⚙️ requer chaves VAPID; não testado com serviço de push real |

## 21–22. Banco e relatórios
| Item | Status |
| --- | --- |
| Todas as 29 estruturas sugeridas (`opening_balances` como view sobre movimentações) + user_assets, dividend_projections, allocation_target_categories, api_usage, provider_state, app_config, refresh_requests | ✅ T |
| Relacionamentos, índices, constraints, migrations, RLS, precisão decimal | ✅ T |
| Movimentações como fonte; posições consolidadas com recálculo e reconciliação | ✅ T |
| Relatórios mensal/trimestral/semestral/anual/personalizado | ✅ |
| Exportação PDF, XLSX, CSV | ✅ T |
| Backup JSON e restauração com validação (rejeita arquivo adulterado) | ✅ T |

## 23–24. Interface e configurações
| Item | Status |
| --- | --- |
| Menu inferior (Início, Carteira, Dividendos, Aportes, Mais) e menu lateral no computador | ✅ T |
| Sem rolagem horizontal no iPhone (15 telas verificadas) | ✅ T |
| Configurações: carteira, aporte, metas, tolerâncias, categorias, corretoras, tema, frequência, notificações, prioritários, bloqueados, reinvestimento, privacidade | ✅ |
| Várias carteiras (principal, reserva, dividendos, longo prazo, cripto) | ✅ |
