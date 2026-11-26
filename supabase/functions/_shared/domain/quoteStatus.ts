// Classificação honesta do estado de uma cotação (nunca apresentar atraso como tempo real).
import type { AssetKind, Quote } from './types.ts';
import { isBusinessDay, nowInSaoPaulo } from './dates.ts';

export type Freshness = 'live' | 'delayed' | 'closed' | 'stale' | 'unavailable' | 'error';

export interface QuoteHealth {
  freshness: Freshness;
  label: string;
  detail: string;
  usable: boolean; // há preço válido para avaliação (mesmo que desatualizado)
}

export function isB3Open(now: Date = new Date(), open = '10:00', close = '18:00'): boolean {
  const sp = nowInSaoPaulo(now);
  if (sp.weekday === 0 || sp.weekday === 6 || !isBusinessDay(sp.date)) return false;
  const minutes = sp.hour * 60 + sp.minute;
  const [oh, om] = open.split(':').map(Number);
  const [ch, cm] = close.split(':').map(Number);
  return minutes >= oh * 60 + om && minutes < ch * 60 + cm;
}

export function marketGroup(kind: AssetKind): 'b3' | 'crypto' | 'international' | 'treasury' | 'none' {
  if (kind === 'crypto') return 'crypto';
  if (kind === 'international') return 'international';
  if (kind === 'treasury') return 'treasury';
  if (kind === 'fixed_income' || kind === 'other') return 'none';
  return 'b3';
}

const STALE_MIN = { b3: 90, crypto: 30, international: 240, treasury: 6 * 24 * 60, none: Infinity } as const;

export function quoteHealth(q: Quote | null | undefined, kind: AssetKind, now: Date = new Date()): QuoteHealth {
  if (!q || q.price == null) {
    return {
      freshness: q?.status === 'error' ? 'error' : 'unavailable',
      label: 'Cotação indisponível',
      detail: q?.error ? `Última tentativa falhou: ${q.error}` : 'Ainda não há cotação para este ativo.',
      usable: false,
    };
  }
  const group = marketGroup(kind);
  const fetchedAgeMin = q.fetched_at ? (now.getTime() - new Date(q.fetched_at).getTime()) / 60000 : Infinity;
  const quoteAgeMin = q.quote_time ? (now.getTime() - new Date(q.quote_time).getTime()) / 60000 : Infinity;
  const failing = (q.consecutive_failures ?? 0) > 0 || q.status === 'error' || q.status === 'stale';

  if (group === 'treasury') {
    return {
      freshness: fetchedAgeMin > STALE_MIN.treasury ? 'stale' : 'closed',
      label: 'Preço de fechamento (Tesouro)',
      detail: 'Preço unitário divulgado pelo Tesouro Transparente para a data-base indicada (não é tempo real).',
      usable: true,
    };
  }
  if (failing && fetchedAgeMin > STALE_MIN[group]) {
    return {
      freshness: 'stale',
      label: 'Desatualizada',
      detail: 'A atualização falhou; exibindo a última cotação válida.',
      usable: true,
    };
  }
  if (group === 'b3') {
    const open = isB3Open(now);
    if (!open) return { freshness: 'closed', label: 'Mercado fechado', detail: 'Último preço do pregão.', usable: true };
    const delay = q.delay_minutes ?? 0;
    if (quoteAgeMin > Math.max(45, delay + 20) || fetchedAgeMin > STALE_MIN.b3) {
      return { freshness: 'stale', label: 'Desatualizada', detail: 'Sem atualização recente durante o pregão.', usable: true };
    }
    return {
      freshness: 'delayed',
      label: delay > 0 ? `Atrasada ~${delay} min` : 'Atrasada',
      detail: 'Cotação com atraso conforme o plano da fonte de dados (não é tempo real).',
      usable: true,
    };
  }
  if (group === 'crypto') {
    if (fetchedAgeMin > STALE_MIN.crypto) {
      return { freshness: 'stale', label: 'Desatualizada', detail: 'Sem atualização recente.', usable: true };
    }
    return { freshness: 'live', label: 'Atualizada', detail: 'Preço agregado de mercado (atualização periódica).', usable: true };
  }
  if (fetchedAgeMin > STALE_MIN.international) {
    return { freshness: 'stale', label: 'Desatualizada', detail: 'Sem atualização recente.', usable: true };
  }
  return { freshness: 'delayed', label: 'Atrasada', detail: 'Cotação internacional com atraso.', usable: true };
}
