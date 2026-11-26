// Motor de posições em TypeScript — espelha public.recalculate_position (SQL).
// O banco é a fonte de verdade; este módulo serve para pré-visualizações,
// validação antes de enviar (ex.: impedir venda acima do disponível) e testes.
import type { PositionState, Transaction } from './types.ts';
import type { ISODate } from './dates.ts';

const EPS = 1e-9;
const NON_POSITION: Transaction['type'][] = ['deposit', 'withdrawal', 'dividend_withdrawal', 'transfer'];

function typeOrder(t: Transaction['type']): number {
  if (t === 'opening_balance') return 0;
  if (t === 'split' || t === 'reverse_split' || t === 'bonus') return 1;
  return 2;
}

export function sortTransactions<T extends Pick<Transaction, 'trade_date' | 'type' | 'created_at' | 'id'>>(txs: T[]): T[] {
  return [...txs].sort((a, b) =>
    a.trade_date < b.trade_date ? -1 : a.trade_date > b.trade_date ? 1
      : typeOrder(a.type) - typeOrder(b.type)
      || (a.created_at ?? '').localeCompare(b.created_at ?? '')
      || a.id.localeCompare(b.id));
}

export class PositionError extends Error {
  constructor(message: string, public readonly tx?: Transaction) {
    super(message);
    this.name = 'PositionError';
  }
}

/** Valor bruto/líquido normalizado, como o trigger tx_normalize faz no banco. */
export function normalizeAmounts(tx: Transaction): { gross: number | null; net: number | null } {
  let gross = tx.gross_amount;
  if (gross == null && tx.unit_price != null && tx.quantity != null) gross = tx.quantity * tx.unit_price;
  const fees = tx.fees ?? 0;
  const taxes = tx.taxes ?? 0;
  switch (tx.type) {
    case 'opening_balance':
      if (tx.cost_unknown) return { gross: null, net: null };
      return { gross, net: gross == null ? null : gross + fees + taxes };
    case 'buy':
    case 'bonus':
      return { gross: gross ?? 0, net: (gross ?? 0) + fees + taxes };
    case 'sell':
    case 'redemption':
    case 'deposit':
    case 'amortization':
      return { gross, net: gross == null ? null : gross - fees - taxes };
    case 'withdrawal':
    case 'dividend_withdrawal':
      return { gross, net: gross };
    default:
      return { gross: null, net: 0 };
  }
}

export function emptyPosition(assetId: string): PositionState {
  return {
    asset_id: assetId, quantity: 0, total_cost: 0, unknown_cost_quantity: 0, avg_price: null,
    realized_result: 0, realized_result_complete: true, first_trade_date: null, last_trade_date: null, tx_count: 0,
  };
}

/**
 * Calcula a posição de um ativo a partir das movimentações.
 * Lança PositionError se houver venda/resgate acima da quantidade disponível.
 */
export function computePosition(assetId: string, transactions: Transaction[], upTo?: ISODate): PositionState {
  const txs = sortTransactions(
    transactions.filter((t) => t.asset_id === assetId && !NON_POSITION.includes(t.type) && (!upTo || t.trade_date <= upTo)),
  );
  let qty = 0, cost = 0, unknown = 0, realized = 0, complete = true;
  let first: ISODate | null = null, last: ISODate | null = null;
  for (const t of txs) {
    first ??= t.trade_date;
    last = t.trade_date;
    const { net } = normalizeAmounts(t);
    const q = t.quantity ?? 0;
    switch (t.type) {
      case 'buy':
        qty += q; cost += net ?? 0; break;
      case 'opening_balance':
        qty += q;
        if (t.cost_unknown) unknown += q; else cost += net ?? 0;
        break;
      case 'bonus':
        qty += q; cost += net ?? 0; break;
      case 'split':
        qty *= t.factor ?? 1; unknown *= t.factor ?? 1; break;
      case 'reverse_split':
        qty /= t.factor ?? 1; unknown /= t.factor ?? 1; break;
      case 'amortization': {
        if (qty <= EPS) throw new PositionError(`Amortização sem posição aberta em ${t.trade_date}.`, t);
        const knownShare = (qty - unknown) / qty;
        cost = Math.max(cost - (net ?? 0) * knownShare, 0);
        if (unknown > EPS) complete = false;
        break;
      }
      case 'sell':
      case 'redemption': {
        if (q > qty + EPS) {
          throw new PositionError(
            `Quantidade (${q}) superior à disponível (${round12(qty)}) em ${t.trade_date}.`, t);
        }
        const frac = Math.min(q / qty, 1);
        const unknownOut = unknown * frac;
        const costOut = cost * frac;
        const knownShare = (q - unknownOut) / q;
        realized += (net ?? 0) * knownShare - costOut;
        if (unknownOut > EPS) complete = false;
        qty -= q; cost -= costOut; unknown -= unknownOut;
        if (qty <= EPS) { qty = 0; cost = 0; unknown = 0; }
        break;
      }
    }
  }
  const knownQty = qty - unknown;
  return {
    asset_id: assetId,
    quantity: round12(qty),
    total_cost: cost,
    unknown_cost_quantity: round12(unknown),
    avg_price: knownQty > EPS ? cost / knownQty : null,
    realized_result: realized,
    realized_result_complete: complete,
    first_trade_date: first,
    last_trade_date: last,
    tx_count: txs.length,
  };
}

export function computeAllPositions(transactions: Transaction[]): Map<string, PositionState> {
  const ids = new Set(transactions.map((t) => t.asset_id).filter((x): x is string => !!x));
  const out = new Map<string, PositionState>();
  for (const id of ids) out.set(id, computePosition(id, transactions));
  return out;
}

/** Quantidade detida ao final do dia informado (ex.: data-com). */
export function quantityAt(assetId: string, transactions: Transaction[], date: ISODate): number {
  try {
    return computePosition(assetId, transactions, date).quantity;
  } catch {
    return 0;
  }
}

/** Verifica se uma nova movimentação (ou edição) mantém a posição válida. */
export function validateWithTransaction(
  transactions: Transaction[], candidate: Transaction, replaceId?: string,
): { ok: true; position: PositionState } | { ok: false; error: string } {
  const list = transactions.filter((t) => t.id !== replaceId).concat(candidate);
  if (!candidate.asset_id) return { ok: true, position: emptyPosition('') };
  try {
    return { ok: true, position: computePosition(candidate.asset_id, list) };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}

function round12(v: number) {
  return Math.round(v * 1e12) / 1e12;
}
