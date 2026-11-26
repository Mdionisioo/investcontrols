import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { MailCheck } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { appPath, appUrl } from '@/lib/paths';
import { errorMessage } from '@/lib/errors';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/input';
import { Alert } from '@/components/ui/misc';
import { AuthLayout, GoogleButton, googleEnabled } from './AuthLayout';

export function passwordProblems(p: string): string | null {
  if (p.length < 8) return 'Use pelo menos 8 caracteres.';
  if (!/[a-zA-Z]/.test(p) || !/\d/.test(p)) return 'Use letras e números.';
  return null;
}

export default function Signup() {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const problem = passwordProblems(password);
    if (problem) { setError(problem); return; }
    if (password !== confirm) { setError('As senhas não conferem.'); return; }
    setLoading(true); setError(null);
    const { data, error } = await supabase.auth.signUp({
      email: email.trim(), password,
      options: { data: { full_name: name.trim() }, emailRedirectTo: appUrl('auth/callback') },
    });
    setLoading(false);
    if (error) { setError(errorMessage(error)); return; }
    if (data.session) window.location.href = appPath(); // confirmação de e-mail desativada no projeto
    else setSent(true);
  };

  if (sent) {
    return (
      <AuthLayout title="Confirme seu e-mail" footer={<Link to="/entrar" className="font-semibold text-brand-600 dark:text-brand-400">Voltar para o login</Link>}>
        <div className="flex flex-col items-center gap-3 text-center">
          <MailCheck className="h-10 w-10 text-brand-500" />
          <p className="text-sm text-fg">Enviamos um link de verificação para <strong>{email}</strong>.</p>
          <p className="text-xs text-muted">Abra o e-mail no mesmo dispositivo e toque no link para ativar sua conta. Verifique também a caixa de spam.</p>
        </div>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout title="Criar conta" subtitle="Seus dados ficam protegidos e isolados por usuário."
      footer={<>Já tem conta? <Link to="/entrar" className="font-semibold text-brand-600 dark:text-brand-400">Entrar</Link></>}>
      <form onSubmit={submit} className="space-y-4" noValidate>
        {error && <Alert tone="loss">{error}</Alert>}
        <Field label="Nome">{(id) => <Input id={id} autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} />}</Field>
        <Field label="E-mail">{(id) => <Input id={id} type="email" autoComplete="email" inputMode="email" required value={email} onChange={(e) => setEmail(e.target.value)} />}</Field>
        <Field label="Senha" hint="Mínimo de 8 caracteres, com letras e números.">{(id) => <Input id={id} type="password" autoComplete="new-password" required value={password} onChange={(e) => setPassword(e.target.value)} />}</Field>
        <Field label="Confirme a senha">{(id) => <Input id={id} type="password" autoComplete="new-password" required value={confirm} onChange={(e) => setConfirm(e.target.value)} />}</Field>
        <Button type="submit" className="w-full" loading={loading}>Criar conta</Button>
        {googleEnabled && <GoogleButton onClick={() => supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: appUrl('auth/callback') } })} />}
        <p className="text-center text-[11px] text-muted">O InvestControl é uma ferramenta de controle pessoal. Não é recomendação de investimento.</p>
      </form>
    </AuthLayout>
  );
}
