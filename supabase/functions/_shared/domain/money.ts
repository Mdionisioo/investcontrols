// Utilitários numéricos para valores financeiros.
// Cálculos internos em double; valores monetários são arredondados em centavos
// somente na apresentação ou quando a regra de negócio exige (ex.: orçamento de aportes,
// que usa centavos inteiros para garantir que o total nunca ultrapasse o disponível).

export const EPS = 1e-9;

export function round(value: number, decimals = 2): number {
  if (!Number.isFinite(value)) return value;
  const f = 10 ** decimals;
  return Math.round((value + Math.sign(value) * Number.EPSILON) * f) / f;
}

export const round2 = (v: number) => round(v, 2);

export function toCents(value: number): number {
  return Math.round(round(value, 6) * 100);
}

export function fromCents(cents: number): number {
  return cents / 100;
}

/** Arredonda para baixo em centavos (nunca excede o valor original). */
export function floorCents(value: number): number {
  return Math.floor(round(value, 6) * 100 + EPS) / 100;
}

export function sum(values: Iterable<number | null | undefined>): number {
  let s = 0;
  for (const v of values) if (v != null && Number.isFinite(v)) s += v;
  return s;
}

export function safeDiv(a: number, b: number): number | null {
  if (!Number.isFinite(a) || !Number.isFinite(b) || Math.abs(b) < EPS) return null;
  return a / b;
}

export function num(value: unknown): number | null {
  if (value == null || value === '') return null;
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? n : null;
}

export function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}
