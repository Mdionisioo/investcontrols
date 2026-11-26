import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2.119.2';

export function env(name: string): string | undefined {
  const v = Deno.env.get(name);
  return v && v.trim() !== '' ? v.trim() : undefined;
}

function serviceKey(): string {
  const legacy = env('SUPABASE_SERVICE_ROLE_KEY');
  if (legacy) return legacy;
  const secrets = env('SUPABASE_SECRET_KEYS');
  if (secrets) {
    try {
      const parsed = JSON.parse(secrets) as Record<string, string>;
      const first = parsed.default ?? Object.values(parsed)[0];
      if (first) return first;
    } catch { /* ignora */ }
  }
  throw new Error('Chave de serviço do Supabase indisponível no ambiente da função.');
}

let admin: SupabaseClient | null = null;
export function adminClient(): SupabaseClient {
  if (!admin) {
    admin = createClient(env('SUPABASE_URL')!, serviceKey(), {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }
  return admin;
}

export type { SupabaseClient };
