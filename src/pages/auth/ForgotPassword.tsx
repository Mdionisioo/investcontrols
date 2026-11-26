import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '@/lib/supabase';
import { appUrl } from '@/lib/paths';
import { errorMessage } from '@/lib/errors';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/input';
import { Alert } from '@/components/ui/misc';
import { AuthLayout } from './AuthLayout';

export default function ForgotPassword() {
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState<{ tone: 'gain' | 'loss'; text: string } | null>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setLoading(true);
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: appUrl('redefinir-senha') });
    setLoading(false);
    setMsg(error ? { tone: 'loss', text: errorMessage(error) } : { tone: 'gain', text: 'Se houver uma conta com este e-mail, você receberá um link para redefinir a senha.' });
  };
  return (
    <AuthLayout title="Recuperar senha" subtitle="Enviaremos um link de redefinição para o seu e-mail."
      footer={<Link to="/entrar" className="font-semibold text-brand-600 dark:text-brand-400">Voltar para o login</Link>}>
      <form onSubmit={submit} className="space-y-4">
        {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}
        <Field label="E-mail">{(id) => <Input id={id} type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />}</Field>
        <Button type="submit" className="w-full" loading={loading}>Enviar link</Button>
      </form>
    </AuthLayout>
  );
}
