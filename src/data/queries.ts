// Hooks de dados (React Query + Supabase). Toda leitura/escrita passa pelo RLS do usuário.
import { useMutation, useQuery, useQueryClient, type QueryKey } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/state/AuthProvider';
import type {
  AlertRow, Asset, AssetTargetRow, Broker, Category, CorporateActionRow, DividendEventRow, DividendReceipt, DividendReinvestment,
  FixedIncomeRow, GoalRow, ImportHistoryRow, MonthlyContributionRow, NotificationRow, Portfolio, PositionRow, Profile,
  ProjectionRow, ProviderStateRow, Quote, Settings, SnapshotRow, SyncLogRow, TargetRow, Transaction, UserAsset, WatchRow,
} from './types';

// deno-lint-ignore no-explicit-any
export async function fetchAll<T>(build: (from: number, to: number) => PromiseLike<{ data: any; error: any }>, page = 1000): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += page) {
    const { data, error } = await build(from, from + page - 1);
    if (error) throw error;
    out.push(...((data ?? []) as T[]));
    if (!data || data.length < page) break;
  }
  return out;
}

function useUid() {
  return useAuth().user?.id ?? null;
}

function q<T>(key: QueryKey, fn: () => Promise<T>, enabled = true, opts: { staleTime?: number; refetchInterval?: number } = {}) {
  return { queryKey: key, queryFn: fn, enabled, ...opts };
}

// ---------------------------------------------------------------- configurações / perfil
export function useSettings() {
  const uid = useUid();
  return useQuery(q(['settings', uid], async () => {
    const { data, error } = await supabase.from('user_settings').select('*').eq('user_id', uid!).maybeSingle();
    if (error) throw error;
    return data as Settings | null;
  }, !!uid));
}

export function useUpdateSettings() {
  const qc = useQueryClient();
  const uid = useUid();
  return useMutation({
    mutationFn: async (patch: Partial<Settings>) => {
      const { error } = await supabase.from('user_settings').update(patch).eq('user_id', uid!);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['settings'] }),
  });
}

export function useProfile() {
  const uid = useUid();
  return useQuery(q(['profile', uid], async () => {
    const { data, error } = await supabase.from('profiles').select('*').eq('id', uid!).maybeSingle();
    if (error) throw error;
    return data as Profile | null;
  }, !!uid));
}

// ---------------------------------------------------------------- genéricos
function useSave<T extends { id?: string }>(table: string, invalidate: QueryKey[]) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (row: T) => {
      const { id, ...rest } = row as T & { id?: string };
      const payload = rest as Record<string, unknown>;
      const res = id
        ? await supabase.from(table).update(payload).eq('id', id).select().single()
        : await supabase.from(table).insert(payload).select().single();
      if (res.error) throw res.error;
      return res.data as T & { id: string };
    },
    onSuccess: () => invalidate.forEach((k) => qc.invalidateQueries({ queryKey: k })),
  });
}

function useDelete(table: string, invalidate: QueryKey[]) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from(table).delete().eq('id', id);
      if (error) throw error;
    },
    onSuccess: () => invalidate.forEach((k) => qc.invalidateQueries({ queryKey: k })),
  });
}

export const PORTFOLIO_KEYS: QueryKey[] = [['transactions'], ['positions'], ['receipts'], ['reinvestments'], ['assets'], ['quotes'], ['fixed-income'], ['snapshots'], ['user-assets'], ['audit']];

// ---------------------------------------------------------------- carteiras, categorias, corretoras
export function usePortfolios() {
  const uid = useUid();
  return useQuery(q(['portfolios', uid], async () => {
    const { data, error } = await supabase.from('portfolios').select('*').order('is_default', { ascending: false }).order('created_at');
    if (error) throw error;
    return data as Portfolio[];
  }, !!uid));
}
export const useSavePortfolio = () => useSave<Partial<Portfolio>>('portfolios', [['portfolios']]);
export const useDeletePortfolio = () => useDelete('portfolios', [['portfolios'], ...PORTFOLIO_KEYS]);

export function useCategories() {
  const uid = useUid();
  return useQuery(q(['categories', uid], async () => {
    const { data, error } = await supabase.from('asset_categories').select('*').order('sort_order').order('name');
    if (error) throw error;
    return data as Category[];
  }, !!uid, { staleTime: 5 * 60_000 }));
}
export const useSaveCategory = () => useSave<Partial<Category>>('asset_categories', [['categories'], ['targets']]);
export const useDeleteCategory = () => useDelete('asset_categories', [['categories'], ['targets'], ['user-assets']]);

