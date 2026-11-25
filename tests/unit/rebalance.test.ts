import { describe, expect, it } from 'vitest';
import { suggestContributions, type RebalanceClass } from '@domain/rebalance.ts';
import { computeAllocation, validateTargets } from '@domain/allocation.ts';

// Carteira de referência = valores da planilha (aba Portfólio) e metas (abas Distribuição e Alocação)
function sheetClasses(): RebalanceClass[] {
  return [
    { id: 'acoes', name: 'Ações', target_pct: 35, current_value: 920.17, assets: [
      { asset_id: 'PETR4', ticker: 'PETR4', price: 41.95, current_value: 503.4, target_pct: 30, min_lot: 1, min_investment: 0 },
      { asset_id: 'VULC3', ticker: 'VULC3', price: 13.54, current_value: 135.4, target_pct: 15, min_lot: 1, min_investment: 0 },
      { asset_id: 'EMBJ3', ticker: 'EMBJ3', price: 96.67, current_value: 96.67, target_pct: 25, min_lot: 1, min_investment: 0 },
      { asset_id: 'BBAS3', ticker: 'BBAS3', price: 18.47, current_value: 184.7, target_pct: 30, min_lot: 1, min_investment: 0 },
    ] },
    { id: 'fii', name: 'FIIs e FIAGROs', target_pct: 40, current_value: 1108.64, assets: [
      { asset_id: 'KNCR11', ticker: 'KNCR11', price: 106.67, current_value: 426.68, target_pct: 35, min_lot: 1, min_investment: 0 },
      { asset_id: 'MXRF11', ticker: 'MXRF11', price: 9.25, current_value: 342.25, target_pct: 30, min_lot: 1, min_investment: 0 },
      { asset_id: 'SNAG11', ticker: 'SNAG11', price: 9.66, current_value: 144.9, target_pct: 15, min_lot: 1, min_investment: 0 },
      { asset_id: 'VGIA11', ticker: 'VGIA11', price: 8.47, current_value: 194.81, target_pct: 20, min_lot: 1, min_investment: 0 },
    ] },
    { id: 'cdi', name: 'CDI', target_pct: 10, current_value: 250, assets: [
      { asset_id: 'CDI', ticker: 'CDI', price: null, current_value: 250, target_pct: null, min_lot: 1, min_investment: 1, value_based: true },
    ] },
    { id: 'selic', name: 'Tesouro Selic', target_pct: 5, current_value: 180.43, assets: [] },
    { id: 'ipca', name: 'Tesouro IPCA+', target_pct: 5, current_value: 107, assets: [] },
    { id: 'crypto', name: 'Criptomoedas', target_pct: 5, current_value: 117.53, assets: [
      { asset_id: 'BTC', ticker: 'BTC', price: 343006, current_value: 0, target_pct: null, min_lot: 0.00000001, min_investment: 10 },
      { asset_id: 'ETH', ticker: 'ETH', price: 18100, current_value: 14.1, target_pct: null, min_lot: 0.00000001, min_investment: 10 },
    ] },
    { id: 'pre', name: 'Tesouro Prefixado', target_pct: 0, current_value: 0, assets: [] },
  ];
}
const total = 2683.77;

describe('rebalanceamento inteligente dos R$ 300', () => {
  const res = suggestContributions({ available: 300, total_current: total, classes: sheetClasses(), strategy: 'smart' });

  it('nunca ultrapassa o valor disponível', () => {
    expect(res.total_spent).toBeLessThanOrEqual(300);
    expect(res.leftover).toBeGreaterThanOrEqual(0);
    expect(Math.round((res.total_spent + res.leftover) * 100)).toBe(30000);
  });

  it('distribui proporcionalmente aos déficits e não aporta acima da meta', () => {
    const by = Object.fromEntries(res.classes.map((c) => [c.class_id, c]));
    // patrimônio projetado 2983,77 → ideal Ações 1044,32 (déficit 124,15) etc.
    expect(by.acoes.deficit).toBeCloseTo(124.15, 1);
    expect(by.fii.deficit).toBeCloseTo(84.87, 1);
    expect(by.selic.deficit).toBe(0);
    expect(by.selic.allocated).toBe(0);
    expect(by.pre.allocated).toBe(0);
    const deficitSum = res.classes.reduce((s, c) => s + c.deficit, 0);
    expect(by.acoes.allocated).toBeCloseTo((300 * by.acoes.deficit) / deficitSum, 1);
  });

  it('quantidades inteiras para ações/FIIs e frações para cripto', () => {
    for (const c of res.classes) for (const a of c.assets) {
      if (['PETR4', 'VULC3', 'EMBJ3', 'BBAS3', 'KNCR11', 'MXRF11', 'SNAG11', 'VGIA11'].includes(a.ticker)) {
        expect(Number.isInteger(a.quantity)).toBe(true);
      }
      if (a.amount > 0 && !a.value_based) expect(a.amount).toBeCloseTo(a.quantity * (a.price as number), 1);
    }
  });

  it('explica a lógica', () => {
    expect(res.explanation.join(' ')).toMatch(/Patrimônio projetado/);
  });
});

