// Renda fixa: atualização pela curva contratada (CDI, Selic, IPCA+, prefixado),
// imposto de renda regressivo, IOF e estimativa no vencimento.
// Não inventa rendimentos: se faltarem dados contratuais ou indicadores, informa o que falta.
import type { FixedIncomeContract } from './types.ts';
import { addDays, businessDaysBetween, diffDays, monthKey, parseISO, type ISODate } from './dates.ts';

/** IR regressivo (Lei 11.033/2004) — vigente em 2026 para CDB, Tesouro, debêntures comuns etc. */
export function incomeTaxRate(daysHeld: number): number {
  if (daysHeld <= 180) return 0.225;
  if (daysHeld <= 360) return 0.20;
  if (daysHeld <= 720) return 0.175;
  return 0.15;
}

/** IOF regressivo sobre o rendimento para resgates em menos de 30 dias (Decreto 6.306/2007). */
const IOF_TABLE = [96, 93, 90, 86, 83, 80, 76, 73, 70, 66, 63, 60, 56, 53, 50, 46, 43, 40, 36, 33, 30, 26, 23, 20, 16, 13, 10, 6, 3];
export function iofRate(daysHeld: number): number {
  if (daysHeld <= 0) return 1;
  if (daysHeld >= 30) return 0;
  return IOF_TABLE[daysHeld - 1] / 100;
}

export interface Indicators {
  cdi: Map<ISODate, number>;    // % a.d. (SGS 12)
  selic: Map<ISODate, number>;  // % a.d. (SGS 11)
  ipca: Map<string, number>;    // % no mês, chave 'YYYY-MM' (SGS 433)
}

export interface FlowLot {
  date: ISODate;
  principal: number;       // valor aplicado (R$)
}

export interface FixedIncomeFlow {
  date: ISODate;
  kind: 'application' | 'redemption';
  amount: number;          // aplicação: valor aplicado; resgate: valor BRUTO resgatado
}

export type ValuationStatus = 'curve' | 'manual' | 'incomplete';

export interface FixedIncomeValuation {
  status: ValuationStatus;
  missing: string[];
  as_of: ISODate | null;               // data até a qual há indicadores
  invested: number;                    // principal remanescente
  gross_value: number | null;
  income: number | null;
  income_tax: number | null;
  iof: number | null;
  net_value: number | null;
  return_pct: number | null;           // rentabilidade bruta acumulada (sobre o principal)
  maturity_estimate: number | null;    // valor bruto estimado no vencimento
  maturity_assumption: string | null;
  notes: string[];
}

export function missingContractFields(c: FixedIncomeContract): string[] {
  const m: string[] = [];
  if (!c.indexer || c.indexer === 'none') m.push('indexador');
  if (!c.application_date) m.push('data de aplicação');
  if ((c.indexer === 'cdi' || c.indexer === 'selic') && !c.indexer_pct) m.push('percentual do indexador');
  if ((c.indexer === 'prefixado' || c.indexer === 'ipca') && c.fixed_rate == null) m.push('taxa contratada');
  return m;
}

const sortedCache = new WeakMap<Map<ISODate, number>, [ISODate, number][]>();
function sortedEntries(m: Map<ISODate, number>): [ISODate, number][] {
  let arr = sortedCache.get(m);
  if (!arr) {
    arr = [...m.entries()].sort((a, b) => a[0].localeCompare(b[0]));
    sortedCache.set(m, arr);
  }
  return arr;
}

/**
 * Fator acumulado de `start` (inclusive) até `end` (exclusive) e a última data coberta.
 * CDI/Selic: produto das taxas diárias publicadas (a própria série define os dias úteis).
 * Prefixado: (1 + taxa)^(DU/252) com calendário de feriados nacionais.
 */