export function useBrokers() {
  const uid = useUid();
  return useQuery(q(['brokers', uid], async () => {
    const { data, error } = await supabase.from('broker_accounts').select('*').order('name');
    if (error) throw error;
    return data as Broker[];
  }, !!uid, { staleTime: 5 * 60_000 }));
}
export const useSaveBroker = () => useSave<Partial<Broker>>('broker_accounts', [['brokers']]);
export const useDeleteBroker = () => useDelete('broker_accounts', [['brokers']]);

export function useUserAssets() {
  const uid = useUid();
  return useQuery(q(['user-assets', uid], async () => fetchAll<UserAsset>((a, b) => supabase.from('user_assets').select('*').range(a, b)), !!uid));
}

export function useSaveUserAsset() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (row: Partial<UserAsset> & { asset_id: string }) => {
      const { error } = await supabase.from('user_assets').upsert(row, { onConflict: 'user_id,asset_id' });
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['user-assets'] }),
  });
}

// ---------------------------------------------------------------- movimentações e posições
export function useTransactions(pid: string | null) {
  return useQuery(q(['transactions', pid], async () =>
    fetchAll<Transaction>((a, b) => supabase.from('transactions').select('*').eq('portfolio_id', pid!).order('trade_date', { ascending: false }).order('created_at', { ascending: false }).range(a, b)), !!pid));
}
export const useSaveTransaction = () => useSave<Partial<Transaction>>('transactions', PORTFOLIO_KEYS);
export const useDeleteTransaction = () => useDelete('transactions', PORTFOLIO_KEYS);

export function usePositions(pid: string | null) {
  return useQuery(q(['positions', pid], async () =>
    fetchAll<PositionRow>((a, b) => supabase.from('positions').select('*').eq('portfolio_id', pid!).range(a, b)), !!pid));
}

/** Ativos referenciados (por ids) + todos os ativos privados do usuário. */
export function useAssets(ids: string[]) {
  const uid = useUid();
  const key = [...new Set(ids)].sort();
  return useQuery(q(['assets', uid, key.join(',')], async () => {
    const out = new Map<string, Asset>();
    for (let i = 0; i < key.length; i += 150) {
      const { data, error } = await supabase.from('assets').select('*').in('id', key.slice(i, i + 150));
      if (error) throw error;
      for (const a of data as Asset[]) out.set(a.id, a);
    }
    const { data: priv } = await supabase.from('assets').select('*').eq('owner_id', uid!);
    for (const a of (priv ?? []) as Asset[]) out.set(a.id, a);
    return out;
  }, !!uid, { staleTime: 10 * 60_000 }));
}

export function useQuotes(ids: string[]) {
  const key = [...new Set(ids)].sort();
  return useQuery(q(['quotes', key.join(',')], async () => {
    const out = new Map<string, Quote>();
    for (let i = 0; i < key.length; i += 150) {
      const { data, error } = await supabase.from('quotes').select('*').in('asset_id', key.slice(i, i + 150));
      if (error) throw error;
      for (const r of data as Quote[]) out.set(r.asset_id, r);
    }
    return out;
  }, key.length > 0, { staleTime: 30_000, refetchInterval: 60_000 }));
}

export function usePriceHistory(assetId: string | null, from: string) {
  return useQuery(q(['price-history', assetId, from], async () =>
    fetchAll<{ date: string; open: number | null; high: number | null; low: number | null; close: number }>((a, b) =>
      supabase.from('price_history').select('date, open, high, low, close').eq('asset_id', assetId!).gte('date', from).order('date').range(a, b)), !!assetId));
}

export function useAssetSearchLocal(term: string) {
  return useQuery(q(['asset-local-search', term], async () => {
    const t = term.replace(/[%_,()]/g, '').trim();
    const { data, error } = await supabase.from('assets').select('*')
      .or(`ticker.ilike.%${t}%,name.ilike.%${t}%`).neq('kind', 'index').limit(20);
    if (error) throw error;
    return data as Asset[];
  }, term.trim().length >= 2, { staleTime: 60_000 }));
}

// ---------------------------------------------------------------- proventos
export function useReceipts(pid: string | null) {
  return useQuery(q(['receipts', pid], async () =>
    fetchAll<DividendReceipt>((a, b) => supabase.from('dividend_receipts').select('*').eq('portfolio_id', pid!).order('payment_date', { ascending: false, nullsFirst: false }).range(a, b)), !!pid));
}
export const useSaveReceipt = () => useSave<Partial<DividendReceipt>>('dividend_receipts', [['receipts'], ['notifications']]);
export const useDeleteReceipt = () => useDelete('dividend_receipts', [['receipts']]);

