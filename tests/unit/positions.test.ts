import { describe, expect, it } from 'vitest';
import { computePosition, quantityAt, validateWithTransaction } from '@domain/positions.ts';
import { computeBalances, externalFlows } from '@domain/cashflows.ts';
import { tx } from './helpers';

describe('preço médio e resultado realizado', () => {
  it('compras com taxas, venda parcial mantém PM e calcula resultado', () => {
    const txs = [
      tx({ type: 'buy', trade_date: '2026-01-10', quantity: 10, unit_price: 10, fees: 1 }),
      tx({ type: 'buy', trade_date: '2026-02-10', quantity: 10, unit_price: 12, fees: 1 }),
      tx({ type: 'sell', trade_date: '2026-03-10', quantity: 5, unit_price: 15, fees: 0.5 }),
    ];
    const p = computePosition('a1', txs);
    expect(p.quantity).toBe(15);
    expect(p.avg_price).toBeCloseTo(11.1, 10);
    expect(p.total_cost).toBeCloseTo(166.5, 8);
    expect(p.realized_result).toBeCloseTo(19, 8);
    expect(p.realized_result_complete).toBe(true);
  });

  it('impede venda acima da quantidade disponível', () => {
    const txs = [tx({ type: 'buy', trade_date: '2026-01-10', quantity: 10, unit_price: 10 })];
    const r = validateWithTransaction(txs, tx({ type: 'sell', trade_date: '2026-01-11', quantity: 11, unit_price: 10 }));
    expect(r.ok).toBe(false);
  });

  it('impede venda antes da compra (ordem cronológica)', () => {
    const txs = [tx({ type: 'buy', trade_date: '2026-02-10', quantity: 10, unit_price: 10 })];
    const r = validateWithTransaction(txs, tx({ type: 'sell', trade_date: '2026-01-11', quantity: 5, unit_price: 10 }));
    expect(r.ok).toBe(false);
  });

  it('saldo inicial com custo desconhecido, desdobramento e venda', () => {
    const txs = [
      tx({ asset_id: 'b', type: 'opening_balance', trade_date: '2025-12-31', quantity: 12, cost_unknown: true }),
      tx({ asset_id: 'b', type: 'buy', trade_date: '2026-01-05', quantity: 8, unit_price: 40 }),
      tx({ asset_id: 'b', type: 'split', trade_date: '2026-02-01', factor: 2 }),
    ];
    let p = computePosition('b', txs);
    expect(p.quantity).toBe(40);
    expect(p.unknown_cost_quantity).toBe(24);
    expect(p.avg_price).toBeCloseTo(20, 10);
    expect(quantityAt('b', txs, '2026-01-31')).toBe(20);
    p = computePosition('b', [...txs, tx({ asset_id: 'b', type: 'sell', trade_date: '2026-03-01', quantity: 10, unit_price: 25 })]);
    expect(p.quantity).toBe(30);
    expect(p.realized_result_complete).toBe(false);
    expect(p.avg_price).toBeCloseTo(20, 10);
  });

  it('grupamento, bonificação e amortização', () => {
    const txs = [
      tx({ type: 'buy', trade_date: '2026-01-01', quantity: 100, unit_price: 1 }),
      tx({ type: 'reverse_split', trade_date: '2026-02-01', factor: 10 }),
      tx({ type: 'bonus', trade_date: '2026-03-01', quantity: 1, unit_price: 5 }),
      tx({ type: 'amortization', trade_date: '2026-04-01', gross_amount: 11 }),
    ];
    const p = computePosition('a1', txs);
    expect(p.quantity).toBe(11);
    expect(p.total_cost).toBeCloseTo(94, 8); // 100 + 5 − 11
  });

  it('venda total zera custo e posição', () => {
    const txs = [
      tx({ type: 'buy', trade_date: '2026-01-01', quantity: 3, unit_price: 10 }),
      tx({ type: 'sell', trade_date: '2026-01-02', quantity: 3, unit_price: 9 }),
    ];
    const p = computePosition('a1', txs);
    expect(p.quantity).toBe(0);
    expect(p.total_cost).toBe(0);
    expect(p.realized_result).toBeCloseTo(-3, 8);
  });

  it('cripto com 8 casas decimais', () => {
    const txs = [
      tx({ type: 'buy', trade_date: '2026-01-01', quantity: 0.03614163, unit_price: 526.19 }),
      tx({ type: 'buy', trade_date: '2026-01-02', quantity: 0.00000001, unit_price: 600 }),
    ];
    expect(computePosition('a1', txs).quantity).toBeCloseTo(0.03614164, 12);
  });
});

describe('saldos: caixa, dividendos e capital próprio', () => {
  it('não conta reinvestimento como aporte e separa caixa', () => {
    const txs = [
      tx({ asset_id: null, type: 'deposit', trade_date: '2026-01-01', gross_amount: 1000, net_amount: 1000 }),
      tx({ type: 'buy', trade_date: '2026-01-02', quantity: 10, unit_price: 50, funding_source: 'cash', net_amount: 500 }),
      tx({ type: 'buy', trade_date: '2026-01-03', quantity: 1, unit_price: 100, funding_source: 'new_money', net_amount: 100 }),
      tx({ type: 'buy', trade_date: '2026-01-04', quantity: 1, unit_price: 10, funding_source: 'dividends', net_amount: 10 }),
      tx({ type: 'sell', trade_date: '2026-01-05', quantity: 2, unit_price: 60, net_amount: 120 }),
    ];
    const receipts = [{ id: 'r', portfolio_id: 'p1', asset_id: 'a1', type: 'dividend', status: 'received', received_date: '2026-01-03', net_amount: 15, gross_amount: 15 } as never];
    const reinv = [{ id: 'x', portfolio_id: 'p1', transaction_id: 't', dividend_receipt_id: null, amount: 10, reinvested_on: '2026-01-04' }];
    const b = computeBalances(txs, receipts, reinv);
    expect(b.cash).toBe(620);
    expect(b.contributions).toBe(1100);
    expect(b.dividendBalance).toBe(5);
    expect(b.netContributions).toBe(1100);
    const flows = externalFlows(txs);
    expect(flows.map((f) => f.amount)).toEqual([1000, 100]);
  });
});
