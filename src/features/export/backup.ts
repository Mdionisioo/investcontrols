// Backup completo em JSON (dados pessoais) e restauração com validação prévia.
import { supabase } from '@/lib/supabase';
import { callFunction } from '@/lib/functions';
import { fetchAll } from '@/data/queries';
import { sha256Hex } from '@/lib/utils';
import type { Asset, Transaction } from '@/data/types';
import { computePosition } from '@domain/positions.ts';

export const BACKUP_FORMAT = 'investcontrol-backup';
export const BACKUP_VERSION = 1;

const USER_TABLES = [
  'profiles', 'user_settings', 'portfolios', 'broker_accounts', 'asset_categories', 'user_assets', 'transactions',
  'dividend_receipts', 'dividend_reinvestments', 'dividend_projections', 'fixed_income_positions', 'allocation_targets',
  'allocation_target_categories', 'asset_targets', 'monthly_contributions', 'portfolio_snapshots', 'watchlist',
  'financial_goals', 'alerts', 'import_history',
] as const;

export interface Backup {
  format: typeof BACKUP_FORMAT;
  version: number;
  created_at: string;
  app: string;
  checksum: string;
  data: Record<string, Record<string, unknown>[]> & { assets: Asset[] };
}

export async function createBackup(userId: string): Promise<Backup> {
  const data: Record<string, Record<string, unknown>[]> = {};
  for (const t of USER_TABLES) {
    data[t] = await fetchAll<Record<string, unknown>>((a, b) => supabase.from(t).select('*').range(a, b));
  }
  // ativos referenciados: privados completos; públicos por identificador da fonte
  const ids = new Set<string>();
  for (const t of ['user_assets', 'transactions', 'dividend_receipts', 'dividend_projections', 'fixed_income_positions', 'asset_targets', 'watchlist', 'alerts']) {
    for (const r of data[t]) if (r.asset_id) ids.add(String(r.asset_id));
  }
  const assets: Asset[] = [];
  const list = [...ids];
  for (let i = 0; i < list.length; i += 150) {
    const { data: rows, error } = await supabase.from('assets').select('*').in('id', list.slice(i, i + 150));
    if (error) throw error;
    assets.push(...(rows as Asset[]));
  }
  const payload = { ...data, assets } as Backup['data'];
  const checksum = await sha256Hex(JSON.stringify(payload));
  void userId;
  return { format: BACKUP_FORMAT, version: BACKUP_VERSION, created_at: new Date().toISOString(), app: 'InvestControl', checksum, data: payload };
}

export interface RestorePreview {
  ok: boolean;
  errors: string[];
  warnings: string[];
  counts: Record<string, number>;
  portfolios: { id: string; name: string; transactions: number }[];
}

export async function validateBackup(raw: unknown): Promise<RestorePreview> {
  const errors: string[] = [];
  const warnings: string[] = [];
  const b = raw as Backup;
  if (!b || typeof b !== 'object' || b.format !== BACKUP_FORMAT) return { ok: false, errors: ['Arquivo não é um backup do InvestControl.'], warnings, counts: {}, portfolios: [] };
  if (typeof b.version !== 'number' || b.version > BACKUP_VERSION) errors.push(`Versão de backup não suportada (${b.version}).`);
  if (!b.data || typeof b.data !== 'object') return { ok: false, errors: ['Backup sem dados.'], warnings, counts: {}, portfolios: [] };
  const checksum = await sha256Hex(JSON.stringify(b.data));
  if (checksum !== b.checksum) errors.push('Soma de verificação inválida: o arquivo foi alterado ou está corrompido.');
  const counts: Record<string, number> = {};
  for (const t of [...USER_TABLES, 'assets']) {
    const v = (b.data as Record<string, unknown>)[t];
    if (v !== undefined && !Array.isArray(v)) errors.push(`Tabela ${t} com formato inválido.`);
    counts[t] = Array.isArray(v) ? v.length : 0;
  }
  const assetIds = new Set((b.data.assets ?? []).map((a) => a.id));
  for (const t of ['transactions', 'dividend_receipts', 'fixed_income_positions'] as const) {
    const missing = (b.data[t] ?? []).filter((r) => r.asset_id && !assetIds.has(String(r.asset_id)));
    if (missing.length) errors.push(`${missing.length} registro(s) de ${t} referenciam ativos ausentes no backup.`);
  }
  const txs = (b.data.transactions ?? []) as unknown as Transaction[];
  const portfolios = (b.data.portfolios ?? []).map((p) => ({ id: String(p.id), name: String(p.name), transactions: txs.filter((t) => t.portfolio_id === p.id).length }));
  // consistência: nenhuma venda acima do saldo
  for (const p of portfolios) {
    const ptx = txs.filter((t) => t.portfolio_id === p.id).map((t) => ({ ...t, quantity: num(t.quantity), unit_price: num(t.unit_price), gross_amount: num(t.gross_amount), net_amount: num(t.net_amount), fees: Number(t.fees ?? 0), taxes: Number(t.taxes ?? 0), factor: num(t.factor) }));
    for (const aid of new Set(ptx.map((t) => t.asset_id).filter(Boolean) as string[])) {
      try { computePosition(aid, ptx); } catch (e) { errors.push(`Carteira "${p.name}": ${(e as Error).message}`); }
    }
  }
  if (!portfolios.length) warnings.push('O backup não contém carteiras.');
  return { ok: errors.length === 0, errors, warnings, counts, portfolios };
}