export function accrualFactor(
  c: FixedIncomeContract, start: ISODate, end: ISODate, ind: Indicators,
): { factor: number; coveredUntil: ISODate; gaps: number } {
  if (c.indexer === 'ipca') return ipcaFactor(c, start, end, ind);
  if (c.indexer === 'prefixado') {
    const du = businessDaysBetween(start, end);
    return { factor: Math.pow(1 + (c.fixed_rate ?? 0) / 100, du / 252), coveredUntil: end, gaps: 0 };
  }
  if (c.indexer !== 'cdi' && c.indexer !== 'selic') return { factor: 1, coveredUntil: start, gaps: 1 };
  const series = sortedEntries(c.indexer === 'cdi' ? ind.cdi : ind.selic);
  const pct = (c.indexer_pct ?? 100) / 100;
  const spread = c.fixed_rate != null ? Math.pow(1 + c.fixed_rate / 100, 1 / 252) : 1;
  let factor = 1;
  let last: ISODate | null = null;
  // busca binária do primeiro índice >= start
  let lo = 0, hi = series.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (series[mid][0] < start) lo = mid + 1; else hi = mid; }
  for (let i = lo; i < series.length && series[i][0] < end; i++) {
    factor *= (1 + (series[i][1] / 100) * pct) * spread;
    last = series[i][0];
  }
  const coveredUntil = last ? addDays(last, 1) : start;
  // dias úteis sem taxa publicada entre a última taxa e o fim
  const gaps = businessDaysBetween(coveredUntil, end);
  return { factor, coveredUntil: gaps > 0 ? coveredUntil : end, gaps };
}

