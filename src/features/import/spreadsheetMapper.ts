// Converte a planilha "Controlador de investimentos" em um plano de importação revisável.
// Não inventa preços médios, datas, quantidades ou transações: o que falta vira saldo inicial
// com custo desconhecido ou pendência para o usuário decidir.
import { cellDate, cellNumber, cellText, tableRows, type Cell, type Sheet, type TableDef, type Workbook } from './xlsxReader';
import { coingeckoIdFor } from '@domain/aliases.ts';
import { addDays, todayISO } from '@domain/dates.ts';
import type { AssetKind } from '@domain/types.ts';

export type Severity = 'error' | 'warning' | 'info';
export interface Issue { severity: Severity; code: string; sheet?: string; cell?: string; message: string }

export interface PlanAsset {
  key: string;
  ticker: string | null;
  name: string;
  sheetCategory: string;
  kind: AssetKind;
  provider: 'brapi' | 'coingecko' | 'manual';
  providerId: string | null;
  categoryName: string;
  inPortfolio: boolean;
  portfolioQty: number | null;
  sheetPrice: number | null;
  sheetValue: number | null;
  sheetPriceTime: string | null;
  linked: boolean;
  purchasedQty: number;
  openingQty: number;
  sourceCell?: string;
}

export interface PlanPurchase { idx: number; assetKey: string; date: string; quantity: number; price: number; total: number; sourceRow: number; isReinvestment: boolean; duplicateOf?: number }
export interface PlanReinvestment { idx: number; assetKey: string; date: string; quantity: number; price: number; total: number; sourceRow: number; matchedPurchase: number | null }
export interface PlanDividend {
  idx: number; assetKey: string; sheetType: string; type: 'dividend' | 'fii_income' | 'fiagro_income' | 'other';
  date: string; quantity: number; perShare: number; total: number; sourceRow: number;
  duplicateOf: number | null; possibleDuplicateOf: number | null;
}
export interface PlanEstimate { assetKey: string; perShare: number; frequency: 'monthly' | 'quarterly' | 'semiannual' | 'annual'; paymentDay: number | null; sourceRow: number }
export interface PlanTarget { sheetName: string; name: string; targetPct: number; tolerancePct: number; categories: string[]; sourceRow: number }
export interface PlanAssetTarget { assetKey: string; group: 'Ações' | 'FIIs e FIAGROs' | 'Criptomoedas'; pct: number | null; sourceCell: string }
export interface PlanWatch { key: string; ticker: string | null; name: string; kind: AssetKind; provider: 'brapi' | 'coingecko'; providerId: string | null; segment: string | null; extra: Record<string, string> }
export interface PlanFixedIncome { key: string; name: string; productType: string; indexer: 'cdi' | 'ipca' | 'selic' | 'prefixado' | null; categoryName: string; value: number; valueDate: string }

export interface ImportPlan {
  fileModified: string | null;
  referenceDate: string;            // data-base sugerida para os saldos iniciais
  earliestRecord: string | null;
  assets: PlanAsset[];
  purchases: PlanPurchase[];
  reinvestments: PlanReinvestment[];
  dividends: PlanDividend[];
  estimates: PlanEstimate[];
  targets: PlanTarget[];
  assetTargets: PlanAssetTarget[];
  watchlist: PlanWatch[];
  fixedIncome: PlanFixedIncome[];
  issues: Issue[];
  stats: { linkedCells: number; errorCells: number; sheets: string[] };
}

const CATEGORY_MAP: Record<string, { kind: AssetKind; category: string }> = {
  'AÇÕES': { kind: 'stock', category: 'Ações brasileiras' },
  "FII'S": { kind: 'fii', category: 'FIIs' },
  FII: { kind: 'fii', category: 'FIIs' },
  FIIS: { kind: 'fii', category: 'FIIs' },
  FIAGRO: { kind: 'fiagro', category: 'FIAGROs' },
  CRYPTOMOEDAS: { kind: 'crypto', category: 'Criptomoedas' },
  CRIPTOMOEDAS: { kind: 'crypto', category: 'Criptomoedas' },
  CRYPTO: { kind: 'crypto', category: 'Criptomoedas' },
  CDI: { kind: 'fixed_income', category: 'Investimentos atrelados ao CDI' },
  'TESOURO SELIC': { kind: 'fixed_income', category: 'Tesouro Selic' },
  'TESOURO IPCA+': { kind: 'fixed_income', category: 'Tesouro IPCA+' },
  'TESOURO PREFIXADO': { kind: 'fixed_income', category: 'Tesouro Prefixado' },
};

