import type { SupabaseClient } from './supabase.ts';

export interface JobLog {
  id: number | null;
  finish(status: 'success' | 'partial' | 'error' | 'skipped', fields?: {
    items_total?: number; items_ok?: number; items_failed?: number; requests_made?: number;
    message?: string; details?: Record<string, unknown>;
  }): Promise<void>;
}

export async function startJob(db: SupabaseClient, job: string, provider?: string): Promise<JobLog> {
  const { data } = await db.from('sync_logs').insert({ job, provider, status: 'running' }).select('id').single();
  const id = (data as { id: number } | null)?.id ?? null;
  return {
    id,
    async finish(status, fields = {}) {
      if (id == null) return;
      await db.from('sync_logs').update({ status, finished_at: new Date().toISOString(), ...fields }).eq('id', id);
    },
  };
}

export async function getConfig<T>(db: SupabaseClient, key: string, fallback: T): Promise<T> {
  const { data } = await db.from('app_config').select('value').eq('key', key).maybeSingle();
  return (data?.value as T) ?? fallback;
}
