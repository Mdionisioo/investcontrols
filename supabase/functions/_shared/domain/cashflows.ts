// Saldos e fluxos financeiros da carteira.
//  * Caixa (saldo disponível para investir): aportes − saques − compras com caixa + vendas/resgates/amortizações
//  * Carteira de dividendos: proventos líquidos recebidos − reinvestidos − retirados
//  * Capital próprio: aportes + compras com dinheiro novo + saldos iniciais com custo conhecido − saques
//    (reinvestimentos de dividendos NÃO são capital próprio)
import type { DividendReceipt, DividendReinvestment, Transaction } from './types.ts';
import type { ISODate } from './dates.ts';
import { normalizeAmounts } from './positions.ts';

export interface PortfolioBalances {
  cash: number;
  dividendsReceived: number;
  dividendsReinvested: number;
  dividendsWithdrawn: number;
  dividendBalance: number;
  contributions: number;           // entradas de capital próprio
  withdrawals: number;             // saídas de capital próprio
  netContributions: number;        // contributions − withdrawals
  hasUnknownContribution: boolean; // existe saldo inicial com custo desconhecido
}

export function computeBalances(
  txs: Transaction[], receipts: DividendReceipt[], reinvestments: DividendReinvestment[], upTo?: ISODate,
): PortfolioBalances {
  let cash = 0, contributions = 0, withdrawals = 0, dividendsWithdrawn = 0, unknown = false;
  for (const t of txs) {
    if (upTo && t.trade_date > upTo) continue;
    const net = t.net_amount ?? normalizeAmounts(t).net ?? 0;
    switch (t.type) {
      case 'deposit': cash += net; contributions += net; break;
      case 'withdrawal': cash -= net; withdrawals += net; break;
      case 'buy':
        if (t.funding_source === 'cash') cash -= net;
        else if (t.funding_source !== 'dividends') contributions += net; // new_money (padrão)
        break;
      case 'opening_balance':
        if (t.cost_unknown) unknown = true; else contributions += net;
        break;
      case 'sell': case 'redemption': case 'amortization': cash += net; break;
      case 'dividend_withdrawal': dividendsWithdrawn += net; break;
    }
  }
  const dividendsReceived = receipts
    .filter((r) => r.status === 'received' && (!upTo || (r.received_date ?? r.payment_date ?? '') <= upTo))
    .reduce((s, r) => s + Number(r.net_amount), 0);
  const dividendsReinvested = reinvestments
    .filter((r) => !upTo || r.reinvested_on <= upTo)
    .reduce((s, r) => s + Number(r.amount), 0);
  return {
    cash,
    dividendsReceived,
    dividendsReinvested,
    dividendsWithdrawn,
    dividendBalance: dividendsReceived - dividendsReinvested - dividendsWithdrawn,
    contributions,
    withdrawals,
    netContributions: contributions - withdrawals,
    hasUnknownContribution: unknown,
  };
}

/**
 * Fluxos externos da carteira (para TWR/XIRR): positivos = dinheiro que entrou,
 * negativos = dinheiro que saiu. Proventos recebidos são rendimento interno
 * (não são fluxo externo); retiradas de proventos são saídas.
 */
export function externalFlows(txs: Transaction[]): { date: ISODate; amount: number }[] {
  const out: { date: ISODate; amount: number }[] = [];
  for (const t of txs) {
    const net = t.net_amount ?? normalizeAmounts(t).net ?? 0;
    if (t.type === 'deposit') out.push({ date: t.trade_date, amount: net });
    else if (t.type === 'withdrawal' || t.type === 'dividend_withdrawal') out.push({ date: t.trade_date, amount: -net });
    else if (t.type === 'buy' && (t.funding_source ?? 'new_money') === 'new_money') out.push({ date: t.trade_date, amount: net });
    else if (t.type === 'opening_balance' && !t.cost_unknown) out.push({ date: t.trade_date, amount: net });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}