const TARGET_MAP: Record<string, { name: string; categories: string[] }> = {
  'AÇÕES': { name: 'Ações', categories: ['Ações brasileiras'] },
  "FII'S": { name: 'FIIs e FIAGROs', categories: ['FIIs', 'FIAGROs'] },
  FIIS: { name: 'FIIs e FIAGROs', categories: ['FIIs', 'FIAGROs'] },
  CDI: { name: 'CDI', categories: ['Investimentos atrelados ao CDI'] },
  'TESOURO SELIC': { name: 'Tesouro Selic', categories: ['Tesouro Selic'] },
  'TESOURO IPCA+': { name: 'Tesouro IPCA+', categories: ['Tesouro IPCA+'] },
  'TESOURO PREFIXADO': { name: 'Tesouro Prefixado', categories: ['Tesouro Prefixado'] },
  CRYPTOMOEDAS: { name: 'Criptomoedas', categories: ['Criptomoedas'] },
  CRIPTOMOEDAS: { name: 'Criptomoedas', categories: ['Criptomoedas'] },
};

const norm = (s: string) => s.normalize('NFC').trim().toUpperCase();
const findSheet = (wb: Workbook, ...names: string[]) => wb.sheets.find((s) => names.some((n) => norm(s.name) === norm(n)));
const findTable = (sheet: Sheet | undefined, ...required: string[]): TableDef[] =>
  sheet ? sheet.tables.filter((t) => required.every((h) => t.headers.some((x) => norm(x) === norm(h)))) : [];
const header = (t: TableDef, name: string) => t.headers.find((h) => norm(h) === norm(name)) ?? name;
const round = (v: number, d = 8) => Math.round(v * 10 ** d) / 10 ** d;

function looksAgro(name: string) {
  return /FIAGRO|AGRO|CRA\b/i.test(name);
}

