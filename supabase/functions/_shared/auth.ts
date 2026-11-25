import { adminClient, env } from './supabase.ts';

/** Compara em tempo constante. */
function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** Chamadas do agendador (pg_cron) trazem o cabeçalho x-cron-secret. */
export function isCronRequest(req: Request): boolean {
  const expected = env('CRON_SECRET');
  const got = req.headers.get('x-cron-secret');
  return !!expected && !!got && safeEqual(got, expected);
}

/** Valida o JWT do usuário e retorna o id. Lança erro 401 se inválido. */
export async function requireUser(req: Request): Promise<{ id: string; email?: string }> {
  const header = req.headers.get('authorization') ?? '';
  const token = header.replace(/^Bearer\s+/i, '');
  if (!token) throw new HttpError(401, 'Não autenticado.');
  const { data, error } = await adminClient().auth.getUser(token);
  if (error || !data.user) throw new HttpError(401, 'Sessão inválida ou expirada.');
  return { id: data.user.id, email: data.user.email ?? undefined };
}

export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}
