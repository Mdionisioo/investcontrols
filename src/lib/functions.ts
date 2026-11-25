import { supabase, functionsUrl } from './supabase';

/** Chama uma Edge Function autenticada com o JWT do usuário (nunca com chaves privadas). */
export async function callFunction<T>(name: string, init: { method?: 'GET' | 'POST'; body?: unknown; query?: Record<string, string> } = {}): Promise<T> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error('Sessão expirada. Entre novamente.');
  const qs = init.query ? `?${new URLSearchParams(init.query)}` : '';
  const res = await fetch(`${functionsUrl}/${name}${qs}`, {
    method: init.method ?? (init.body ? 'POST' : 'GET'),
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      apikey: (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? import.meta.env.VITE_SUPABASE_ANON_KEY) as string,
    },
    body: init.body ? JSON.stringify(init.body) : undefined,
  });
  const text = await res.text();
  let json: unknown = null;
  try { json = text ? JSON.parse(text) : null; } catch { /* resposta não-JSON */ }
  if (!res.ok) {
    const msg = (json as { error?: string } | null)?.error ?? `Falha (${res.status}) ao chamar ${name}.`;
    throw new Error(msg);
  }
  return json as T;
}
