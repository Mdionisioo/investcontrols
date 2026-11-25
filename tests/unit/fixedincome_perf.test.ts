import { describe, expect, it } from 'vitest';
import { incomeTaxRate, iofRate, valueFixedIncome, type Indicators } from '@domain/fixedIncome.ts';
import { businessDaysBetween, isBusinessDay, nationalHolidays, addDays } from '@domain/dates.ts';
import { accumulateDailyRate, timeWeightedReturn, xirr } from '@domain/performance.ts';
import { simulate } from '@domain/simulator.ts';
import { dividendYield12m, totalsSummary } from '@domain/dividends.ts';
import type { FixedIncomeContract } from '@domain/types.ts';

const base: FixedIncomeContract = {
  id: 'f', asset_id: 'x', product_type: 'cdb', indexer: 'cdi', indexer_pct: 100, fixed_rate: null,
  application_date: '2026-01-02', maturity_date: '2028-01-03', tax_regime: 'regressive', custody_fee_rate: 0,
  manual_value: null, manual_value_date: null,
};

function cdiSeries(from: string, to: string, rate: number) {
  const m = new Map<string, number>();
  for (let d = from; d < to; d = addDays(d, 1)) if (isBusinessDay(d)) m.set(d, rate);
  return m;
}

describe('calendário', () => {
  it('feriados nacionais 2026', () => {
    const h = nationalHolidays(2026);
    expect(h.has('2026-02-16')).toBe(true); // Carnaval
    expect(h.has('2026-04-03')).toBe(true); // Sexta-feira Santa
    expect(h.has('2026-06-04')).toBe(true); // Corpus Christi
    expect(h.has('2026-11-20')).toBe(true); // Consciência Negra
    expect(businessDaysBetween('2026-01-01', '2027-01-01')).toBe(249);
  });
});

describe('renda fixa', () => {
  it('tabelas de IR e IOF', () => {
    expect(incomeTaxRate(180)).toBe(0.225);
    expect(incomeTaxRate(181)).toBe(0.2);
    expect(incomeTaxRate(721)).toBe(0.15);
    expect(iofRate(1)).toBe(0.96);
    expect(iofRate(29)).toBe(0.03);
    expect(iofRate(30)).toBe(0);
  });

  it('CDB 110% do CDI com taxa diária constante', () => {
    const ind: Indicators = { cdi: cdiSeries('2026-01-02', '2026-07-01', 0.05), selic: new Map(), ipca: new Map() };
    const v = valueFixedIncome({ ...base, indexer_pct: 110 }, [{ date: '2026-01-02', kind: 'application', amount: 1000 }], ind, '2026-07-01');
    const du = businessDaysBetween('2026-01-02', '2026-07-01');
    expect(v.status).toBe('curve');
    expect(v.gross_value).toBeCloseTo(1000 * Math.pow(1 + 0.0005 * 1.1, du), 6);
    expect(v.income_tax).toBeCloseTo(((v.gross_value as number) - 1000) * 0.225, 6); // 180 dias corridos → 22,5%
  });

  it('contrato incompleto não inventa rendimento', () => {
    const v = valueFixedIncome({ ...base, indexer: null, application_date: null }, [], { cdi: new Map(), selic: new Map(), ipca: new Map() }, '2026-07-01');
    expect(v.status).toBe('incomplete');
    expect(v.gross_value).toBeNull();
    expect(v.missing).toContain('indexador');
  });

  it('valor manual quando só há valor informado', () => {
    const v = valueFixedIncome({ ...base, indexer: null, manual_value: 250, manual_value_date: '2026-08-24' }, [], { cdi: new Map(), selic: new Map(), ipca: new Map() }, '2026-11-25');
    expect(v.status).toBe('manual');
    expect(v.gross_value).toBe(250);
  });

  it('LCI isenta e prefixado', () => {
    const v = valueFixedIncome({ ...base, indexer: 'prefixado', fixed_rate: 12, tax_regime: 'exempt' },
      [{ date: '2026-01-02', kind: 'application', amount: 1000 }], { cdi: new Map(), selic: new Map(), ipca: new Map() }, '2027-01-04');
    const du = businessDaysBetween('2026-01-02', '2027-01-04');
    expect(v.gross_value).toBeCloseTo(1000 * Math.pow(1.12, du / 252), 6);
    expect(v.income_tax).toBe(0);
  });

  it('resgate parcial reduz o principal proporcionalmente', () => {
    const ind: Indicators = { cdi: cdiSeries('2026-01-02', '2026-12-31', 0.05), selic: new Map(), ipca: new Map() };
    const v = valueFixedIncome(base, [
      { date: '2026-01-02', kind: 'application', amount: 1000 },
      { date: '2026-03-02', kind: 'redemption', amount: 500 },
    ], ind, '2026-06-01');
    expect(v.invested).toBeLessThan(1000);
    expect(v.invested).toBeGreaterThan(450);
  });

  it('indicadores incompletos são sinalizados', () => {
    const ind: Indicators = { cdi: cdiSeries('2026-01-02', '2026-03-01', 0.05), selic: new Map(), ipca: new Map() };
    const v = valueFixedIncome(base, [{ date: '2026-01-02', kind: 'application', amount: 1000 }], ind, '2026-06-01');
    expect(v.notes.join(' ')).toMatch(/Indicadores disponíveis até/);
  });
});

