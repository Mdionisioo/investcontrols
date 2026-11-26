// Rentabilidade: TWR (time-weighted), XIRR (money-weighted), retornos mensais
// e comparação com indicadores (CDI, Selic, IPCA, Ibovespa, IFIX).
import type { ISODate } from './dates.ts';
import { diffDays, monthKey } from './dates.ts';

export interface ValuePoint { date: ISODate; value: number }
export interface Flow { date: ISODate; amount: number } // + entrada de capital, − saída

/**
 * TWR encadeando sub-períodos entre registros diários do patrimônio.
 * Convenção: fluxos ocorrem no início do dia em que foram registrados.
 * r = V_t / (V_{t-1} + F_t) − 1
 */
export function timeWeightedReturn(points: ValuePoint[], flows: Flow[]): {
  twr: number | null; series: { date: ISODate; cumulative: number }[];
} {
  const pts = [...points].sort((a, b) => a.date.localeCompare(b.date));
  if (pts.length < 2) return { twr: null, series: [] };
  const flowByDate = new Map<ISODate, number>();
  for (const f of flows) flowByDate.set(f.date, (flowByDate.get(f.date) ?? 0) + f.amount);
  let acc = 1;
  const series = [{ date: pts[0].date, cumulative: 0 }];
  for (let i = 1; i < pts.length; i++) {
    const prev = pts[i - 1];
    const cur = pts[i];
    let F = 0;
    for (const [d, v] of flowByDate) if (d > prev.date && d <= cur.date) F += v;
    const base = prev.value + F;
    if (base <= 0) continue; // sub-período sem capital investido
    acc *= cur.value / base;
    series.push({ date: cur.date, cumulative: acc - 1 });
  }
  return { twr: acc - 1, series };
}

/** XIRR: taxa anual que zera o VPL dos fluxos (convenção do investidor: aportes negativos). */
export function xirr(cashflows: { date: ISODate; amount: number }[]): number | null {
  const cfs = cashflows.filter((c) => Math.abs(c.amount) > 1e-9).sort((a, b) => a.date.localeCompare(b.date));
  if (cfs.length < 2) return null;
  if (!cfs.some((c) => c.amount > 0) || !cfs.some((c) => c.amount < 0)) return null;
  const t0 = cfs[0].date;
  const years = cfs.map((c) => diffDays(t0, c.date) / 365);
  if (years[years.length - 1] <= 0) return null;
  const npv = (r: number) => cfs.reduce((s, c, i) => s + c.amount / Math.pow(1 + r, years[i]), 0);
  // bisseção robusta em [-0.9999, 100]
  let lo = -0.9999, hi = 100;
  let fLo = npv(lo), fHi = npv(hi);
  if (fLo * fHi > 0) return null;
  for (let i = 0; i < 300; i++) {
    const mid = (lo + hi) / 2;
    const fMid = npv(mid);
    if (Math.abs(fMid) < 1e-7) return mid;
    if (fLo * fMid < 0) { hi = mid; fHi = fMid; } else { lo = mid; fLo = fMid; }
  }
  return (lo + hi) / 2;
}

/** Retornos mensais encadeados a partir da série cumulativa do TWR. */
export function monthlyReturns(series: { date: ISODate; cumulative: number }[]): { month: string; return: number }[] {
  if (series.length < 2) return [];
  const lastByMonth = new Map<string, number>();
  for (const p of series) lastByMonth.set(monthKey(p.date), p.cumulative);
  const months = [...lastByMonth.keys()].sort();
  const out: { month: string; return: number }[] = [];
  let prev = 0;
  const firstMonth = monthKey(series[0].date);
  for (const m of months) {
    const cur = lastByMonth.get(m)!;
    if (m === firstMonth && series.filter((p) => monthKey(p.date) === m).length < 2) { prev = cur; continue; }
    out.push({ month: m, return: (1 + cur) / (1 + prev) - 1 });
    prev = cur;
  }
  return out;
}

/** Variação acumulada de um índice diário em % a.d. (CDI/Selic) entre datas (início exclusivo). */
export function accumulateDailyRate(rates: { date: ISODate; value: number }[], from: ISODate, to: ISODate): number | null {
  const inRange = rates.filter((r) => r.date > from && r.date <= to);
  if (!inRange.length) return null;
  return inRange.reduce((acc, r) => acc * (1 + r.value / 100), 1) - 1;
}

/** Variação acumulada de um índice mensal em % (IPCA) para os meses do período. */
export function accumulateMonthly(rates: { date: ISODate; value: number }[], from: ISODate, to: ISODate): number | null {
  const fromM = monthKey(from), toM = monthKey(to);
  const inRange = rates.filter((r) => monthKey(r.date) > fromM && monthKey(r.date) <= toM);
  if (!inRange.length) return null;
  return inRange.reduce((acc, r) => acc * (1 + r.value / 100), 1) - 1;
}

/** Variação de preço (índice Ibovespa/IFIX) entre o fechamento mais próximo de cada data. */
export function priceReturn(prices: { date: ISODate; close: number }[], from: ISODate, to: ISODate): number | null {
  const sorted = [...prices].sort((a, b) => a.date.localeCompare(b.date));
  const start = [...sorted].reverse().find((p) => p.date <= from) ?? sorted.find((p) => p.date >= from);
  const end = [...sorted].reverse().find((p) => p.date <= to);
  if (!start || !end || start.date >= end.date || start.close <= 0) return null;
  return end.close / start.close - 1;
}

/** Separa crescimento patrimonial em aportes líquidos e resultado de mercado. */
export function decomposeGrowth(startValue: number, endValue: number, flows: Flow[], from: ISODate, to: ISODate) {
  const net = flows.filter((f) => f.date > from && f.date <= to).reduce((s, f) => s + f.amount, 0);
  return { change: endValue - startValue, netFlows: net, market: endValue - startValue - net };
}

export function annualize(totalReturn: number, days: number): number | null {
  if (days <= 0) return null;
  return Math.pow(1 + totalReturn, 365 / days) - 1;
}
