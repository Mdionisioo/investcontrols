// Agregações de proventos, yield e projeções (estimativas sempre identificadas).
import type { DividendReceipt } from './types.ts';
import { addDays, addMonths, monthKey, type ISODate } from './dates.ts';

export const effectiveDate = (r: Pick<DividendReceipt, 'received_date' | 'payment_date' | 'record_date' | 'ex_date'>) =>
  r.received_date ?? r.payment_date ?? r.record_date ?? r.ex_date ?? null;

export function groupByMonth(receipts: DividendReceipt[], statuses: DividendReceipt['status'][] = ['received']) {
  const map = new Map<string, { gross: number; net: number; count: number }>();
  for (const r of receipts) {
    if (!statuses.includes(r.status)) continue;
    const d = effectiveDate(r);
    if (!d) continue;
    const k = monthKey(d);
    const cur = map.get(k) ?? { gross: 0, net: 0, count: 0 };
    cur.gross += Number(r.gross_amount); cur.net += Number(r.net_amount); cur.count++;
    map.set(k, cur);
  }
  return [...map.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([month, v]) => ({ month, ...v }));
}

export function totalsSummary(receipts: DividendReceipt[], today: ISODate) {
  const received = receipts.filter((r) => r.status === 'received');
  const sumIf = (pred: (r: DividendReceipt) => boolean) => received.filter(pred).reduce((s, r) => s + Number(r.net_amount), 0);
  const month = monthKey(today);
  const year = today.slice(0, 4);
  const last12From = addMonths(today, -12);
  const total = sumIf(() => true);
  const last12 = sumIf((r) => (effectiveDate(r) ?? '') > last12From);
  const firstDate = received.map(effectiveDate).filter(Boolean).sort()[0] as ISODate | undefined;
  let monthsActive = 0;
  if (firstDate) {
    const [y1, m1] = firstDate.split('-').map(Number);
    const [y2, m2] = today.split('-').map(Number);
    monthsActive = Math.max(1, (y2 - y1) * 12 + (m2 - m1) + 1);
  }
  return {
    month: sumIf((r) => (effectiveDate(r) ?? '').startsWith(month)),
    year: sumIf((r) => (effectiveDate(r) ?? '').startsWith(year)),
    total,
    last12,
    avgMonthly12: last12 / 12,
    avgMonthlySinceStart: monthsActive ? total / monthsActive : 0,
    monthsActive,
    upcoming: receipts
      .filter((r) => (r.status === 'announced' || r.status === 'pending') && (r.payment_date ?? '9999') >= today)
      .sort((a, b) => (a.payment_date ?? '').localeCompare(b.payment_date ?? '')),
    pendingConfirmation: receipts.filter((r) => r.status === 'pending' || (r.status === 'announced' && (r.payment_date ?? '9999') < today)),
  };
}

export function byAsset(receipts: DividendReceipt[]) {
  const map = new Map<string, { net: number; gross: number; count: number }>();
  for (const r of receipts) {
    if (r.status !== 'received') continue;
    const cur = map.get(r.asset_id) ?? { net: 0, gross: 0, count: 0 };
    cur.net += Number(r.net_amount); cur.gross += Number(r.gross_amount); cur.count++;
    map.set(r.asset_id, cur);
  }
  return map;
}

/**
 * Dividend yield 12m de um ativo (metodologia explícita):
 * soma dos valores por cota com pagamento nos últimos 12 meses ÷ cotação atual.
 */
export function dividendYield12m(receipts: DividendReceipt[], assetId: string, price: number | null, today: ISODate) {
  if (!price || price <= 0) return null;
  const from = addMonths(today, -12);
  const perShare = uniquePerShare(receipts.filter((r) => r.asset_id === assetId && r.status === 'received'
    && (effectiveDate(r) ?? '') > from && (effectiveDate(r) ?? '') <= today));
  if (perShare === 0) return null;
  return (perShare / price) * 100;
}

/** Yield on cost 12m: valores por cota recebidos nos últimos 12 meses ÷ preço médio. */
export function yieldOnCost12m(receipts: DividendReceipt[], assetId: string, avgPrice: number | null, today: ISODate) {
  if (!avgPrice || avgPrice <= 0) return null;
  const from = addMonths(today, -12);
  const perShare = uniquePerShare(receipts.filter((r) => r.asset_id === assetId && r.status === 'received'
    && (effectiveDate(r) ?? '') > from && (effectiveDate(r) ?? '') <= today));
  if (perShare === 0) return null;
  return (perShare / avgPrice) * 100;
}

function uniquePerShare(rs: DividendReceipt[]): number {
  // soma valor bruto por cota (um pagamento por data/tipo)
  const seen = new Set<string>();
  let s = 0;
  for (const r of rs) {
    const k = `${effectiveDate(r)}|${r.type}|${r.amount_per_share}`;
    if (seen.has(k)) continue;
    seen.add(k);
    if (r.amount_per_share != null) s += Number(r.amount_per_share);
    else if (r.eligible_quantity) s += Number(r.gross_amount) / Number(r.eligible_quantity);
  }
  return s;
}

/** Valor previsto de um provento anunciado: quantidade elegível na data-com × valor por cota. */
export function expectedAmount(eligibleQty: number, perShare: number, withholdingRate = 0) {
  const gross = eligibleQty * perShare;
  const tax = gross * withholdingRate;
  return { gross, tax, net: gross - tax };
}

/** Projeção mensal a partir das estimativas pessoais (identificada como estimativa). */
export function projectFromEstimates(
  estimates: { asset_id: string; amount_per_share: number; frequency: string }[],
  quantities: Map<string, number>,
): { monthlyEstimate: number; perAsset: { asset_id: string; monthly: number }[] } {
  const perMonth = (f: string) => (f === 'monthly' ? 1 : f === 'quarterly' ? 1 / 3 : f === 'semiannual' ? 1 / 6 : f === 'annual' ? 1 / 12 : 0);
  const perAsset = estimates.map((e) => ({
    asset_id: e.asset_id,
    monthly: (quantities.get(e.asset_id) ?? 0) * Number(e.amount_per_share) * perMonth(e.frequency),
  }));
  return { monthlyEstimate: perAsset.reduce((s, p) => s + p.monthly, 0), perAsset };
}

export function dedupeKeyForReceipt(r: {
  asset_id: string; type: string; record_date?: string | null; payment_date?: string | null;
  received_date?: string | null; amount_per_share?: number | null; eligible_quantity?: number | null; gross_amount: number;
}): string {
  const date = r.received_date ?? r.payment_date ?? r.record_date ?? '';
  return [r.asset_id, r.type, date, round6(r.amount_per_share), round6(r.eligible_quantity), round6(r.gross_amount)].join('|');
}

function round6(v: number | null | undefined) {
  return v == null ? '' : (Math.round(Number(v) * 1e6) / 1e6).toString();
}

export function nextDates(from: ISODate, days: number): ISODate[] {
  return Array.from({ length: days }, (_, i) => addDays(from, i));
}