export function useReinvestments(pid: string | null) {
  return useQuery(q(['reinvestments', pid], async () =>
    fetchAll<DividendReinvestment>((a, b) => supabase.from('dividend_reinvestments').select('*').eq('portfolio_id', pid!).range(a, b)), !!pid));
}

export function useProjections(pid: string | null) {
  return useQuery(q(['projections', pid], async () => {
    const { data, error } = await supabase.from('dividend_projections').select('*').eq('portfolio_id', pid!);
    if (error) throw error;
    return data as ProjectionRow[];
  }, !!pid));
}
export const useSaveProjection = () => useSave<Partial<ProjectionRow>>('dividend_projections', [['projections']]);
export const useDeleteProjection = () => useDelete('dividend_projections', [['projections']]);

export function useDividendEvents(assetIds: string[]) {
  const key = [...new Set(assetIds)].sort();
  return useQuery(q(['dividend-events', key.join(',')], async () => {
    const { data, error } = await supabase.from('dividend_events').select('*').in('asset_id', key).order('payment_date', { ascending: false }).limit(500);
    if (error) throw error;
    return data as DividendEventRow[];
  }, key.length > 0));
}

export function useCorporateActions(assetIds: string[]) {
  const key = [...new Set(assetIds)].sort();
  return useQuery(q(['corporate-actions', key.join(',')], async () => {
    const { data, error } = await supabase.from('corporate_actions').select('*').in('asset_id', key).order('ex_date', { ascending: false }).limit(200);
    if (error) throw error;
    return data as CorporateActionRow[];
  }, key.length > 0));
}

// ---------------------------------------------------------------- renda fixa
export function useFixedIncome(pid: string | null) {
  return useQuery(q(['fixed-income', pid], async () => {
    const { data, error } = await supabase.from('fixed_income_positions').select('*').eq('portfolio_id', pid!);
    if (error) throw error;
    return data as FixedIncomeRow[];
  }, !!pid));
}
export const useSaveFixedIncome = () => useSave<Partial<FixedIncomeRow>>('fixed_income_positions', [['fixed-income']]);
export const useDeleteFixedIncome = () => useDelete('fixed_income_positions', [['fixed-income']]);

// ---------------------------------------------------------------- metas
export function useTargets(pid: string | null) {
  return useQuery(q(['targets', pid], async () => {
    const { data, error } = await supabase.from('allocation_targets').select('*, allocation_target_categories(category_id)').eq('portfolio_id', pid!).order('sort_order');
    if (error) throw error;
    return data as TargetRow[];
  }, !!pid));
}

export function useAssetTargets(pid: string | null) {
  return useQuery(q(['asset-targets', pid], async () => {
    const { data, error } = await supabase.from('asset_targets').select('*').eq('portfolio_id', pid!);
    if (error) throw error;
    return data as AssetTargetRow[];
  }, !!pid));
}

export function useMonthlyContributions(pid: string | null) {
  return useQuery(q(['monthly-contributions', pid], async () => {
    const { data, error } = await supabase.from('monthly_contributions').select('*').eq('portfolio_id', pid!).order('month', { ascending: false }).limit(36);
    if (error) throw error;
    return data as MonthlyContributionRow[];
  }, !!pid));
}
export const useSaveMonthlyContribution = () => useSave<Partial<MonthlyContributionRow>>('monthly_contributions', [['monthly-contributions']]);
export const useDeleteMonthlyContribution = () => useDelete('monthly_contributions', [['monthly-contributions']]);

export function useSnapshots(pid: string | null) {
  return useQuery(q(['snapshots', pid], async () =>
    fetchAll<SnapshotRow>((a, b) => supabase.from('portfolio_snapshots').select('*').eq('portfolio_id', pid!).order('date').range(a, b)), !!pid));
}

// ---------------------------------------------------------------- watchlist, metas financeiras, alertas, notificações
export function useWatchlist() {
  const uid = useUid();
  return useQuery(q(['watchlist', uid], async () => {
    const { data, error } = await supabase.from('watchlist').select('*').order('created_at');
    if (error) throw error;
    return data as WatchRow[];
  }, !!uid));
}
export const useSaveWatch = () => useSave<Partial<WatchRow>>('watchlist', [['watchlist'], ['assets']]);
export const useDeleteWatch = () => useDelete('watchlist', [['watchlist']]);

