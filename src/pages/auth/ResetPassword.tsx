import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '@/lib/supabase';
import { errorMessage } from '@/lib/errors';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/input';
import { Alert, Spinner } from '@/components/ui/misc';
import { AuthLayout } from './AuthLayout';
import { passwordProblems } from './Signup';

export default function ResetPassword() {
  const nav = useNavigate();
  const [ready, setReady] = useState(false);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    // o link do e-mail traz um código (PKCE) que o cliente troca por uma sessão de recuperação
    const url = new URL(window.location.href);
    const code = url.searchParams.get('code');
    (async () => {
      if (code) {
        const { error } = await supabase.auth.exchangeCodeForSession(code);
        if (error && !/already|used/i.test(error.message)) setError('Link inválido ou expirado. Solicite um novo.');
      }
      const { data } = await supabase.auth.getSession();
      if (!data.session) setError((e) => e ?? 'Link inválido ou expirado. Solicite um novo.');
      setReady(true);
    })();
  }, []);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const p = passwordProblems(password);
    if (p) return setError(p);
    if (password !== confirm) return setError('As senhas não conferem.');
    setLoading(true);
    const { error } = await supabase.auth.updateUser({ password });
    setLoading(false);
    if (error) return setError(errorMessage(error));
    nav('/', { replace: true });
  };

  return (
    <AuthLayout title="Definir nova senha">
      {!ready ? <div className="flex justify-center py-6"><Spinner /></div> : (
        <form onSubmit={submit} className="space-y-4">
          {error && <Alert tone="loss">{error}</Alert>}
          <Field label="Nova senha" hint="Mínimo de 8 caracteres, com letras e números.">{(id) => <Input id={id} type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />}</Field>
          <Field label="Confirme a nova senha">{(id) => <Input id={id} type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />}</Field>
          <Button type="submit" className="w-full" loading={loading}>Salvar nova senha</Button>
        </form>
      )}
    </AuthLayout>
  );
}