export function buildImportPlan(wb: Workbook, today = todayISO()): ImportPlan {
  const issues: Issue[] = [];
  const assets = new Map<string, PlanAsset>();
  let linkedCells = 0, errorCells = 0;

  // ---- diagnóstico geral de células (erros e tipos vinculados) ---------------------------
  for (const s of wb.sheets) {
    for (const c of s.cells.values()) {
      if (c.linked) linkedCells++;
      else if (c.error) {
        errorCells++;
        issues.push({ severity: 'warning', code: 'formula_error', sheet: s.name, cell: c.ref, message: `Célula com erro de fórmula (${c.error}) sem dado recuperável.` });
      }
    }
  }
  if (linkedCells > 0) {
    issues.push({ severity: 'info', code: 'linked_types', message: `${linkedCells} células usam o tipo de dado "Ações" do Excel (aparecem como #VALUE! fora do Office 365). Os tickers foram recuperados dos metadados do arquivo.` });
  }
  if (wb.hasExternalLinks) issues.push({ severity: 'info', code: 'external_links', message: 'A planilha contém vínculos externos; eles são ignorados na importação.' });

  const fileModified = wb.modified ? wb.modified.slice(0, 10) : null;

  const resolveAsset = (c: Cell | undefined, sheetCategory: string, sheetName: string, fallbackName?: string | null): PlanAsset | null => {
    const cat = CATEGORY_MAP[norm(sheetCategory)] ?? null;
    const raw = c?.linked?.ticker ?? cellText(c) ?? fallbackName ?? null;
    if (!raw) {
      if (c?.error) issues.push({ severity: 'error', code: 'missing_ticker', sheet: sheetName, cell: c.ref, message: `Ticker ausente: a célula ${c.ref} contém ${c.error} sem tipo de dado vinculado.` });
      return null;
    }
    let kind: AssetKind = cat?.kind ?? 'other';
    let provider: PlanAsset['provider'] = 'manual';
    let providerId: string | null = null;
    let ticker: string | null = null;
    let name = c?.linked?.name ?? raw;
    let key: string;
    if (c?.linked?.ticker || /^[A-Z]{4}\d{1,2}[A-Z]?$/.test(raw.toUpperCase())) {
      ticker = raw.toUpperCase();
      provider = 'brapi'; providerId = ticker; key = `b3:${ticker}`;
      if (kind === 'fii' && looksAgro(name)) kind = 'fiagro';
      if (kind === 'other' || kind === 'fixed_income' || kind === 'crypto') kind = /11$/.test(ticker) ? 'fii' : 'stock';
    } else if (kind === 'crypto' || coingeckoIdFor(raw)) {
      kind = 'crypto';
      providerId = coingeckoIdFor(raw);
      provider = 'coingecko';
      ticker = raw.toUpperCase();
      key = `crypto:${providerId ?? norm(raw)}`;
      name = raw.trim();
      if (!providerId) issues.push({ severity: 'error', code: 'missing_ticker', sheet: sheetName, cell: c?.ref, message: `Criptomoeda "${raw}" sem identificador conhecido na CoinGecko — informe o ativo manualmente.` });
    } else if (kind === 'fixed_income') {
      key = `fi:${norm(raw)}`;
      name = raw.trim();
    } else {
      key = `other:${norm(raw)}`;
      issues.push({ severity: 'warning', code: 'unknown_asset', sheet: sheetName, cell: c?.ref, message: `Ativo "${raw}" sem ticker reconhecido.` });
    }
    const categoryName = kind === 'fiagro' ? 'FIAGROs' : kind === 'fii' ? 'FIIs' : cat?.category ?? 'Outros investimentos';
    const existing = assets.get(key);
    if (existing) return existing;
    const a: PlanAsset = {
      key, ticker, name, sheetCategory, kind, provider, providerId, categoryName, inPortfolio: false,
      portfolioQty: null, sheetPrice: null, sheetValue: null, sheetPriceTime: c?.linked?.lastTradeTime ?? null,
      linked: !!c?.linked, purchasedQty: 0, openingQty: 0, sourceCell: c ? `${sheetName}!${c.ref}` : undefined,
    };
    assets.set(key, a);
    return a;
  };

  // ---- Portfólio ------------------------------------------------------------------------
  const portfolioSheet = findSheet(wb, 'Portfólio', 'Portfolio');
  const fixedIncome: PlanFixedIncome[] = [];
  const pt = findTable(portfolioSheet, 'Empresa', 'Categoria', 'Qntd')[0];
  if (!portfolioSheet || !pt) issues.push({ severity: 'warning', code: 'missing_sheet', message: 'Aba "Portfólio" não encontrada — nenhuma posição atual será importada.' });
  else {
    for (const { row, cells } of tableRows(portfolioSheet, pt)) {
      const empresa = cells[header(pt, 'Empresa')];
      const categoria = cellText(cells[header(pt, 'Categoria')]) ?? '';
      if (norm(cellText(empresa) ?? '') === 'TOTAL' || (!empresa && !categoria)) continue;
      const qty = cellNumber(cells[header(pt, 'Qntd')]);
      const price = cellNumber(cells[header(pt, 'Preço')]);
      const value = cellNumber(cells[header(pt, 'Valor')]);
      const cat = CATEGORY_MAP[norm(categoria)];
      if (cat?.kind === 'fixed_income') {
        const name = cellText(empresa) ?? categoria;
        const v = value ?? price;
        if (v == null || v <= 0) {
          issues.push({ severity: 'info', code: 'zero_value', sheet: portfolioSheet.name, cell: `B${row}`, message: `${name}: valor zero na planilha — não será criada posição.` });
          continue;
        }
        const productType = norm(categoria) === 'CDI' ? 'cdi_account' : norm(categoria).includes('SELIC') ? 'treasury_selic' : norm(categoria).includes('IPCA') ? 'treasury_ipca' : 'treasury_prefixado';
        const indexer = productType === 'cdi_account' ? 'cdi' : productType === 'treasury_selic' ? 'selic' : productType === 'treasury_ipca' ? 'ipca' : 'prefixado';
        fixedIncome.push({ key: `fi:${norm(name)}`, name, productType, indexer, categoryName: cat.category, value: v, valueDate: fileModified ?? today });
        issues.push({ severity: 'warning', code: 'incomplete_contract', sheet: portfolioSheet.name, cell: `B${row}`, message: `${name}: a planilha informa apenas o valor (${v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}). Será importado como valor informado manualmente; complete os dados do contrato (taxa, data de aplicação, vencimento) para atualização automática.` });
        continue;
      }
      const a = resolveAsset(empresa, categoria, portfolioSheet.name);
      if (!a) continue;
      a.inPortfolio = true;
      a.portfolioQty = (a.portfolioQty ?? 0) + (qty ?? 0);
      a.sheetPrice = empresa?.linked?.price ?? price;
      a.sheetValue = value;
      if (qty == null || qty <= 0) issues.push({ severity: 'error', code: 'incomplete', sheet: portfolioSheet.name, cell: `D${row}`, message: `${a.ticker ?? a.name}: quantidade ausente.` });
    }
  }

  // ---- Controle de compra ---------------------------------------------------------------
  const purchases: PlanPurchase[] = [];
  const buySheet = findSheet(wb, 'Controle de compra');
  for (const t of findTable(buySheet, 'Empresa', 'Data da compra', 'Qntd de cotas')) {
    for (const { row, cells } of tableRows(buySheet!, t)) {
      const empresa = cells[header(t, 'Empresa')];
      if (!empresa) continue;
      const date = cellDate(cells[header(t, 'Data da compra')]);
      const qty = cellNumber(cells[header(t, 'Qntd de cotas')]);
      const price = cellNumber(cells[header(t, 'Valor pago')]);
      const a = resolveAsset(empresa, cellText(cells[header(t, 'Tipo')]) ?? '', buySheet!.name);
      if (!a) continue;
      if (!date || !qty || price == null) {
        issues.push({ severity: 'error', code: 'incomplete', sheet: buySheet!.name, cell: `B${row}`, message: `Compra de ${a.ticker ?? a.name} na linha ${row} sem data, quantidade ou preço — não será importada.` });
        continue;
      }
      if (date > today) issues.push({ severity: 'warning', code: 'future_date', sheet: buySheet!.name, cell: `D${row}`, message: `Compra com data futura (${date}).` });
      const dup = purchases.find((p) => p.assetKey === a.key && p.date === date && p.quantity === qty && Math.abs(p.price - price) < 0.005);
      purchases.push({ idx: purchases.length, assetKey: a.key, date, quantity: qty, price, total: round(qty * price, 8), sourceRow: row, isReinvestment: false, duplicateOf: dup?.idx });
      if (dup) issues.push({ severity: 'warning', code: 'duplicate', sheet: buySheet!.name, cell: `B${row}`, message: `Compra duplicada de ${a.ticker} em ${date} (linhas ${dup.sourceRow} e ${row}); a repetição será ignorada.` });
    }
  }

  // ---- Controle de dividendos: entradas e reinvestimentos --------------------------------
  const dividends: PlanDividend[] = [];
  const reinvestments: PlanReinvestment[] = [];
  const divSheet = findSheet(wb, 'Controle de dividendos');
  for (const t of findTable(divSheet, 'Empresa', 'Data do pagamento', 'Qntd de cotas')) {
    for (const { row, cells } of tableRows(divSheet!, t)) {
      const empresa = cells[header(t, 'Empresa')];
      if (!empresa) continue;
      const sheetType = cellText(cells[header(t, 'Tipo')]) ?? '';
      const a = resolveAsset(empresa, sheetType, divSheet!.name);
      if (!a) continue;
      const date = cellDate(cells[header(t, 'Data do pagamento')]);
      const qty = cellNumber(cells[header(t, 'Qntd de cotas')]);
      const per = cellNumber(cells[header(t, 'Valor do dividendo')]);
      if (!date || !qty || per == null) {
        issues.push({ severity: 'error', code: 'incomplete', sheet: divSheet!.name, cell: `B${row}`, message: `Provento de ${a.ticker} na linha ${row} sem data, quantidade ou valor — não será importado.` });
        continue;
      }
      const type: PlanDividend['type'] = a.kind === 'fiagro' ? 'fiagro_income' : a.kind === 'fii' ? 'fii_income' : a.kind === 'stock' ? 'dividend' : 'other';
      const exact = dividends.find((d) => d.assetKey === a.key && d.date === date && d.quantity === qty && Math.abs(d.perShare - per) < 1e-9);
      const possible = !exact ? dividends.find((d) => d.assetKey === a.key && d.quantity === qty && Math.abs(d.perShare - per) < 1e-9
        && d.date.slice(0, 7) === date.slice(0, 7) && Math.abs(new Date(d.date).getTime() - new Date(date).getTime()) <= 10 * 86400000) : undefined;
      dividends.push({ idx: dividends.length, assetKey: a.key, sheetType, type, date, quantity: qty, perShare: per, total: round(qty * per, 8), sourceRow: row, duplicateOf: exact?.idx ?? null, possibleDuplicateOf: possible?.idx ?? null });
      if (exact) issues.push({ severity: 'warning', code: 'duplicate', sheet: divSheet!.name, cell: `B${row}`, message: `Provento duplicado: ${a.ticker} em ${date.split('-').reverse().join('/')} (${qty} × ${per}) repete a linha ${exact.sourceRow}. Será ignorado por padrão.` });
      else if (possible) issues.push({ severity: 'warning', code: 'possible_duplicate', sheet: divSheet!.name, cell: `B${row}`, message: `Possível duplicidade: ${a.ticker} ${date.split('-').reverse().join('/')} (${qty} × ${per}) é muito parecido com a linha ${possible.sourceRow} (${possible.date.split('-').reverse().join('/')}). Confirme se é outro pagamento.` });
    }
  }
  for (const t of findTable(divSheet, 'Empresa', 'Data da compra', 'Qntd de compra')) {
    for (const { row, cells } of tableRows(divSheet!, t)) {
      const empresa = cells[header(t, 'Empresa')];
      if (!empresa) continue;
      const a = resolveAsset(empresa, cellText(cells[header(t, 'Tipo')]) ?? '', divSheet!.name);
      if (!a) continue;
      const date = cellDate(cells[header(t, 'Data da compra')]);
      const qty = cellNumber(cells[header(t, 'Qntd de compra')]);
      const price = cellNumber(cells[header(t, 'Valor da cota')]);
      if (!date || !qty || price == null) {
        issues.push({ severity: 'error', code: 'incomplete', sheet: divSheet!.name, cell: `I${row}`, message: `Reinvestimento de ${a.ticker} na linha ${row} incompleto — não será importado.` });
        continue;
      }
      const match = purchases.find((p) => p.assetKey === a.key && p.date === date && Math.abs(p.quantity - qty) < 1e-9 && Math.abs(p.price - price) < 0.005 && !p.isReinvestment && p.duplicateOf == null);
      if (match) {
        match.isReinvestment = true;
        issues.push({ severity: 'info', code: 'reinvest_matched', sheet: divSheet!.name, cell: `I${row}`, message: `Reinvestimento de ${a.ticker} em ${date.split('-').reverse().join('/')} corresponde à compra da linha ${match.sourceRow} de "Controle de compra": será registrado uma única vez, como compra paga com dividendos (não conta como aporte).` });
      }
      reinvestments.push({ idx: reinvestments.length, assetKey: a.key, date, quantity: qty, price, total: round(qty * price, 8), sourceRow: row, matchedPurchase: match?.idx ?? null });
    }
  }

  // ---- Reconciliação: portfólio × histórico de compras -----------------------------------
  const allDates = [...purchases.map((p) => p.date), ...reinvestments.map((r) => r.date), ...dividends.map((d) => d.date)].sort();
  const earliestRecord = allDates[0] ?? null;
  const referenceDate = earliestRecord ? addDays(earliestRecord, -1) : (fileModified ?? today);
  for (const a of assets.values()) {
    const bought = purchases.filter((p) => p.assetKey === a.key && p.duplicateOf == null).reduce((s, p) => s + p.quantity, 0)
      + reinvestments.filter((r) => r.assetKey === a.key && r.matchedPurchase == null).reduce((s, r) => s + r.quantity, 0);
    a.purchasedQty = round(bought, 12);
    if (!a.inPortfolio) {
      if (bought > 0) issues.push({ severity: 'warning', code: 'not_in_portfolio', message: `${a.ticker ?? a.name} tem compras registradas mas não está na aba Portfólio. As compras serão importadas.` });
      continue;
    }
    const diff = round((a.portfolioQty ?? 0) - bought, 12);
    if (diff > 0) {
      a.openingQty = diff;
      if (bought > 0) {
        issues.push({ severity: 'warning', code: 'divergence', message: `${a.ticker ?? a.name}: o Portfólio tem ${fmtQ(a.portfolioQty)} e o histórico de compras soma ${fmtQ(bought)}. A diferença (${fmtQ(diff)}) entra como saldo inicial com custo desconhecido.` });
      }
    } else if (diff < 0) {
      a.openingQty = 0;
      issues.push({ severity: 'error', code: 'divergence_negative', message: `${a.ticker ?? a.name}: as compras registradas (${fmtQ(bought)}) superam a quantidade do Portfólio (${fmtQ(a.portfolioQty)}). Pode haver venda não registrada — revise antes de confirmar (a importação usará o histórico de compras).` });
    }
    if (a.sheetPriceTime) {
      const d = a.sheetPriceTime.slice(0, 10);
      if (d < addDays(today, -3)) issues.push({ severity: 'info', code: 'stale_price', message: `${a.ticker}: cotação da planilha é de ${d.split('-').reverse().join('/')} — será usada só como referência; o app busca a cotação atual.` });
    }
  }
  // quantidade de proventos maior que a posição atual sem vendas registradas
  for (const d of dividends) {
    const a = assets.get(d.assetKey);
    if (a?.inPortfolio && a.portfolioQty != null && d.quantity > a.portfolioQty + 1e-9) {
      issues.push({ severity: 'warning', code: 'qty_mismatch', sheet: divSheet?.name, message: `${a.ticker}: provento de ${d.date.split('-').reverse().join('/')} considera ${fmtQ(d.quantity)} cotas, acima da posição atual (${fmtQ(a.portfolioQty)}). Pode haver venda não registrada.` });
    }
  }

  // ---- Estimativas de proventos (aba Dividendos) -----------------------------------------
  const estimates: PlanEstimate[] = [];
  const estSheet = findSheet(wb, 'Dividendos');
  for (const t of findTable(estSheet, 'Empresa', 'Dividendo previsto')) {
    for (const { row, cells } of tableRows(estSheet!, t)) {
      const empresa = cells[header(t, 'Empresa')];
      const tipo = cellText(cells[header(t, 'Tipo')]) ?? '';
      if (!empresa || norm(cellText(empresa) ?? '') === 'TOTAL') continue;
      if (CATEGORY_MAP[norm(tipo)]?.kind === 'fixed_income') {
        issues.push({ severity: 'info', code: 'cdi_estimate', sheet: estSheet!.name, cell: `B${row}`, message: 'Rendimento previsto do CDI não é provento: será calculado no módulo de renda fixa quando o contrato for completado.' });
        continue;
      }
      const a = resolveAsset(empresa, tipo, estSheet!.name);
      const per = cellNumber(cells[header(t, 'Dividendo previsto')]);
      const freqTxt = norm(cellText(cells[header(t, 'Tempo de pagamento')]) ?? '');
      const freq = freqTxt.startsWith('MENS') ? 'monthly' : freqTxt.startsWith('TRIM') ? 'quarterly' : freqTxt.startsWith('SEM') ? 'semiannual' : freqTxt.startsWith('ANU') ? 'annual' : null;
      const day = cellNumber(cells[header(t, 'Data de pagamento')]);
      if (!a || per == null || !freq) continue;
      estimates.push({ assetKey: a.key, perShare: per, frequency: freq, paymentDay: day != null && day >= 1 && day <= 31 ? Math.round(day) : null, sourceRow: row });
    }
  }
  if (estimates.length) issues.push({ severity: 'info', code: 'estimates', message: `${estimates.length} estimativas pessoais de proventos (aba Dividendos) serão importadas como ESTIMATIVAS — nunca como pagamentos.` });

  // ---- Metas por categoria (Alocação de ativos) -------------------------------------------
  const targets: PlanTarget[] = [];
  const allocSheet = findSheet(wb, 'Alocação de ativos');
  for (const t of findTable(allocSheet, 'Categoria', 'Minha meta')) {
    for (const { row, cells } of tableRows(allocSheet!, t)) {
      const name = cellText(cells[header(t, 'Categoria')]);
      if (!name || norm(name) === 'TOTAL') continue;
      const goal = cellNumber(cells[header(t, 'Minha meta')]);
      const tol = cellNumber(cells[header(t, 'Limite')]);
      const map = TARGET_MAP[norm(name)];
      if (goal == null) { issues.push({ severity: 'warning', code: 'incomplete', sheet: allocSheet!.name, cell: `C${row}`, message: `Meta de "${name}" ausente.` }); continue; }
      targets.push({ sheetName: name, name: map?.name ?? name, targetPct: round(goal * 100, 4), tolerancePct: round((tol ?? 0.05) * 100, 4), categories: map?.categories ?? [], sourceRow: row });
      if (!map) issues.push({ severity: 'warning', code: 'unknown_category', message: `Categoria "${name}" sem correspondência; será criada uma meta sem categorias vinculadas.` });
    }
  }
  const targetSum = round(targets.reduce((s, t) => s + t.targetPct, 0), 4);
  if (targets.length && Math.abs(targetSum - 100) > 0.01) issues.push({ severity: 'error', code: 'targets_sum', message: `As metas por categoria somam ${targetSum}% (deveriam somar 100%).` });

  // ---- Metas individuais (Distribuição) ---------------------------------------------------
  const assetTargets: PlanAssetTarget[] = [];
  const distSheet = findSheet(wb, 'Distribuição');
  const groups: { col: string; goal: string; group: PlanAssetTarget['group']; sheetCat: string }[] = [
    { col: 'Ações', goal: 'Objetivo Ação', group: 'Ações', sheetCat: 'Ações' },
    { col: 'FII', goal: 'Objetivo FII', group: 'FIIs e FIAGROs', sheetCat: "FII's" },
    { col: 'Crypto', goal: 'Objetivo Crypto', group: 'Criptomoedas', sheetCat: 'CryptoMoedas' },
  ];
  for (const t of distSheet?.tables ?? []) {
    for (const g of groups) {
      if (!t.headers.some((h) => norm(h) === norm(g.col))) continue;
      let any = false;
      for (const { cells } of tableRows(distSheet!, t)) {
        const c = cells[header(t, g.col)];
        if (!c || /^VALOR TOTAL/i.test(cellText(c) ?? '')) continue;
        const a = resolveAsset(c, g.sheetCat, distSheet!.name);
        if (!a) continue;
        const goalCell = cells[header(t, g.goal)];
        const pct = cellNumber(goalCell);
        assetTargets.push({ assetKey: a.key, group: g.group, pct: pct != null ? round(pct * 100, 4) : null, sourceCell: goalCell?.ref ?? c.ref });
        if (pct != null) any = true;
      }
      const list = assetTargets.filter((x) => x.group === g.group);
      if (list.length && !any) issues.push({ severity: 'warning', code: 'missing_asset_targets', sheet: distSheet!.name, message: `Metas individuais de ${g.group} não estão preenchidas na planilha. Defina-as depois em Aportes › Metas (até lá, o valor da categoria é dividido igualmente).` });
      const sum = round(list.reduce((s, x) => s + (x.pct ?? 0), 0), 4);
      if (any && Math.abs(sum - 100) > 0.01) issues.push({ severity: 'warning', code: 'asset_targets_sum', message: `Metas individuais de ${g.group} somam ${sum}% (deveriam somar 100%).` });
    }
  }

  // ---- Watchlist (Recomendações) ----------------------------------------------------------
  const watchlist: PlanWatch[] = [];
  const recSheet = findSheet(wb, 'Recomendações');
  for (const t of recSheet?.tables ?? []) {
    const hasEmpresa = t.headers.some((h) => norm(h) === 'EMPRESA');
    const hasMoeda = t.headers.some((h) => norm(h) === 'MOEDA');
    for (const { cells } of tableRows(recSheet!, t)) {
      if (hasEmpresa) {
        const c = cells[header(t, 'Empresa')];
        const ticker = c?.linked?.ticker ?? cellText(c);
        if (!ticker) { if (c?.error) issues.push({ severity: 'warning', code: 'missing_ticker', sheet: recSheet!.name, cell: c.ref, message: 'Ativo da watchlist sem ticker recuperável.' }); continue; }
        const segment = cellText(cells[header(t, 'Tipo de fundo')]);
        const fiiLike = t.headers.some((h) => norm(h) === 'TIPO DE FUNDO');
        watchlist.push({ key: `b3:${ticker.toUpperCase()}`, ticker: ticker.toUpperCase(), name: c?.linked?.name ?? ticker, kind: fiiLike ? (looksAgro(c?.linked?.name ?? '') ? 'fiagro' : 'fii') : 'stock', provider: 'brapi', providerId: ticker.toUpperCase(), segment, extra: segment ? { tipo_de_fundo: segment } : {} });
      } else if (hasMoeda) {
        const name = cellText(cells[header(t, 'Moeda')]);
        const code = cellText(cells[header(t, 'Código')]);
        if (!name && !code) continue;
        const id = (code && coingeckoIdFor(code)) || (name && coingeckoIdFor(name)) || null;
        if (!id) issues.push({ severity: 'warning', code: 'missing_ticker', sheet: recSheet!.name, message: `Criptomoeda "${name ?? code}" da watchlist sem identificador conhecido.` });
        watchlist.push({ key: `crypto:${id ?? norm(name ?? code ?? '')}`, ticker: code, name: name ?? code ?? '', kind: 'crypto', provider: 'coingecko', providerId: id, segment: null,
          extra: Object.fromEntries([['onde_comprar', cellText(cells[header(t, 'Onde comprar')]) ?? ''], ['blockchain', cellText(cells[header(t, 'Blockchain')]) ?? '']].filter(([, v]) => v)) });
      }
    }
  }

  const missingSheets = ['Início', 'Portfólio', 'Distribuição', 'Dividendos', 'Controle de dividendos', 'Controle de compra', 'Alocação de ativos', 'Recomendações']
    .filter((n) => !findSheet(wb, n));
  if (missingSheets.length) issues.push({ severity: 'info', code: 'missing_sheet', message: `Abas não encontradas: ${missingSheets.join(', ')}.` });

  return {
    fileModified, referenceDate, earliestRecord,
    assets: [...assets.values()], purchases, reinvestments, dividends, estimates, targets, assetTargets, watchlist, fixedIncome, issues,
    stats: { linkedCells, errorCells, sheets: wb.sheets.map((s) => s.name) },
  };
}

function fmtQ(v: number | null) {
  return v == null ? '—' : v.toLocaleString('pt-BR', { maximumFractionDigits: 8 });
}
