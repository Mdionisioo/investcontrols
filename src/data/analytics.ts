// Séries derivadas para gráficos e indicadores (sem inventar histórico).
import type { SnapshotRow, Transaction } from './types';
import { externalFlows } from '@domain/cashflows.ts';
import { monthlyReturns, timeWeightedReturn } from '@domain/performance.ts';
import { addDays, addMonths, monthKey, todayISO } from '@domain/dates.ts';
import { normalizeAmounts } from '@domain/positions.ts';

export type Period = '7d' | '30d' | '3m' | '6m' | '1y' | 'all' | 'custom';
export const PERIOD_OPTIONS: { value: Period; label: string }[] = [
  { value: '7d', label: '7D' }, { value: '30d', label: '30D' }, { value: '3m', label: '3M' }, { value: '6m', label: '6M' },
  { value: '1y', label: '1A' }, { value: 'all', label: 'Início' }, { value: 'custom', label: 'Período' },
];

export function periodStart(p: Period, custom?: { from: string; to: string }): string | null {
  const t = todayISO();
  switch (p) {
    case '7d': return addDays(t, -7);
    case '30d': return addDays(t, -30);
    case '3m': return addMonths(t, -3);
    case '6m': return addMonths(t, -6);
    case '1y': return addMonths(t, -12);
    case 'custom': return custom?.from ?? null;
    default: return null;
  }
}

export function inPeriod<T extends { date: string }>(rows: T[], p: Period, custom?: { from: string; to: string }): T[] {
  const start = periodStart(p, custom);
  const end = p === 'custom' ? custom?.to ?? '9999-12-31' : '9999-12-31';
  return rows.filter((r) => (!start || r.date >= start) && r.date <= end);
}

export function monthlyContributions(txs: Transaction[]) {
  const map = new Map<string, { contributions: number; withdrawals: number; reinvested: number }>();
  for (const t of txs) {
    const k = monthKey(t.trade_date);
    const cur = map.get(k) ?? { contributions: 0, withdrawals: 0, reinvested: 0 };
    const net = Number(t.net_amount ?? normalizeAmounts(t).net ?? 0);
    if (t.type === 'deposit' || (t.type === 'buy' && (t.funding_source ?? 'new_money') === 'new_money')) cur.contributions += net;
    else if (t.type === 'withdrawal') cur.withdrawals += net;
    else if (t.type === 'buy' && t.funding_source === 'dividends') cur.reinvested += net;
    else continue;
    map.set(k, cur);
  }
  return [...map.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([month, v]) => ({ month, ...v, net: v.contributions - v.withdrawals }));
}

export function performanceFromSnapshots(snapshots: SnapshotRow[], txs: Transaction[]) {
  const points = snapshots.map((s) => ({ date: s.date, value: Number(s.total_value) }));
  const flows = externalFlows(txs);
  const { twr, series } = timeWeightedReturn(points, flows);
  const months = monthlyReturns(series);
  const today = todayISO();
  const thisMonth = months.find((m) => m.month === monthKey(today))?.return ?? null;
  const yearMonths = months.filter((m) => m.month.startsWith(today.slice(0, 4)));
  const ytd = yearMonths.length ? yearMonths.reduce((acc, m) => acc * (1 + m.return), 1) - 1 : null;
  return { twr, series, months, thisMonth, ytd, start: points[0]?.date ?? null, enough: points.length >= 2 };
}
