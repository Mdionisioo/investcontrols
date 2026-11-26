// Banco Central do Brasil — SGS (Sistema Gerenciador de Séries Temporais).
// Séries diárias aceitam no máximo 10 anos por consulta (dataInicial/dataFinal obrigatórias).
import { fetchWithRetry } from '../http.ts';

export const SGS_SERIES = {
  CDI: 12,          // CDI diário (% a.d.)
  SELIC: 11,        // Selic diária (% a.d.)
  SELIC_META: 432,  // Meta Selic (% a.a.)
  CDI_ANUAL: 4389,  // CDI anualizado base 252 (% a.a.)
  IPCA: 433,        // IPCA mensal (%)
  USD_BRL: 1,       // Dólar comercial venda — PTAX (R$/US$)
  EUR_BRL: 21619,   // Euro venda — PTAX (R$/€)
} as const;
export type SgsKey = keyof typeof SGS_SERIES;
export const DAILY_SERIES: SgsKey[] = ['CDI', 'SELIC', 'SELIC_META', 'CDI_ANUAL', 'USD_BRL', 'EUR_BRL'];

const br = (iso: string) => iso.split('-').reverse().join('/');
const iso = (brDate: string) => brDate.split('/').reverse().join('-');

export async function fetchSgs(key: SgsKey, fromISO: string, toISO: string): Promise<{
  ok: boolean; points: { date: string; value: number }[]; error?: string; requests: number;
}> {
  const code = SGS_SERIES[key];
  const url = `https://api.bcb.gov.br/dados/serie/bcdata.sgs.${code}/dados?formato=json&dataInicial=${br(fromISO)}&dataFinal=${br(toISO)}`;
  const res = await fetchWithRetry<{ data: string; valor: string }[] | { error?: string; message?: string }>(url, {
    retries: 3, timeoutMs: 30000, baseDelayMs: 2000, headers: { Accept: 'application/json' },
  });
  if (res.status === 404) return { ok: true, points: [], requests: res.attempts }; // sem dados no intervalo
  if (!res.ok || !Array.isArray(res.data)) {
    const msg = !Array.isArray(res.data) && res.data ? (res.data.error ?? res.data.message) : undefined;
    return { ok: false, points: [], error: msg ?? res.error ?? `HTTP ${res.status}`, requests: res.attempts };
  }
  const points = res.data
    .map((p) => ({ date: iso(p.data), value: Number(String(p.valor).replace(',', '.')) }))
    .filter((p) => Number.isFinite(p.value));
  return { ok: true, points, requests: res.attempts };
}

/** Divide um intervalo longo em janelas de até 10 anos (limite do SGS para séries diárias). */
export function windows(fromISO: string, toISO: string, years = 9): [string, string][] {
  const out: [string, string][] = [];
  let start = fromISO;
  while (start <= toISO) {
    const y = Number(start.slice(0, 4)) + years;
    const endCandidate = `${y}${start.slice(4)}`;
    const end = endCandidate < toISO ? endCandidate : toISO;
    out.push([start, end]);
    if (end >= toISO) break;
    const d = new Date(end + 'T00:00:00Z');
    d.setUTCDate(d.getUTCDate() + 1);
    start = d.toISOString().slice(0, 10);
  }
  return out;
}