function ipcaFactor(c: FixedIncomeContract, start: ISODate, end: ISODate, ind: Indicators) {
  // Inflação: meses com IPCA divulgado, pró-rata por dias úteis no 1º e último mês
  let factor = 1;
  let coveredUntil = start;
  let cursor = start;
  let gaps = 0;
  while (cursor < end) {
    const { y, m } = parseISO(cursor);
    const monthStart = `${y}-${String(m).padStart(2, '0')}-01`;
    const nextMonth = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01`;
    const segEnd = end < nextMonth ? end : nextMonth;
    const ipca = ind.ipca.get(monthKey(cursor));
    if (ipca == null) { gaps++; break; }
    const du = businessDaysBetween(monthStart, nextMonth);
    const held = businessDaysBetween(cursor, segEnd);
    factor *= Math.pow(1 + ipca / 100, du > 0 ? held / du : 0);
    coveredUntil = segEnd;
    cursor = nextMonth;
  }
  // juro real sobre o período coberto pela inflação
  const duReal = businessDaysBetween(start, coveredUntil);
  factor *= Math.pow(1 + (c.fixed_rate ?? 0) / 100, duReal / 252);
  return { factor, coveredUntil, gaps };
}

export function valueFixedIncome(
  c: FixedIncomeContract,
  flows: FixedIncomeFlow[],
  ind: Indicators,
  asOf: ISODate,
  opts: { currentAnnualCdi?: number | null; ipca12m?: number | null } = {},
): FixedIncomeValuation {
  const base: FixedIncomeValuation = {
    status: 'incomplete', missing: [], as_of: null, invested: 0, gross_value: null, income: null,
    income_tax: null, iof: null, net_value: null, return_pct: null, maturity_estimate: null,
    maturity_assumption: null, notes: [],
  };
  const missing = missingContractFields(c);
  const applications = flows.filter((f) => f.kind === 'application');
  if (applications.length === 0 && c.manual_value == null) missing.push('valor aplicado');

  if (missing.length > 0 || applications.length === 0) {
    if (c.manual_value != null) {
      return {
        ...base, status: 'manual', missing, as_of: c.manual_value_date, gross_value: c.manual_value,
        net_value: null,
        notes: ['Valor informado manualmente. Complete os dados do contrato para atualização automática pela curva.'],
      };
    }
    return { ...base, missing };
  }

  // Lotes por aplicação; resgates reduzem proporcionalmente todos os lotes
  const lots: (FlowLot & { factorStart: ISODate })[] = [];
  let coveredUntil = asOf;
  const sorted = [...flows].sort((a, b) => a.date.localeCompare(b.date));
  const lotValueAt = (lot: FlowLot, d: ISODate) => {
    const f = accrualFactor(c, lot.date, d, ind);
    if (f.coveredUntil < coveredUntil) coveredUntil = f.coveredUntil;
    return lot.principal * f.factor;
  };
  for (const f of sorted) {
    if (f.date > asOf) continue;
    if (f.kind === 'application') lots.push({ date: f.date, principal: f.amount, factorStart: f.date });
    else {
      const total = lots.reduce((s, l) => s + lotValueAt(l, f.date), 0);
      if (total <= 0) continue;
      const frac = Math.min(f.amount / total, 1);
      for (const l of lots) l.principal *= 1 - frac;
    }
  }
  const end = c.maturity_date && c.maturity_date < asOf ? c.maturity_date : asOf;
  let gross = 0, invested = 0, tax = 0, iof = 0;
  for (const l of lots) {
    const v = lotValueAt(l, end);
    const gain = Math.max(0, v - l.principal);
    const days = diffDays(l.date, end);
    const iofV = gain * iofRate(days);
    const irV = c.tax_regime === 'exempt' ? 0 : (gain - iofV) * incomeTaxRate(days);
    gross += v; invested += l.principal; tax += irV; iof += iofV;
  }
  const notes: string[] = [];
  if (coveredUntil < end) {
    notes.push(`Indicadores disponíveis até ${coveredUntil.split('-').reverse().join('/')}; dias posteriores ainda não foram incorporados.`);
  }
  if (c.indexer === 'ipca') notes.push('Atualização pelo IPCA divulgado (sem projeção de meses não divulgados).');
  if (c.custody_fee_rate > 0) {
    notes.push(`Taxa de custódia de ${c.custody_fee_rate.toLocaleString('pt-BR')}% a.a. cobrada à parte (≈ ${fmt(gross * c.custody_fee_rate / 100)} por ano).`);
  }

  // Estimativa no vencimento (hipótese explícita para pós-fixados)
  let maturity: number | null = null;
  let assumption: string | null = null;
  if (c.maturity_date && c.maturity_date > end) {
    const du = businessDaysBetween(end, c.maturity_date);
    if (c.indexer === 'prefixado') {
      maturity = gross * Math.pow(1 + (c.fixed_rate ?? 0) / 100, du / 252);
      assumption = 'Taxa prefixada contratada (valor bruto, antes do IR).';
    } else if ((c.indexer === 'cdi' || c.indexer === 'selic') && opts.currentAnnualCdi != null) {
      const annual = (opts.currentAnnualCdi / 100) * ((c.indexer_pct ?? 100) / 100);
      const spread = c.fixed_rate != null ? c.fixed_rate / 100 : 0;
      maturity = gross * Math.pow((1 + annual) * (1 + spread), du / 252);
      assumption = `Hipótese: ${c.indexer.toUpperCase()} constante em ${opts.currentAnnualCdi.toLocaleString('pt-BR')}% a.a. até o vencimento.`;
    } else if (c.indexer === 'ipca' && opts.ipca12m != null) {
      maturity = gross * Math.pow((1 + opts.ipca12m / 100) * (1 + (c.fixed_rate ?? 0) / 100), du / 252);
      assumption = `Hipótese: IPCA dos últimos 12 meses (${opts.ipca12m.toLocaleString('pt-BR')}%) mantido até o vencimento.`;
    }
  } else if (c.maturity_date && c.maturity_date <= asOf) {
    notes.push('Título vencido: registre o resgate para encerrar a posição.');
  }

  return {
    status: 'curve',
    missing: [],
    as_of: coveredUntil < end ? coveredUntil : end,
    invested,
    gross_value: gross,
    income: gross - invested,
    income_tax: tax,
    iof,
    net_value: gross - tax - iof,
    return_pct: invested > 0 ? ((gross - invested) / invested) * 100 : null,
    maturity_estimate: maturity,
    maturity_assumption: assumption,
    notes,
  };
}

export function indicatorsFromRows(rows: { series: string; date: ISODate; value: number }[]): Indicators {
  const ind: Indicators = { cdi: new Map(), selic: new Map(), ipca: new Map() };
  for (const r of rows) {
    if (r.series === 'CDI') ind.cdi.set(r.date, Number(r.value));
    else if (r.series === 'SELIC') ind.selic.set(r.date, Number(r.value));
    else if (r.series === 'IPCA') ind.ipca.set(monthKey(r.date), Number(r.value));
  }
  return ind;
}

function fmt(v: number) {
  return v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}
