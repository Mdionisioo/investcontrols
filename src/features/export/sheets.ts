// Planilhas padrão de exportação (carteira, movimentações, proventos, renda fixa, metas).
import type { PortfolioModel } from '@/data/model';
import type { Asset, DividendReceipt, Transaction } from '@/data/types';
import type { SheetSpec } from './exporters';

const TX: Record<string, string> = {
  buy: 'Compra', sell: 'Venda', deposit: 'Aporte', withdrawal: 'Saque', transfer: 'Transferência', bonus: 'Bonificação', split: 'Desdobramento',
  reverse_split: 'Grupamento', amortization: 'Amortização', redemption: 'Resgate', opening_balance: 'Saldo inicial', dividend_withdrawal: 'Retirada de proventos',
};
const DIV: Record<string, string> = { dividend: 'Dividendo', jcp: 'JCP', fii_income: 'Rendimento FII', fiagro_income: 'Rendimento FIAGRO', other: 'Outro' };
const ST: Record<string, string> = { announced: 'Anunciado', estimated: 'Estimado', pending: 'Pendente', received: 'Recebido', cancelled: 'Cancelado' };

export function holdingsSheet(model: PortfolioModel, catName: (id: string | null) => string): SheetSpec<PortfolioModel['holdings'][number]> {
  return {
    name: 'Carteira', rows: model.holdings, columns: [
      { header: 'Ticker', value: (h) => h.asset.ticker }, { header: 'Nome', value: (h) => h.asset.name },
      { header: 'Categoria', value: (h) => catName(h.category_id) }, { header: 'Quantidade', value: (h) => h.position.quantity, type: 'number' },
      { header: 'Preço médio', value: (h) => h.position.avg_price, type: 'money' }, { header: 'Cotação (R$)', value: (h) => h.price_brl, type: 'money' },
      { header: 'Total investido', value: (h) => h.cost_basis, type: 'money' }, { header: 'Valor atual', value: (h) => h.market_value, type: 'money' },
      { header: 'Lucro/prejuízo', value: (h) => h.unrealized, type: 'money' }, { header: 'Rentabilidade (%)', value: (h) => h.unrealized_pct, type: 'pct' },
      { header: 'Proventos recebidos', value: (h) => h.dividends_total, type: 'money' }, { header: '% da carteira', value: (h) => h.weight_total, type: 'pct' },
      { header: 'Fonte do valor', value: (h) => ({ quote: h.quote?.source ?? 'cotação', curve: 'curva contratada', manual: 'valor manual', none: 'sem cotação' }[h.value_source]) },
      { header: 'Horário da cotação', value: (h) => h.quote?.quote_time ?? null },
    ],
  };
}

export function transactionsSheet(txs: Transaction[], assets: Map<string, Asset>): SheetSpec<Transaction> {
  return {
    name: 'Movimentações', rows: txs, columns: [
      { header: 'Data', value: (t) => t.trade_date, type: 'date' },
      { header: 'Tipo', value: (t) => (t.type === 'buy' && t.funding_source === 'dividends' ? 'Reinvestimento' : TX[t.type]) },
      { header: 'Ativo', value: (t) => (t.asset_id ? assets.get(t.asset_id)?.ticker : '') }, { header: 'Quantidade', value: (t) => t.quantity, type: 'number' },
      { header: 'Preço unitário', value: (t) => t.unit_price, type: 'money' }, { header: 'Valor bruto', value: (t) => t.gross_amount, type: 'money' },
      { header: 'Taxas', value: (t) => t.fees, type: 'money' }, { header: 'Impostos', value: (t) => t.taxes, type: 'money' },
      { header: 'Valor líquido', value: (t) => t.net_amount, type: 'money' }, { header: 'Fator', value: (t) => t.factor, type: 'number' },
      { header: 'Origem dos recursos', value: (t) => (t.funding_source ? { new_money: 'Novo aporte', cash: 'Caixa', dividends: 'Dividendos' }[t.funding_source] : '') },
      { header: 'Custo desconhecido', value: (t) => (t.cost_unknown ? 'Sim' : '') }, { header: 'Observações', value: (t) => t.notes ?? '' },
    ],
  };
}

export function receiptsSheet(rs: DividendReceipt[], assets: Map<string, Asset>): SheetSpec<DividendReceipt> {
  return {
    name: 'Proventos', rows: rs, columns: [
      { header: 'Ativo', value: (r) => assets.get(r.asset_id)?.ticker }, { header: 'Tipo', value: (r) => DIV[r.type] }, { header: 'Status', value: (r) => ST[r.status] },
      { header: 'Data de anúncio', value: (r) => r.announcement_date, type: 'date' }, { header: 'Data-com', value: (r) => r.record_date, type: 'date' },
      { header: 'Data-ex', value: (r) => r.ex_date, type: 'date' }, { header: 'Pagamento previsto', value: (r) => r.payment_date, type: 'date' },
      { header: 'Recebimento', value: (r) => r.received_date, type: 'date' }, { header: 'Qtd elegível', value: (r) => r.eligible_quantity, type: 'number' },
      { header: 'Valor por cota', value: (r) => r.amount_per_share, type: 'number' }, { header: 'Valor bruto', value: (r) => r.gross_amount, type: 'money' },
      { header: 'Impostos retidos', value: (r) => r.withheld_tax, type: 'money' }, { header: 'Valor líquido', value: (r) => r.net_amount, type: 'money' },
      { header: 'Origem', value: (r) => ({ manual: 'Manual', import: 'Importação', auto: 'Automático' }[r.source]) },
    ],
  };
}

export function allocationSheet(model: PortfolioModel): SheetSpec<PortfolioModel['allocation']['classes'][number]> {
  return {
    name: 'Alocação', rows: model.allocation.classes, columns: [
      { header: 'Classe', value: (c) => c.name }, { header: 'Valor atual', value: (c) => c.value, type: 'money' },
      { header: '% atual', value: (c) => c.pct, type: 'pct' }, { header: '% meta', value: (c) => c.target_pct, type: 'pct' },
      { header: 'Diferença (p.p.)', value: (c) => c.diff_pp, type: 'pct' }, { header: 'Tolerância (p.p.)', value: (c) => c.tolerance_pct, type: 'pct' },
      { header: 'Necessário p/ meta', value: (c) => c.needed_to_target, type: 'money' },
      { header: 'Status', value: (c) => ({ below: 'Abaixo da meta', balanced: 'Equilibrada', above: 'Acima da meta' }[c.status]) },
    ],
  };
}
