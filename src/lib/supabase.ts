import { createClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const key = (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? import.meta.env.VITE_SUPABASE_ANON_KEY) as string | undefined;

export const supabaseConfigured = !!url && !!key;

// A chave publicável (anon) é segura no navegador: o acesso aos dados é controlado por RLS.
// Nunca coloque a chave service_role no frontend.
export const supabase = createClient(url ?? 'http://localhost:54321', key ?? 'missing-key', {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
    flowType: 'pkce',
    storageKey: 'ic-auth',
  },
  global: { headers: { 'x-client-info': 'investcontrol-pwa' } },
});

// VITE_FUNCTIONS_URL permite apontar as Edge Functions para outro endereço (ex.: testes locais).
export const functionsUrl = (import.meta.env.VITE_FUNCTIONS_URL as string | undefined) ?? `${url ?? ''}/functions/v1`;
