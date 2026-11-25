// Formatação pt-BR (moeda BRL, datas DD/MM/AAAA, fuso America/Sao_Paulo).
import { isoToBR } from '@domain/dates.ts';

const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const brlCompact = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', notation: 'compact', maximumFractionDigits: 1 });

export const MASK = '•••••';

export function formatBRL(v: number | null | undefined, opts: { hidden?: boolean; compact?: boolean; signed?: boolean } = {}): string {
  if (v == null || !Number.isFinite(v)) return '—';
  if (opts.hidden) return `R$ ${MASK}`;
  const s = opts.compact && Math.abs(v) >= 10000 ? brlCompact.format(v) : brl.format(v);
  return opts.signed && v > 0 ? `+${s}` : s;
}

/** Preço unitário com casas decimais adequadas (cripto pode ter muitas). */
export function formatPrice(v: number | null | undefined, currency = 'BRL', hidden = false): string {
  if (v == null || !Number.isFinite(v)) return '—';
  if (hidden) return MASK;
  const abs = Math.abs(v);
  const digits = abs >= 1 ? 2 : abs >= 0.01 ? 4 : abs >= 0.0001 ? 6 : 8;
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency, minimumFractionDigits: 2, maximumFractionDigits: digits }).format(v);
}

export function formatPct(v: number | null | undefined, opts: { signed?: boolean; digits?: number; hidden?: boolean } = {}): string {
  if (v == null || !Number.isFinite(v)) return '—';
  if (opts.hidden) return `${MASK}%`;
  const s = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: opts.digits ?? 2, maximumFractionDigits: opts.digits ?? 2 }).format(v);
  return `${opts.signed && v > 0 ? '+' : ''}${s}%`;
}

export function formatQty(v: number | null | undefined, maxDigits = 8, hidden = false): string {
  if (v == null || !Number.isFinite(v)) return '—';
  if (hidden) return MASK;
  return new Intl.NumberFormat('pt-BR', { maximumFractionDigits: maxDigits }).format(v);
}

export function formatNumber(v: number | null | undefined, digits = 2): string {
  if (v == null || !Number.isFinite(v)) return '—';
  return new Intl.NumberFormat('pt-BR', { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(v);
}

export const formatDate = (iso: string | null | undefined) => isoToBR(iso ?? null);

export function formatDateTime(ts: string | null | undefined): string {
  if (!ts) return '—';
  return new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit',
  }).format(new Date(ts));
}

export function formatRelative(ts: string | null | undefined): string {
  if (!ts) return 'nunca';
  const diff = (Date.now() - new Date(ts).getTime()) / 1000;
  if (diff < 60) return 'agora há pouco';
  if (diff < 3600) return `há ${Math.floor(diff / 60)} min`;
  if (diff < 86400) return `há ${Math.floor(diff / 3600)} h`;
  return `há ${Math.floor(diff / 86400)} d`;
}

export function monthLabel(key: string, short = true): string {
  const [y, m] = key.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1, 15));
  return new Intl.DateTimeFormat('pt-BR', { month: short ? 'short' : 'long', year: short ? '2-digit' : 'numeric', timeZone: 'UTC' }).format(d).replace('.', '');
}

/** Converte texto digitado em pt-BR ("1.234,56") para número. */
export function parseBRNumber(input: string): number | null {
  const s = input.trim().replace(/\s|R\$/g, '');
  if (!s) return null;
  const normalized = s.includes(',') ? s.replace(/\./g, '').replace(',', '.') : s;
  const n = Number(normalized);
  return Number.isFinite(n) ? n : null;
}

export function signClass(v: number | null | undefined): string {
  if (v == null || !Number.isFinite(v) || Math.abs(v) < 1e-9) return 'text-muted';
  return v > 0 ? 'text-gain' : 'text-loss';
}
