// Exclusão definitiva da conta (requer confirmação explícita). Todos os dados privados
// são removidos em cascata a partir de auth.users.
import { adminClient } from '../_shared/supabase.ts';
import { HttpError, requireUser } from '../_shared/auth.ts';
import { json, preflight } from '../_shared/cors.ts';

Deno.serve(async (req) => {
  const pre = preflight(req); if (pre) return pre;
  try {
    if (req.method !== 'POST') throw new HttpError(405, 'Método não permitido.');
    const user = await requireUser(req);
    const body = await req.json().catch(() => ({})) as { confirm?: string };
    if (body.confirm !== 'EXCLUIR') throw new HttpError(400, 'Digite EXCLUIR para confirmar.');
    const db = adminClient();
    // As carteiras são removidas primeiro (cascata: movimentações, proventos, renda fixa, metas…),
    // pois movimentações referenciam ativos privados com ON DELETE RESTRICT.
    const { error: pErr } = await db.from('portfolios').delete().eq('user_id', user.id);
    if (pErr) throw new HttpError(500, `Falha ao excluir carteiras: ${pErr.message}`);
    const { error } = await db.auth.admin.deleteUser(user.id);
    if (error) throw new HttpError(500, `Falha ao excluir a conta: ${error.message}`);
    return json(req, { deleted: true });
  } catch (e) {
    const status = e instanceof HttpError ? e.status : 500;
    return json(req, { error: (e as Error).message }, status);
  }
});
