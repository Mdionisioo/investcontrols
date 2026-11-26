// Tesouro Direto — preços e taxas publicados no Tesouro Transparente (dados abertos).
// O CSV completo (~15 MB) é ordenado do mais recente para o mais antigo, então uma
// requisição parcial (HTTP Range) traz os dias mais recentes com baixo custo.
// Observação: a base é publicada com alguns dias de defasagem — a data-base é exibida no app.

export const TESOURO_CSV_URL =
  'https://www.tesourotransparente.gov.br/ckan/dataset/df56aa42-484a-4a59-8184-7676580c81e3/resource/796d2059-14e9-44e3-80c9-2d9e30b405c1/download/precotaxatesourodireto.csv';

export interface TreasuryRow {
  type: string;             // ex.: "Tesouro Selic", "Tesouro IPCA+"
  maturity: string;         // ISO
  base_date: string;        // ISO (data-base)
  buy_rate: number | null;  // taxa compra manhã (% a.a.)
  sell_rate: number | null; // taxa venda manhã (% a.a.)
  pu_buy: number | null;
  pu_sell: number | null;
  pu_base: number | null;
}

const toISO = (br: string) => br.split('/').reverse().join('-');
const toNum = (s: string) => {
  const n = Number(s.replace(/\./g, '').replace(',', '.'));
  return Number.isFinite(n) && s.trim() !== '' ? n : null;
};

export function treasuryProviderId(type: string, maturityISO: string) {
  return `${type}|${maturityISO}`;
}

export function treasuryProductType(type: string): string {
  const t = type.toLowerCase();
  if (t.includes('selic')) return 'treasury_selic';
  if (t.includes('ipca') && t.includes('juros')) return 'treasury_ipca_semiannual';
  if (t.includes('ipca')) return 'treasury_ipca';
  if (t.includes('prefixado') && t.includes('juros')) return 'treasury_prefixado_semiannual';
  if (t.includes('prefixado')) return 'treasury_prefixado';
  if (t.includes('renda')) return 'treasury_renda';
  if (t.includes('educa')) return 'treasury_educa';
  return 'other';
}

export function parseTreasuryCsv(text: string, dropLastPartialLine = true): TreasuryRow[] {
  const lines = text.split(/\r?\n/);
  if (dropLastPartialLine && !text.endsWith('\n')) lines.pop();
  const rows: TreasuryRow[] = [];
  for (const line of lines) {
    if (!line || line.startsWith('Tipo Titulo')) continue;
    const p = line.split(';');
    if (p.length < 8 || !/^\d{2}\/\d{2}\/\d{4}$/.test(p[1]) || !/^\d{2}\/\d{2}\/\d{4}$/.test(p[2])) continue;
    rows.push({
      type: p[0].trim(), maturity: toISO(p[1]), base_date: toISO(p[2]),
      buy_rate: toNum(p[3]), sell_rate: toNum(p[4]), pu_buy: toNum(p[5]), pu_sell: toNum(p[6]), pu_base: toNum(p[7]),
    });
  }
  return rows;
}

/**
 * Lê apenas os primeiros `bytes` do CSV (dias mais recentes). O servidor ignora o cabeçalho Range
 * (responde o arquivo inteiro), então o corpo é lido em fluxo e a conexão é encerrada ao atingir o limite.
 */
export async function fetchTreasuryRecent(bytes = 200_000): Promise<{ ok: boolean; rows: TreasuryRow[]; error?: string; lastModified?: string | null; requests: number }> {
  let lastError = '';
  for (let attempt = 1; attempt <= 3; attempt++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 60000);
    try {
      const res = await fetch(TESOURO_CSV_URL, { headers: { Range: `bytes=0-${bytes - 1}`, Accept: 'text/csv' }, signal: ctrl.signal });
      if (!(res.ok || res.status === 206) || !res.body) {
        lastError = `HTTP ${res.status}`;
        await res.body?.cancel();
      } else {
        const reader = res.body.getReader();
        const chunks: Uint8Array[] = [];
        let total = 0;
        while (total < bytes) {
          const { value, done } = await reader.read();
          if (done) break;
          chunks.push(value);
          total += value.byteLength;
        }
        await reader.cancel().catch(() => {});
        clearTimeout(timer);
        const buf = new Uint8Array(total);
        let off = 0;
        for (const c of chunks) { buf.set(c, off); off += c.byteLength; }
        // latin-1: nomes dos títulos não têm acentos; números usam vírgula decimal
        const text = new TextDecoder('latin1').decode(buf.subarray(0, Math.min(total, bytes)));
        return { ok: true, rows: parseTreasuryCsv(text), lastModified: res.headers.get('last-modified'), requests: attempt };
      }
    } catch (e) {
      lastError = (e as Error).name === 'AbortError' ? 'Tempo limite excedido' : String((e as Error).message ?? e);
    }
    clearTimeout(timer);
    await new Promise((r) => setTimeout(r, 2000 * attempt));
  }
  return { ok: false, rows: [], error: lastError, requests: 3 };
}

export function treasuryDisplayName(type: string, maturityISO: string) {
  return `${type} ${maturityISO.slice(0, 4)}`;
}
