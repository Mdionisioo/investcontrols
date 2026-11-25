// Traduz erros do Supabase/Auth/PostgREST para mensagens claras em português.
export function errorMessage(e: unknown): string {
  if (!e) return 'Erro desconhecido.';
  const err = e as { message?: string; code?: string; status?: number; details?: string; hint?: string };
  const msg = err.message ?? String(e);
  const map: [RegExp, string][] = [
    [/Invalid login credentials/i, 'E-mail ou senha incorretos.'],
    [/Email not confirmed/i, 'Confirme seu e-mail antes de entrar (verifique a caixa de entrada).'],
    [/User already registered/i, 'Já existe uma conta com este e-mail.'],
    [/Password should be at least/i, 'A senha deve ter pelo menos 8 caracteres, com letras e números.'],
    [/Password should contain/i, 'A senha deve conter letras e números.'],
    [/rate limit|Too many requests|over_email_send_rate_limit/i, 'Muitas tentativas em pouco tempo. Aguarde e tente novamente.'],
    [/Failed to fetch|NetworkError|Load failed/i, 'Sem conexão com o servidor. Verifique sua internet.'],
    [/JWT expired|invalid JWT|session.*expired/i, 'Sua sessão expirou. Entre novamente.'],
    [/duplicate key value.*dividend_receipts/i, 'Este provento já foi registrado (possível duplicidade).'],
    [/duplicate key value/i, 'Registro duplicado.'],
    [/violates row-level security|permission denied/i, 'Acesso negado a este registro.'],
    [/Invalid TOTP code|invalid.*code/i, 'Código de verificação inválido.'],
    [/New password should be different/i, 'A nova senha deve ser diferente da atual.'],
  ];
  for (const [re, pt] of map) if (re.test(msg)) return pt;
  return msg;
}
