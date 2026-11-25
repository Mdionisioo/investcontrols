import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '@/lib/supabase';
import { Spinner } from '@/components/ui/misc';
import { AuthLayout } from './AuthLayout';

/** Destino dos links de confirmação de e-mail e do login com Google (troca o código PKCE por sessão). */
export default function AuthCallback() {
  const nav = useNavigate();
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const url = new URL(window.location.href);
    const code = url.searchParams.get('code');
    const desc = url.searchParams.get('error_description');
    (async () => {
      if (desc) { setError(desc); return; }
      if (code) {
        const { error } = await supabase.auth.exchangeCodeForSession(code);
        if (error && !/already|used/i.test(error.message)) { setError('Link inválido ou expirado.'); return; }
      }
      const { data } = await supabase.auth.getSession();
      nav(data.session ? '/' : '/entrar', { replace: true });
    })();
  }, [nav]);
  return (
    <AuthLayout title={error ? 'Não foi possível confirmar' : 'Confirmando acesso…'}>
      {error ? <p className="text-sm text-loss">{error}</p> : <div className="flex justify-center py-4"><Spinner /></div>}
    </AuthLayout>
  );
}