describe('rentabilidade', () => {
  it('TWR neutraliza aportes', () => {
    const r = timeWeightedReturn(
      [{ date: '2026-01-01', value: 1000 }, { date: '2026-01-02', value: 1100 }, { date: '2026-01-03', value: 2200 }],
      [{ date: '2026-01-03', amount: 1000 }],
    );
    // dia 2: +10%; dia 3: 2200/(1100+1000) = +4,76%
    expect(r.twr).toBeCloseTo(1.1 * (2200 / 2100) - 1, 10);
  });

  it('XIRR de 10% a.a.', () => {
    const v = xirr([{ date: '2025-01-01', amount: -1000 }, { date: '2026-01-01', amount: 1100 }]);
    expect(v).toBeCloseTo(0.1, 4);
  });

  it('XIRR indefinido sem fluxos de sinais opostos', () => {
    expect(xirr([{ date: '2025-01-01', amount: -1000 }])).toBeNull();
  });

  it('CDI acumulado', () => {
    const r = accumulateDailyRate([{ date: '2026-01-02', value: 0.05 }, { date: '2026-01-05', value: 0.05 }], '2026-01-01', '2026-01-31');
    expect(r).toBeCloseTo(1.0005 ** 2 - 1, 12);
  });
});

describe('simulador', () => {
  it('capitalização mensal com aportes', () => {
    const pts = simulate({ initial: 0, monthly: 100, annualRatePct: 0, years: 1, inflationPct: 0, contributionGrowthPct: 0, reinvest: true });
    expect(pts.at(-1)!.total).toBeCloseTo(1200, 8);
    const pts2 = simulate({ initial: 1000, monthly: 0, annualRatePct: 12, years: 1, inflationPct: 12, contributionGrowthPct: 0, reinvest: true });
    expect(pts2.at(-1)!.total).toBeCloseTo(1120, 6);
    expect(pts2.at(-1)!.real).toBeCloseTo(1000, 6);
  });
});

describe('dividendos', () => {
  it('resumo e DY 12m', () => {
    const rs = [
      { id: '1', portfolio_id: 'p', asset_id: 'M', type: 'fii_income', status: 'received', received_date: '2026-10-15', payment_date: null, record_date: null, ex_date: null, announcement_date: null, eligible_quantity: 37, amount_per_share: 0.1, gross_amount: 3.7, withheld_tax: 0, net_amount: 3.7, source: 'import' },
      { id: '2', portfolio_id: 'p', asset_id: 'M', type: 'fii_income', status: 'received', received_date: '2026-11-14', payment_date: null, record_date: null, ex_date: null, announcement_date: null, eligible_quantity: 37, amount_per_share: 0.1, gross_amount: 3.7, withheld_tax: 0, net_amount: 3.7, source: 'import' },
      { id: '3', portfolio_id: 'p', asset_id: 'M', type: 'fii_income', status: 'announced', received_date: null, payment_date: '2026-12-14', record_date: '2026-11-30', ex_date: null, announcement_date: null, eligible_quantity: 37, amount_per_share: 0.1, gross_amount: 3.7, withheld_tax: 0, net_amount: 3.7, source: 'auto' },
    ] as never[];
    const s = totalsSummary(rs, '2026-11-25');
    expect(s.month).toBeCloseTo(3.7, 8);
    expect(s.total).toBeCloseTo(7.4, 8);
    expect(s.upcoming).toHaveLength(1);
    expect(dividendYield12m(rs, 'M', 10, '2026-11-25')).toBeCloseTo(2, 8);
  });
});
