import { useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { supabase } from '@/lib/supabase';
import { appUrl } from '@/lib/paths';
import { errorMessage } from '@/lib/errors';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/input';
import { Alert } from '@/components/ui/misc';
import { AuthLayout, GoogleButton, googleEnabled } from './AuthLayout';

export default function Login() {
  const nav = useNavigate();
  const location = useLocation() as { state?: { from?: string } };
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resent, setResent] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setLoading(true); setError(null);
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    setLoading(false);
    if (error) { setError(errorMessage(error)); return; }
    const { data } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
    if (data?.nextLevel === 'aal2' && data.currentLevel !== 'aal2') nav('/mfa', { replace: true });
    else nav(location.state?.from ?? '/', { replace: true });
  };

  const resend = async () => {
    const { error } = await supabase.auth.resend({ type: 'signup', email: email.trim(), options: { emailRedirectTo: appUrl('auth/callback') } });
    if (error) setError(errorMessage(error)); else setResent(true);
  };

  const google = async () => {
    const { error } = await supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: appUrl('auth/callback') } });
    if (error) setError(errorMessage(error));
  };

  return (
    <AuthLayout title="Entrar no InvestControl" subtitle="Acompanhe sua carteira, dividendos e aportes."
      footer={<>Ainda não tem conta? <Link to="/cadastro" className="font-semibold text-brand-600 dark:text-brand-400">Criar conta</Link></>}>
      <form onSubmit={submit} className="space-y-4" noValidate>
        {error && <Alert tone="loss">{error}{/confirme seu e-mail/i.test(error) && !resent && <button type="button" onClick={resend} className="ml-1 font-semibold underline">Reenviar e-mail</button>}</Alert>}
        {resent && <Alert tone="gain">E-mail de confirmação reenviado.</Alert>}
        <Field label="E-mail">{(id) => <Input id={id} type="email" autoComplete="email" inputMode="email" required value={email} onChange={(e) => setEmail(e.target.value)} />}</Field>
        <Field label="Senha">{(id) => <Input id={id} type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />}</Field>
        <div className="flex justify-end"><Link to="/esqueci-senha" className="text-xs font-semibold text-brand-600 dark:text-brand-400">Esqueci minha senha</Link></div>
        <Button type="submit" className="w-full" loading={loading}>Entrar</Button>
        {googleEnabled && (<><div className="flex items-center gap-3 text-[11px] uppercase text-muted"><span className="h-px flex-1 bg-[var(--border)]" />ou<span className="h-px flex-1 bg-[var(--border)]" /></div><GoogleButton onClick={google} /></>)}
      </form>
    </AuthLayout>
  );
}
