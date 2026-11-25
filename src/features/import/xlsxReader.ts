// Leitor de XLSX (OOXML) para o navegador, com suporte aos "Tipos de Dados Vinculados" (Ações) do Excel.
// Bibliotecas comuns leem essas células como #VALUE!; aqui o ticker é recuperado de xl/richData.
import { unzipSync, strFromU8 } from 'fflate';
import { excelSerialToISO } from '@domain/dates.ts';

export interface LinkedEntity {
  ticker: string | null;
  name: string | null;
  price: number | null;
  lastTradeTime: string | null;   // ISO (data/hora informada pelo Excel)
  exchange: string | null;
  instrumentType: string | null;
  display: string | null;
}

export interface Cell {
  ref: string;
  row: number;
  col: number;
  type: 'n' | 's' | 'b' | 'e' | 'str' | 'inlineStr' | 'd';
  value: string | number | boolean | null;
  formula?: string;
  error?: string;               // ex.: '#VALUE!', '#N/A'
  linked?: LinkedEntity;
}

export interface TableDef { name: string; ref: string; headers: string[]; startRow: number; endRow: number; startCol: number; endCol: number }

export interface Sheet { name: string; cells: Map<string, Cell>; tables: TableDef[] }

export interface Workbook {
  sheets: Sheet[];
  modified: string | null;      // docProps/core.xml (dcterms:modified)
  hasExternalLinks: boolean;
}

const NS_MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';

function parseXml(text: string): Document {
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  const err = doc.getElementsByTagName('parsererror')[0];
  if (err) throw new Error('XML inválido no arquivo XLSX.');
  return doc;
}

function children(el: Element, local: string): Element[] {
  return Array.from(el.childNodes).filter((n): n is Element => n.nodeType === 1 && (n as Element).localName === local);
}

function all(doc: Document | Element, local: string): Element[] {
  return Array.from(doc.getElementsByTagNameNS('*', local));
}

export function colToNum(col: string): number {
  let n = 0;
  for (const ch of col) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n;
}

export function numToCol(n: number): string {
  let s = '';
  while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); }
  return s;
}

export function splitRef(ref: string): { col: number; row: number } {
  const m = /^([A-Z]+)(\d+)$/.exec(ref.replace(/\$/g, ''));
  if (!m) throw new Error(`Referência inválida: ${ref}`);
  return { col: colToNum(m[1]), row: Number(m[2]) };
}

function resolvePath(base: string, target: string): string {
  if (target.startsWith('/')) return target.slice(1);
  const parts = base.split('/').slice(0, -1);
  for (const seg of target.split('/')) {
    if (seg === '..') parts.pop(); else if (seg !== '.') parts.push(seg);
  }
  return parts.join('/');
}

function relsFor(files: Record<string, Uint8Array>, path: string): Map<string, string> {
  const dir = path.split('/').slice(0, -1).join('/');
  const file = path.split('/').pop();
  const relPath = `${dir}/_rels/${file}.rels`;
  const out = new Map<string, string>();
  if (!files[relPath]) return out;
  const doc = parseXml(strFromU8(files[relPath]));
  for (const r of all(doc, 'Relationship')) out.set(r.getAttribute('Id')!, resolvePath(path, r.getAttribute('Target')!));
  return out;
}

