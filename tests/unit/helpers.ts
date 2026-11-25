import type { Transaction } from '@domain/types.ts';
let seq = 0;
export function tx(p: Partial<Transaction> & Pick<Transaction, 'type' | 'trade_date'>): Transaction {
  seq++;
  return {
    id: `t${String(seq).padStart(5, '0')}`,
    portfolio_id: 'p1',
    asset_id: 'a1',
    quantity: null,
    unit_price: null,
    gross_amount: null,
    fees: 0,
    taxes: 0,
    net_amount: null,
    funding_source: null,
    factor: null,
    cost_unknown: false,
    created_at: new Date(2026, 0, 1, 0, 0, seq).toISOString(),
    ...p,
  };
}