describe('casos-limite', () => {
  it('soma de déficits zero: mantém saldo disponível (sem autorização)', () => {
    const classes: RebalanceClass[] = [
      { id: 'x', name: 'X', target_pct: 50, current_value: 1000, assets: [] },
    ];
    const res = suggestContributions({ available: 100, total_current: 1000, classes, strategy: 'smart' });
    expect(res.total_spent).toBe(0);
    expect(res.leftover).toBe(100);
    expect(res.warnings.join(' ')).toMatch(/Nenhuma categoria/);
  });

  it('ativo bloqueado e sem cotação não recebem sugestão', () => {
    const classes: RebalanceClass[] = [{ id: 'a', name: 'A', target_pct: 100, current_value: 0, assets: [
      { asset_id: '1', ticker: 'AAA3', price: 10, current_value: 0, target_pct: 50, min_lot: 1, min_investment: 0, blocked: true },
      { asset_id: '2', ticker: 'BBB3', price: null, current_value: 0, target_pct: 25, min_lot: 1, min_investment: 0 },
      { asset_id: '3', ticker: 'CCC3', price: 7, current_value: 0, target_pct: 25, min_lot: 1, min_investment: 0 },
    ] }];
    const res = suggestContributions({ available: 100, total_current: 0, classes, strategy: 'smart' });
    const tickers = res.classes[0].assets.filter((a) => a.quantity > 0).map((a) => a.ticker);
    expect(tickers).toEqual(['CCC3']);
    expect(res.total_spent).toBeLessThanOrEqual(100);
  });

  it('taxas incluídas no orçamento', () => {
    const classes: RebalanceClass[] = [{ id: 'a', name: 'A', target_pct: 100, current_value: 0, assets: [
      { asset_id: '1', ticker: 'AAA3', price: 10, current_value: 0, target_pct: 100, min_lot: 1, min_investment: 0 },
    ] }];
    const res = suggestContributions({ available: 100, total_current: 0, classes, strategy: 'fixed', fee_per_order: 5 });
    const a = res.classes[0].assets[0];
    expect(a.quantity).toBe(9);
    expect(a.total_cost).toBe(95);
    expect(res.leftover).toBe(5);
  });

  it('propriedade: orçamento nunca excedido em 500 cenários aleatórios', () => {
    let seed = 42;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 500; i++) {
      const n = 1 + Math.floor(rnd() * 5);
      const weights = Array.from({ length: n }, () => rnd());
      const ws = weights.reduce((s, v) => s + v, 0);
      const classes: RebalanceClass[] = weights.map((w, k) => ({
        id: `c${k}`, name: `C${k}`, target_pct: (w / ws) * 100, current_value: rnd() * 5000,
        assets: Array.from({ length: Math.floor(rnd() * 4) }, (_, j) => ({
          asset_id: `a${k}${j}`, ticker: `T${k}${j}`, price: rnd() < 0.1 ? null : 0.5 + rnd() * 300,
          current_value: rnd() * 1000, target_pct: rnd() < 0.3 ? null : rnd() * 100,
          min_lot: rnd() < 0.2 ? 0.00000001 : 1, min_investment: rnd() < 0.2 ? 10 : 0, blocked: rnd() < 0.1,
          value_based: rnd() < 0.1,
        })),
      }));
      const current = classes.reduce((s, c) => s + c.current_value, 0);
      const available = Math.round(rnd() * 200000) / 100;
      for (const strategy of ['smart', 'fixed'] as const) {
        const res = suggestContributions({
          available, total_current: current, classes, strategy,
          fee_per_order: rnd() < 0.3 ? 1 : 0, fee_pct: rnd() < 0.3 ? 0.03 : 0, allow_over_target: rnd() < 0.2,
        });
        expect(res.total_spent).toBeLessThanOrEqual(available + 1e-9);
        expect(res.leftover).toBeGreaterThanOrEqual(-1e-9);
      }
    }
  });
});

describe('alocação atual', () => {
  it('status abaixo/equilibrado/acima com tolerância e soma de metas', () => {
    const targets = [
      { id: 't1', portfolio_id: 'p', name: 'Ações', target_pct: 35, tolerance_pct: 5, sort_order: 1, category_ids: ['c1'] },
      { id: 't2', portfolio_id: 'p', name: 'FIIs e FIAGROs', target_pct: 40, tolerance_pct: 5, sort_order: 2, category_ids: ['c2', 'c3'] },
      { id: 't3', portfolio_id: 'p', name: 'Tesouro Selic', target_pct: 25, tolerance_pct: 2, sort_order: 3, category_ids: ['c4'] },
    ];
    const res = computeAllocation([
      { asset_id: '1', ticker: 'PETR4', category_id: 'c1', value: 350 },
      { asset_id: '2', ticker: 'MXRF11', category_id: 'c2', value: 300 },
      { asset_id: '3', ticker: 'SNAG11', category_id: 'c3', value: 50 },
      { asset_id: '4', ticker: 'SELIC', category_id: 'c4', value: 300 },
      { asset_id: '5', ticker: 'XYZ', category_id: 'c9', value: null },
    ], targets, [{ asset_id: '2', target_pct: 60 }]);
    const by = Object.fromEntries(res.classes.map((c) => [c.name, c]));
    expect(by['Ações'].status).toBe('balanced');
    expect(by['FIIs e FIAGROs'].pct).toBeCloseTo(35, 6);
    expect(by['FIIs e FIAGROs'].status).toBe('balanced');
    expect(by['Tesouro Selic'].status).toBe('above');
    expect(res.unpriced).toHaveLength(1);
    expect(validateTargets(targets).ok).toBe(true);
    expect(validateTargets([{ target_pct: 50 }]).ok).toBe(false);
  });
});