const num = (v: unknown) => (v == null ? null : Number(v));

/**
 * Restaura o backup como NOVAS carteiras (nunca sobrescreve as existentes, evitando contar
 * posições duas vezes). Categorias e corretoras são reaproveitadas pelo nome.
 */
export async function restoreBackup(b: Backup, userId: string, progress: (s: string) => void = () => {}): Promise<{ portfolios: string[]; errors: string[] }> {
  const errors: string[] = [];
  const d = b.data;
  const idMap = new Map<string, string>();
  const map = (old: unknown) => (old == null ? null : idMap.get(String(old)) ?? null);

  progress('Categorias e corretoras');
  const { data: cats } = await supabase.from('asset_categories').select('id, name');
  for (const c of d.asset_categories ?? []) {
    const found = (cats ?? []).find((x) => x.name === c.name);
    if (found) idMap.set(String(c.id), found.id);
    else {
      const { data, error } = await supabase.from('asset_categories').insert({ name: c.name, default_kind: c.default_kind, color: c.color, sort_order: c.sort_order }).select('id').single();
      if (error) errors.push(`Categoria ${c.name}: ${error.message}`); else idMap.set(String(c.id), data.id);
    }
  }
  const { data: brokers } = await supabase.from('broker_accounts').select('id, name');
  for (const br of d.broker_accounts ?? []) {
    const found = (brokers ?? []).find((x) => x.name === br.name);
    if (found) idMap.set(String(br.id), found.id);
    else {
      const { data, error } = await supabase.from('broker_accounts').insert({ name: br.name, institution: br.institution, notes: br.notes }).select('id').single();
      if (error) errors.push(`Corretora ${br.name}: ${error.message}`); else idMap.set(String(br.id), data.id);
    }
  }

  progress('Ativos');
  const publicAssets = (d.assets ?? []).filter((a) => !a.owner_id);
  const toRegister: { provider: string; provider_id: string }[] = [];
  for (const a of publicAssets) {
    const { data } = await supabase.from('assets').select('id').eq('provider', a.provider).eq('provider_id', a.provider_id ?? '').is('owner_id', null).maybeSingle();
    if (data) idMap.set(a.id, data.id);
    else if (a.provider === 'brapi' || a.provider === 'coingecko' || a.provider === 'finnhub') toRegister.push({ provider: a.provider, provider_id: a.provider_id! });
    else errors.push(`Ativo ${a.ticker} (${a.provider}) não está disponível neste servidor.`);
  }
  for (let i = 0; i < toRegister.length; i += 40) {
    const r = await callFunction<{ assets: Asset[]; errors: string[] }>('asset-search', { method: 'POST', body: { register: toRegister.slice(i, i + 40) } });
    for (const a of r.assets) {
      const orig = publicAssets.find((x) => x.provider === a.provider && x.provider_id === a.provider_id);
      if (orig) idMap.set(orig.id, a.id);
    }
    errors.push(...r.errors);
  }
  for (const a of (d.assets ?? []).filter((x) => x.owner_id)) {
    const { data, error } = await supabase.from('assets').insert({
      owner_id: userId, ticker: a.ticker, name: a.name, kind: a.kind, provider: 'manual', currency: a.currency, segment: a.segment,
      min_lot: a.min_lot, quantity_decimals: a.quantity_decimals, metadata: a.metadata ?? {},
    }).select('id').single();
    if (error) errors.push(`Ativo ${a.ticker}: ${error.message}`); else idMap.set(a.id, data.id);
  }

  progress('Carteiras');
  const created: string[] = [];
  for (const p of d.portfolios ?? []) {
    const { data, error } = await supabase.from('portfolios').insert({
      name: `${String(p.name)} (restaurada ${new Date().toLocaleDateString('pt-BR')})`.slice(0, 80), description: p.description,
      monthly_contribution: p.monthly_contribution, rebalance_strategy: p.rebalance_strategy, allow_over_target: p.allow_over_target,
    }).select('id, name').single();
    if (error) { errors.push(`Carteira ${p.name}: ${error.message}`); continue; }
    idMap.set(String(p.id), data.id);
    created.push(data.name);
  }

  const insertMapped = async (table: string, rows: Record<string, unknown>[], transform: (r: Record<string, unknown>) => Record<string, unknown> | null) => {
    const out = rows.map(transform).filter(Boolean) as Record<string, unknown>[];
    for (let i = 0; i < out.length; i += 200) {
      const { error } = await supabase.from(table).insert(out.slice(i, i + 200), { defaultToNull: false });
      if (error) errors.push(`${table}: ${error.message}`);
    }
  };
  const strip = (r: Record<string, unknown>, ...keys: string[]) => { const o = { ...r }; for (const k of ['id', 'user_id', 'created_at', 'updated_at', ...keys]) delete o[k]; return o; };

  progress('Proventos');
  await insertMapped('dividend_receipts', d.dividend_receipts ?? [], (r) => map(r.portfolio_id) && map(r.asset_id) ? {
    ...strip(r, 'event_id', 'import_id'), portfolio_id: map(r.portfolio_id), asset_id: map(r.asset_id), broker_account_id: map(r.broker_account_id),
  } : null);
  progress('Movimentações');
  const txs = [...(d.transactions ?? [])].sort((a, b) => String(a.trade_date).localeCompare(String(b.trade_date)));
  await insertMapped('transactions', txs, (r) => map(r.portfolio_id) && (!r.asset_id || map(r.asset_id)) ? {
    ...strip(r, 'import_id', 'net_amount'), portfolio_id: map(r.portfolio_id), asset_id: map(r.asset_id),
    broker_account_id: map(r.broker_account_id), to_broker_account_id: map(r.to_broker_account_id),
  } : null);
  progress('Renda fixa, metas e demais dados');
  await insertMapped('fixed_income_positions', d.fixed_income_positions ?? [], (r) => map(r.portfolio_id) && map(r.asset_id) ? { ...strip(r), portfolio_id: map(r.portfolio_id), asset_id: map(r.asset_id), broker_account_id: map(r.broker_account_id) } : null);
  await insertMapped('dividend_projections', d.dividend_projections ?? [], (r) => map(r.portfolio_id) && map(r.asset_id) ? { ...strip(r), portfolio_id: map(r.portfolio_id), asset_id: map(r.asset_id) } : null);
  for (const t of d.allocation_targets ?? []) {
    const pid = map(t.portfolio_id);
    if (!pid) continue;
    const { data, error } = await supabase.from('allocation_targets').insert({ portfolio_id: pid, name: t.name, target_pct: t.target_pct, tolerance_pct: t.tolerance_pct, color: t.color, sort_order: t.sort_order }).select('id').single();
    if (error) { errors.push(`Meta ${t.name}: ${error.message}`); continue; }
    idMap.set(String(t.id), data.id);
  }
  await insertMapped('allocation_target_categories', d.allocation_target_categories ?? [], (r) => map(r.allocation_target_id) && map(r.category_id) && map(r.portfolio_id) ? { allocation_target_id: map(r.allocation_target_id), category_id: map(r.category_id), portfolio_id: map(r.portfolio_id) } : null);
  await insertMapped('asset_targets', d.asset_targets ?? [], (r) => map(r.portfolio_id) && map(r.asset_id) ? { portfolio_id: map(r.portfolio_id), asset_id: map(r.asset_id), target_pct: r.target_pct } : null);
  await insertMapped('monthly_contributions', d.monthly_contributions ?? [], (r) => map(r.portfolio_id) ? { ...strip(r), portfolio_id: map(r.portfolio_id) } : null);
  await insertMapped('financial_goals', d.financial_goals ?? [], (r) => ({ ...strip(r), portfolio_id: map(r.portfolio_id) }));
  // itens globais: mesclados sem duplicar
  for (const w of d.watchlist ?? []) {
    if (!map(w.asset_id)) continue;
    await supabase.from('watchlist').upsert({ ...strip(w), asset_id: map(w.asset_id) }, { onConflict: 'user_id,asset_id', ignoreDuplicates: true });
  }
  for (const u of d.user_assets ?? []) {
    if (!map(u.asset_id)) continue;
    await supabase.from('user_assets').upsert({ ...strip(u), asset_id: map(u.asset_id), category_id: map(u.category_id) }, { onConflict: 'user_id,asset_id', ignoreDuplicates: true });
  }
  await insertMapped('alerts', d.alerts ?? [], (r) => map(r.asset_id) ? { ...strip(r, 'last_triggered_at'), asset_id: map(r.asset_id) } : null);
  await supabase.from('import_history').insert({ kind: 'backup_json', file_name: `backup ${b.created_at}`, file_hash: b.checksum, status: errors.length ? 'failed' : 'completed', summary: { portfolios: created, errors: errors.slice(0, 50) } });
  return { portfolios: created, errors };
}
