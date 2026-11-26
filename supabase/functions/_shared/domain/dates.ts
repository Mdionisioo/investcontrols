// Datas de negócio em America/Sao_Paulo e calendário de dias úteis (feriados nacionais/ANBIMA).
// Datas "de negócio" são strings ISO 'YYYY-MM-DD' para evitar problemas de fuso.

export type ISODate = string;
export const TIMEZONE = 'America/Sao_Paulo';

const pad = (n: number) => String(n).padStart(2, '0');

export function isoFromParts(y: number, m: number, d: number): ISODate {
  return `${y}-${pad(m)}-${pad(d)}`;
}

/** Data corrente (ou do instante informado) no fuso de São Paulo. */
export function todayISO(now: Date = new Date()): ISODate {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: TIMEZONE, year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(now);
  const get = (t: string) => parts.find((p) => p.type === t)!.value;
  return `${get('year')}-${get('month')}-${get('day')}`;
}

/** Hora e minuto atuais em São Paulo. */
export function nowInSaoPaulo(now: Date = new Date()): { date: ISODate; hour: number; minute: number; weekday: number } {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: TIMEZONE, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23', weekday: 'short',
  }).formatToParts(now);
  const get = (t: string) => parts.find((p) => p.type === t)!.value;
  const wd = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(get('weekday'));
  return {
    date: `${get('year')}-${get('month')}-${get('day')}`,
    hour: Number(get('hour')),
    minute: Number(get('minute')),
    weekday: wd,
  };
}

export function parseISO(d: ISODate): { y: number; m: number; d: number } {
  const [y, m, dd] = d.slice(0, 10).split('-').map(Number);
  return { y, m, d: dd };
}

/** Converte 'DD/MM/AAAA' em ISO; retorna null se inválida. */
export function brToISO(s: string): ISODate | null {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s.trim());
  if (!m) return null;
  const iso = isoFromParts(Number(m[3]), Number(m[2]), Number(m[1]));
  return isValidISO(iso) ? iso : null;
}

export function isoToBR(d: ISODate | null | undefined): string {
  if (!d) return '—';
  const { y, m, d: dd } = parseISO(d);
  return `${pad(dd)}/${pad(m)}/${y}`;
}

export function isValidISO(d: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return false;
  const { y, m, d: dd } = parseISO(d);
  const dt = new Date(Date.UTC(y, m - 1, dd));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === dd;
}

const toUTC = (d: ISODate) => {
  const { y, m, d: dd } = parseISO(d);
  return Date.UTC(y, m - 1, dd);
};
const fromUTC = (ms: number): ISODate => {
  const dt = new Date(ms);
  return isoFromParts(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
};

export function addDays(d: ISODate, days: number): ISODate {
  return fromUTC(toUTC(d) + days * 86400000);
}

export function addMonths(d: ISODate, months: number): ISODate {
  const { y, m, d: dd } = parseISO(d);
  const total = y * 12 + (m - 1) + months;
  const ny = Math.floor(total / 12);
  const nm = (total % 12) + 1;
  const last = new Date(Date.UTC(ny, nm, 0)).getUTCDate();
  return isoFromParts(ny, nm, Math.min(dd, last));
}

export function diffDays(a: ISODate, b: ISODate): number {
  return Math.round((toUTC(b) - toUTC(a)) / 86400000);
}

export function weekday(d: ISODate): number {
  return new Date(toUTC(d)).getUTCDay();
}

export function monthStart(d: ISODate): ISODate {
  return d.slice(0, 8) + '01';
}

export function monthKey(d: ISODate): string {
  return d.slice(0, 7);
}

export function excelSerialToISO(serial: number): ISODate {
  // Excel (sistema 1900): serial 25569 = 1970-01-01
  return fromUTC(Math.round((serial - 25569) * 86400000));
}

export function excelSerialToDate(serial: number): Date {
  return new Date(Math.round((serial - 25569) * 86400000));
}

// ---------------------------------------------------------------------------
// Feriados nacionais (base do calendário ANBIMA/B3)
// ---------------------------------------------------------------------------
function easter(year: number): ISODate {
  // Algoritmo de Meeus/Jones/Butcher
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return isoFromParts(year, month, day);
}

const holidayCache = new Map<number, Set<ISODate>>();

export function nationalHolidays(year: number): Set<ISODate> {
  const cached = holidayCache.get(year);
  if (cached) return cached;
  const e = easter(year);
  const list = [
    isoFromParts(year, 1, 1),   // Confraternização Universal
    addDays(e, -48),            // Carnaval (segunda)
    addDays(e, -47),            // Carnaval (terça)
    addDays(e, -2),             // Sexta-feira Santa
    isoFromParts(year, 4, 21),  // Tiradentes
    isoFromParts(year, 5, 1),   // Dia do Trabalho
    addDays(e, 60),             // Corpus Christi
    isoFromParts(year, 9, 7),   // Independência
    isoFromParts(year, 10, 12), // N. Sra. Aparecida
    isoFromParts(year, 11, 2),  // Finados
    isoFromParts(year, 11, 15), // Proclamação da República
    isoFromParts(year, 12, 25), // Natal
  ];
  if (year >= 2024) list.push(isoFromParts(year, 11, 20)); // Consciência Negra (Lei 14.759/2023)
  const set = new Set(list);
  holidayCache.set(year, set);
  return set;
}

export function isBusinessDay(d: ISODate): boolean {
  const wd = weekday(d);
  if (wd === 0 || wd === 6) return false;
  return !nationalHolidays(parseISO(d).y).has(d);
}

/** Dias úteis no intervalo [start, end) — convenção de contagem de títulos (exclui o dia final). */
export function businessDaysBetween(start: ISODate, end: ISODate): number {
  if (end <= start) return 0;
  let count = 0;
  for (let d = start; d < end; d = addDays(d, 1)) if (isBusinessDay(d)) count++;
  return count;
}

export function previousBusinessDay(d: ISODate): ISODate {
  let x = addDays(d, -1);
  while (!isBusinessDay(x)) x = addDays(x, -1);
  return x;
}

export function compareISO(a: ISODate, b: ISODate): number {
  return a < b ? -1 : a > b ? 1 : 0;
}
