import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '@/lib/supabase';
import { errorMessage } from '@/lib/errors';
import { useAuth } from '@/state/AuthProvider';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/input';
import { Alert } from '@/components/ui/misc';
import { AuthLayout } from './AuthLayout';

export default function MfaChallenge() {
  const nav = useNavigate();
  const { refreshAal, signOut, session } = useAuth();
  const [factorId, setFactorId] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!session) { nav('/entrar', { replace: true }); return; }
    supabase.auth.mfa.listFactors().then(({ data }) => {
      const f = data?.totp.find((x) => x.status === 'verified');
      if (f) setFactorId(f.id); else nav('/', { replace: true });
    });
  }, [nav, session]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!factorId) return;
    setLoading(true); setError(null);
    const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId, code: code.trim() });
    setLoading(false);
    if (error) return setError(errorMessage(error));
    await refreshAal();
    nav('/', { replace: true });
  };

  return (
    <AuthLayout title="Verificação em duas etapas" subtitle="Digite o código de 6 dígitos do seu aplicativo autenticador."
      footer={<button className="font-semibold text-brand-600 dark:text-brand-400" onClick={() => void signOut().then(() => nav('/entrar'))}>Sair</button>}>
      <form onSubmit={submit} className="space-y-4">
        {error && <Alert tone="loss">{error}</Alert>}
        <Field label="Código">{(id) => <Input id={id} inputMode="numeric" autoComplete="one-time-code" maxLength={6} pattern="\d{6}" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} className="text-center text-lg tracking-[0.5em]" />}</Field>
        <Button type="submit" className="w-full" loading={loading} disabled={code.length !== 6}>Verificar</Button>
      </form>
    </AuthLayout>
  );
}
