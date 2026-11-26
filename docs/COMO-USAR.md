# Como usar o InvestControl no dia a dia

> Antes: o app precisa estar publicado (Supabase + Vercel) — siga [CONFIGURACAO.md](CONFIGURACAO.md).
> Este guia começa no momento em que você abre o endereço do app pela primeira vez.

## Mapa do app

Barra inferior (celular) ou menu lateral (computador):

| Seção | Para que serve |
| --- | --- |
| **Início** | Patrimônio, lucro, dividendos, meta do mês e gráficos |
| **Carteira** | Todos os ativos, com cotação, preço médio e lucro |
| **Dividendos** | Proventos recebidos/anunciados, calendário e saldo de dividendos |
| **Aportes** | Quanto comprar de cada ativo no mês, alocação e metas |
| **Mais** | Movimentações, Renda fixa, Rentabilidade, Watchlist, Simulador, Metas, Relatórios, Importação/exportação, Notificações, Configurações |

Ícones no topo: **↻** atualiza cotações · **👁** oculta os valores (privacidade) · **🔔** notificações.

---

## Parte 1 — Primeira vez (uns 20 minutos)

### 1. Criar a conta
1. Abra o endereço do app e toque em **Criar conta**.
2. Preencha nome, e-mail e senha (8+ caracteres, com letras e números).
3. Abra o e-mail de confirmação **no mesmo aparelho** e toque no link. Você já entra no app.

### 2. Instalar no iPhone
Safari › **Compartilhar** › **Adicionar à Tela de Início** › **Adicionar**. A partir daí, abra sempre pelo ícone.

### 3. Cadastrar suas corretoras (opcional, recomendado)
**Mais › Configurações › Corretoras** › digite o nome (ex.: XP, NuInvest, Binance) › **Adicionar**.

### 4. Importar a planilha
1. **Mais › Importação e exportação › Importar planilha** › escolha `Controlador de investimentos.xlsx`.
2. Revise as abas da prévia (nada é gravado ainda):
   - **Verificações:** avisos encontrados (duplicidades, dados incompletos, cotações antigas).
   - **Posições:** quantidade de cada ativo e quanto entra como “saldo inicial com custo desconhecido”.
   - **Proventos:** 4 duplicados já marcados para ignorar. A linha 54 (VGIA11, maio) é uma *possível* duplicidade:
     ligue a chave só se foi mesmo outro pagamento.
   - **Metas**, **Renda fixa e watchlist:** deixe as opções ligadas.
   - Em **Posições**, escolha a **Corretora**, se quiser.
3. Toque em **Confirmar importação** e aguarde a mensagem de que as quantidades **conferem com a planilha**.

### 5. Completar a renda fixa
A planilha só tinha os valores (CDI R$ 250, Tesouro Selic R$ 180,43, Tesouro IPCA+ R$ 107). Para o app calcular os rendimentos:
1. **Mais › Renda fixa** › no cartão do investimento, menu **⋮** › **Completar dados do contrato**.
2. Preencha indexador e percentual (ex.: 100% do CDI), taxa (para IPCA+/prefixado), **data de aplicação**,
   **vencimento** e **valor aplicado** › **Salvar**.

Dica: para o Tesouro, se souber o título exato (ex.: Tesouro IPCA+ 2035), você pode excluir o item importado e criar
uma **+ Aplicação** escolhendo o título no catálogo — assim o app mostra também o preço de mercado oficial.

### 6. Informar o custo das posições antigas (opcional)
Sem o custo, o app não calcula lucro nem rentabilidade dessas posições. Se tiver as notas de corretagem:
1. **Mais › Movimentações** › filtro **Saldo inicial**.
2. Em cada item: **⋮ › Editar** › desmarque **Custo de aquisição desconhecido** › informe o **preço médio** › **Salvar alterações**.

### 7. Definir as metas das criptomoedas
**Aportes › Metas** › na classe *Criptomoedas*, informe o % de cada moeda (a soma deve dar 100%) › **Salvar metas**.
Aqui você também ajusta as metas por categoria (soma 100%) e pode **Separar categorias agrupadas** (FIIs × FIAGROs).

### 8. Segurança e preferências
- **Configurações › Conta e segurança › Verificação em duas etapas › Ativar** (use um app autenticador).
- **Configurações › Notificações:** escolha os alertas e, com o app instalado, ative o push.
- **Configurações › Preferências:** “Ocultar valores ao abrir” e “Cache offline” (para ver dados sem internet).

---

## Parte 2 — Rotina

### Todo mês: aporte
1. **Aportes › Aporte do mês.** O valor já vem com o seu aporte mensal (R$ 300).
2. Se quiser, ligue **Incluir dividendos disponíveis** ou **Incluir saldo em caixa**.
3. Mantenha a estratégia **Inteligente** (prioriza o que está mais abaixo da meta). Informe as taxas e o
   **valor mínimo por ordem** da sua corretora, se houver.
4. Veja quanto comprar de cada ativo e o **saldo restante**.
5. **Faça as compras na sua corretora.** O app não executa ordens.
6. De volta ao app, toque no **carrinho 🛒** ao lado de cada ativo: o formulário já vem preenchido. Ajuste para o preço
   e a quantidade **reais** da nota e toque em **Registrar**.