export function useGoals() {
  const uid = useUid();
  return useQuery(q(['goals', uid], async () => {
    const { data, error } = await supabase.from('financial_goals').select('*').order('created_at');
    if (error) throw error;
    return data as GoalRow[];
  }, !!uid));
}
export const useSaveGoal = () => useSave<Partial<GoalRow>>('financial_goals', [['goals']]);
export const useDeleteGoal = () => useDelete('financial_goals', [['goals']]);

export function useAlerts() {
  const uid = useUid();
  return useQuery(q(['alerts', uid], async () => {
    const { data, error } = await supabase.from('alerts').select('*').order('created_at');
    if (error) throw error;
    return data as AlertRow[];
  }, !!uid));
}
export const useSaveAlert = () => useSave<Partial<AlertRow>>('alerts', [['alerts']]);
export const useDeleteAlert = () => useDelete('alerts', [['alerts']]);

export function useNotifications() {
  const uid = useUid();
  return useQuery(q(['notifications', uid], async () => {
    const { data, error } = await supabase.from('notifications').select('*').order('created_at', { ascending: false }).limit(200);
    if (error) throw error;
    return data as NotificationRow[];
  }, !!uid, { refetchInterval: 5 * 60_000 }));
}

export function useMarkNotifications() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (ids: string[] | 'all') => {
      let qy = supabase.from('notifications').update({ read_at: new Date().toISOString() }).is('read_at', null);
      if (ids !== 'all') qy = qy.in('id', ids);
      const { error } = await qy;
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['notifications'] }),
  });
}
export const useDeleteNotification = () => useDelete('notifications', [['notifications']]);

// ---------------------------------------------------------------- indicadores e monitoramento
export function useIndicators(series: string[], from: string) {
  return useQuery(q(['indicators', series.join(','), from], async () =>
    fetchAll<{ series: string; date: string; value: number }>((a, b) =>
      supabase.from('economic_indicators').select('series, date, value').in('series', series).gte('date', from).order('date').range(a, b)),
  series.length > 0, { staleTime: 30 * 60_000 }));
}

export function useLatestIndicators() {
  return useQuery(q(['indicators-latest'], async () => {
    const out: Record<string, { date: string; value: number } | null> = {};
    await Promise.all(['CDI_ANUAL', 'SELIC_META', 'USD_BRL', 'EUR_BRL', 'IPCA', 'CDI'].map(async (s) => {
      const { data } = await supabase.from('economic_indicators').select('date, value').eq('series', s).order('date', { ascending: false }).limit(1).maybeSingle();
      out[s] = data ? { date: data.date as string, value: Number(data.value) } : null;
    }));
    const { data: ipca } = await supabase.from('economic_indicators').select('value').eq('series', 'IPCA').order('date', { ascending: false }).limit(12);
    out.IPCA_12M = ipca && ipca.length === 12 ? { date: '', value: (ipca.reduce((acc, r) => acc * (1 + Number(r.value) / 100), 1) - 1) * 100 } : null;
    return out;
  }, true, { staleTime: 30 * 60_000 }));
}

export function useSyncStatus() {
  return useQuery(q(['sync-status'], async () => {
    const [prov, logs, usage] = await Promise.all([
      supabase.from('provider_state').select('*'),
      supabase.from('sync_logs').select('*').order('started_at', { ascending: false }).limit(60),
      supabase.from('api_usage').select('*').order('period_start', { ascending: false }).limit(20),
    ]);
    return {
      providers: (prov.data ?? []) as ProviderStateRow[],
      logs: (logs.data ?? []) as SyncLogRow[],
      usage: (usage.data ?? []) as { provider: string; period_start: string; requests: number }[],
    };
  }, true, { refetchInterval: 120_000 }));
}

export function useImportHistory() {
  const uid = useUid();
  return useQuery(q(['import-history', uid], async () => {
    const { data, error } = await supabase.from('import_history').select('*').order('created_at', { ascending: false }).limit(50);
    if (error) throw error;
    return data as ImportHistoryRow[];
  }, !!uid));
}

export function useAuditLogs() {
  const uid = useUid();
  return useQuery(q(['audit', uid], async () => {
    const { data, error } = await supabase.from('audit_logs').select('*').order('created_at', { ascending: false }).limit(100);
    if (error) throw error;
    return data as { id: number; action: string; table_name: string; record_id: string; created_at: string; new_data: Record<string, unknown> | null; old_data: Record<string, unknown> | null }[];
  }, !!uid));
}