/** Monta o mapa vm (metadado de valor) -> entidade vinculada a partir de xl/metadata.xml e xl/richData. */
function linkedEntities(files: Record<string, Uint8Array>): Map<number, LinkedEntity> {
  const out = new Map<number, LinkedEntity>();
  const meta = files['xl/metadata.xml'];
  const rv = files['xl/richData/rdrichvalue.xml'];
  const rvs = files['xl/richData/rdrichvaluestructure.xml'];
  if (!meta || !rv || !rvs) return out;
  const structs = all(parseXml(strFromU8(rvs)), 's').map((s) => ({ type: s.getAttribute('t'), keys: children(s, 'k').map((k) => k.getAttribute('n') ?? '') }));
  const values = all(parseXml(strFromU8(rv)), 'rv').map((r) => {
    const st = structs[Number(r.getAttribute('s'))];
    const vals = children(r, 'v').map((v) => v.textContent ?? '');
    const obj: Record<string, string> = {};
    st?.keys.forEach((k, i) => { obj[k] = vals[i]; });
    return { type: st?.type ?? '', obj };
  });
  const metaDoc = parseXml(strFromU8(meta));
  const future = all(metaDoc, 'futureMetadata').flatMap((fm) => all(fm, 'bk').map((bk) => {
    const rvb = all(bk, 'rvb')[0];
    return rvb ? Number(rvb.getAttribute('i')) : null;
  }));
  const vmBlock = all(metaDoc, 'valueMetadata')[0];
  if (!vmBlock) return out;
  const resolve = (i: number, depth = 0): Record<string, string> | null => {
    const v = values[i];
    if (!v || depth > 5) return null;
    if (v.type === '_linkedentity' && v.obj['%cvi'] != null) return resolve(Number(v.obj['%cvi']), depth + 1);
    return v.obj;
  };
  children(vmBlock, 'bk').forEach((bk, idx) => {
    const rc = children(bk, 'rc')[0];
    if (!rc) return;
    const fi = future[Number(rc.getAttribute('v'))];
    if (fi == null) return;
    const o = resolve(fi);
    if (!o) return;
    const num = (k: string[]) => { for (const key of k) if (o[key] != null && o[key] !== '' && Number.isFinite(Number(o[key]))) return Number(o[key]); return null; };
    const str = (k: string[]) => { for (const key of k) if (o[key]) return o[key]; return null; };
    const serial = num(['Last trade time', 'Hora da última transação']);
    out.set(idx + 1, {
      ticker: str(['Ticker symbol', 'Símbolo do ticker']),
      name: str(['Name', 'Nome', 'Official name', 'Nome oficial']),
      price: num(['Price', 'Preço']),
      lastTradeTime: serial != null ? new Date(Math.round((serial - 25569) * 86400000)).toISOString() : null,
      exchange: str(['Exchange abbreviation', 'Abreviatura do câmbio', 'ExchangeID']),
      instrumentType: str(['Instrument type', 'Tipo de instrumento']),
      display: str(['_DisplayString']),
    });
  });
  return out;
}