7. Toque em **Salvar simulação do mês** para acompanhar em **Histórico**.

> A sugestão não altera a carteira. Só as compras registradas contam.

### Sempre que comprar ou vender
**Mais › Movimentações › Nova** (ou **Carteira › + Movimentação**):
- **Compra:** ativo, data, quantidade, preço, taxas. Em **Origem do dinheiro**, escolha **Novo aporte** (dinheiro novo)
  ou **Saldo em caixa**.
- **Venda:** o app calcula o lucro realizado pelo preço médio e bloqueia venda maior que a posição.
- **Ativo novo:** digite o ticker; se não aparecer, toque em **Buscar “…” na B3, CoinGecko, Tesouro…**.
- Outros tipos: Aporte em caixa, Saque, Transferência entre corretoras, Bonificação, Desdobramento, Grupamento,
  Amortização, Resgate.

### Quando cair um dividendo
1. **Dividendos › + Provento**: ativo, tipo, data de recebimento e **valor por cota**.
   A quantidade da data-com é preenchida sozinha. Para JCP, o IR de 17,5% é estimado.
   - Se o provento já aparecia como **Anunciado/Pendente**, basta tocar em **✓** para confirmar.
2. Escolha o que fazer: **Manter como saldo**, **Reinvestir** ou **Retirar**.
3. Ao reinvestir, registre a compra como **Reinvestimento de dividendos**. Ela sai do saldo de dividendos e
   **não conta como aporte**.

Veja também **Dividendos › Calendário**: recebidos em verde, anunciados em azul e estimativas tracejadas (não garantidas).

### Eventos da empresa
Desdobramento, grupamento ou bonificação: registre em **Movimentações** com o fator (ex.: 1 ação vira 2 → fator 2).
Quando a fonte de dados informa o evento, ele aparece na página do ativo com o botão **Registrar**.

### Renda fixa
- Nova aplicação: **Renda fixa › + Aplicação**.
- Resgate: **⋮ › Registrar resgate**, com o valor bruto e o IR retido. O app avisa quando o vencimento se aproxima.

---

## Parte 3 — Acompanhar

| Onde | O que olhar |
| --- | --- |
| **Início** | Patrimônio, variação do dia, meta do mês, próximos proventos. Use os filtros 7D…Início nos gráficos |
| **Carteira** | Toque em um ativo para ver histórico de preços, movimentações, proventos e preferências (favorito, **bloquear para novos aportes**, prioritário) |
| **Aportes › Alocação** | Categorias abaixo (amarelo), equilibradas (verde) ou acima da meta (vermelho) |
| **Mais › Rentabilidade** | TWR, XIRR e comparação com CDI, Selic, IPCA, Ibovespa e IFIX (precisa de alguns dias de histórico) |
| **Mais › Watchlist** | Ativos que você acompanha: preço-alvo, notas e **alertas de preço** |
| **Mais › Metas financeiras** | Objetivos como “R$ 10 mil investidos” ou “R$ 100/mês em dividendos” |
| **Mais › Simulador** | Projeção do patrimônio em cenários (são hipóteses, não promessas) |
| **Mais › Relatórios** | Relatório mensal, anual etc., com download em **PDF** ou **Excel** |

### Selos das cotações
- **Atrasada:** preço com o atraso do plano gratuito, cerca de 30 min (não é tempo real).
- **Mercado fechado:** último preço do pregão.
- **Desatualizada:** a atualização falhou; vale o último preço válido.
- **Indisponível:** ainda sem cotação. Para a B3, confira o token da brapi em **Configurações › Integrações**.

As cotações se atualizam sozinhas no servidor, mesmo com o app fechado. Ao abrir, o app pede as que estiverem vencidas;
o botão **↻** força uma atualização (no máximo a cada 2 minutos).

---

## Parte 4 — Segurança dos dados

- **Backup:** uma vez por mês, **Importação e exportação › Exportar e backup › Baixar backup**. Guarde o arquivo em local seguro.
- **Restaurar:** a aba **Restaurar** valida o arquivo e o recria como uma carteira nova (nunca sobrescreve).
- **Errou uma importação?** **Histórico de importações › Desfazer**.
- **Errou uma movimentação?** **⋮ › Editar** ou **Excluir**. As posições são recalculadas automaticamente.

## Perguntas rápidas

| Situação | O que fazer |
| --- | --- |
| “Saldo de dividendos insuficiente” | O reinvestimento é maior que os proventos registrados: registre o provento antes |
| “Quantidade superior à disponível” | Falta registrar uma compra anterior à venda |
| Lucro aparece “—” ou “parcial” | Há posições com custo desconhecido (Parte 1, passo 6) |
| Rentabilidade “histórico insuficiente” | O registro diário começa após a publicação; aguarde alguns dias |
| Ativo na categoria errada | Toque no ativo › **Preferências do ativo › Categoria** |
| Quero outra carteira (ex.: reserva) | **Configurações › Carteiras** › escolha um modelo; troque de carteira pelo nome no topo |