export function readWorkbook(buffer: ArrayBuffer): Workbook {
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(new Uint8Array(buffer));
  } catch {
    throw new Error('Arquivo inválido: não é um XLSX (Excel 2007 ou posterior).');
  }
  if (!files['xl/workbook.xml']) throw new Error('Arquivo XLSX sem planilhas (xl/workbook.xml ausente).');
  const shared = files['xl/sharedStrings.xml']
    ? all(parseXml(strFromU8(files['xl/sharedStrings.xml'])), 'si').map((si) => all(si, 't').map((t) => t.textContent ?? '').join(''))
    : [];
  const linked = linkedEntities(files);
  const wbDoc = parseXml(strFromU8(files['xl/workbook.xml']));
  const wbRels = relsFor(files, 'xl/workbook.xml');
  const sheets: Sheet[] = [];
  for (const sh of all(wbDoc, 'sheet')) {
    const rid = sh.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id') ?? sh.getAttribute('r:id');
    const path = rid ? wbRels.get(rid) : undefined;
    if (!path || !files[path]) continue;
    const doc = parseXml(strFromU8(files[path]));
    const cells = new Map<string, Cell>();
    for (const c of all(doc, 'c')) {
      const ref = c.getAttribute('r');
      if (!ref) continue;
      const { col, row } = splitRef(ref);
      const t = (c.getAttribute('t') ?? 'n') as Cell['type'];
      const vEl = children(c, 'v')[0];
      const fEl = children(c, 'f')[0];
      const raw = vEl?.textContent ?? null;
      let value: Cell['value'] = null;
      let error: string | undefined;
      if (t === 's') value = raw != null ? shared[Number(raw)] ?? null : null;
      else if (t === 'inlineStr') value = all(c, 't').map((x) => x.textContent ?? '').join('');
      else if (t === 'b') value = raw === '1';
      else if (t === 'e') { error = raw ?? '#ERRO'; value = null; }
      else if (t === 'str') value = raw;
      else value = raw != null && raw !== '' ? Number(raw) : null;
      const vm = c.getAttribute('vm');
      const cell: Cell = { ref, row, col, type: t, value, formula: fEl?.textContent ?? undefined, error, linked: vm ? linked.get(Number(vm)) : undefined };
      if (value !== null || error || cell.formula || cell.linked) cells.set(ref, cell);
    }
    const tables: TableDef[] = [];
    const sheetRels = relsFor(files, path);
    for (const tp of all(doc, 'tablePart')) {
      const tr = tp.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id') ?? tp.getAttribute('r:id');
      const tpath = tr ? sheetRels.get(tr) : undefined;
      if (!tpath || !files[tpath]) continue;
      const tdoc = parseXml(strFromU8(files[tpath]));
      const tEl = tdoc.documentElement;
      const ref = tEl.getAttribute('ref') ?? '';
      const [a, b] = ref.split(':');
      const s = splitRef(a), e = splitRef(b ?? a);
      tables.push({
        name: tEl.getAttribute('displayName') ?? tEl.getAttribute('name') ?? '',
        ref, headers: all(tdoc, 'tableColumn').map((x) => (x.getAttribute('name') ?? '').trim()),
        startRow: s.row, endRow: e.row, startCol: s.col, endCol: e.col,
      });
    }
    sheets.push({ name: sh.getAttribute('name') ?? '', cells, tables });
  }
  let modified: string | null = null;
  if (files['docProps/core.xml']) {
    const core = parseXml(strFromU8(files['docProps/core.xml']));
    modified = all(core, 'modified')[0]?.textContent ?? null;
  }
  void NS_MAIN;
  return { sheets, modified, hasExternalLinks: Object.keys(files).some((f) => f.startsWith('xl/externalLinks/')) };
}

/** Linhas de uma tabela como objetos {cabeçalho: célula}. */
export function tableRows(sheet: Sheet, table: TableDef): { row: number; cells: Record<string, Cell | undefined> }[] {
  const out: { row: number; cells: Record<string, Cell | undefined> }[] = [];
  for (let r = table.startRow + 1; r <= table.endRow; r++) {
    const cells: Record<string, Cell | undefined> = {};
    table.headers.forEach((h, i) => { cells[h] = sheet.cells.get(`${numToCol(table.startCol + i)}${r}`); });
    out.push({ row: r, cells });
  }
  return out;
}

export function cellNumber(c: Cell | undefined): number | null {
  if (!c || c.error) return null;
  if (typeof c.value === 'number') return Number.isFinite(c.value) ? c.value : null;
  if (typeof c.value === 'string') {
    const s = c.value.trim();
    if (!s || s === '-') return null;
    const n = Number(s.replace(/\./g, '').replace(',', '.'));
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

export function cellText(c: Cell | undefined): string | null {
  if (!c) return null;
  if (c.linked?.ticker) return c.linked.ticker;
  if (c.error) return null;
  if (c.value == null) return null;
  return String(c.value).trim() || null;
}

export function cellDate(c: Cell | undefined): string | null {
  if (!c || c.error) return null;
  if (typeof c.value === 'number' && c.value > 20000 && c.value < 80000) return excelSerialToISO(c.value);
  if (typeof c.value === 'string') {
    const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(c.value.trim());
    if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
    if (/^\d{4}-\d{2}-\d{2}/.test(c.value)) return c.value.slice(0, 10);
  }
  return null;
}
