// Busca e cadastro de ativos públicos no catálogo (validados na fonte de dados).
//  GET  ?q=PETR&scope=all|b3|crypto|treasury|international
//  POST { register: [{ provider, provider_id }] }  -> cria/retorna ativos públicos
import { adminClient, env } from '../_shared/supabase.ts';
import { HttpError, requireUser } from '../_shared/auth.ts';
import { json, preflight } from '../_shared/cors.ts';
import { searchBrapi } from '../_shared/providers/brapi.ts';
import { COINGECKO_ALIASES, fetchCoinGeckoQuotes, searchCoinGecko } from '../_shared/providers/coingecko.ts';
import { searchFinnhub } from '../_shared/providers/finnhub.ts';
import type { SearchCandidate } from '../_shared/providers/types.ts';

const cg = () => ({ apiKey: env('COINGECKO_API_KEY'), pro: env('COINGECKO_PLAN') === 'pro' });

Deno.serve(async (req) => {
  const pre = preflight(req); if (pre) return pre;
  try {
    await requireUser(req);
    const db = adminClient();
    if (req.method === 'GET') {
      const url = new URL(req.url);
      const q = (url.searchParams.get('q') ?? '').trim();
      const scope = url.searchParams.get('scope') ?? 'all';
      if (q.length < 2 || q.length > 40) throw new HttpError(400, 'Informe de 2 a 40 caracteres.');
      const tasks: Promise<SearchCandidate[]>[] = [];
      if (scope === 'all' || scope === 'b3') tasks.push(searchBrapi(q.toUpperCase(), env('BRAPI_TOKEN')));
      if (scope === 'all' || scope === 'crypto') tasks.push(searchCoinGecko(q, cg()));
      if (scope === 'all' || scope === 'international') tasks.push(searchFinnhub(q, env('FINNHUB_API_KEY')));
      if (scope === 'all' || scope === 'treasury') {
        tasks.push((async () => {
          const { data } = await db.from('assets').select('provider_id, ticker, name').eq('provider', 'tesouro').is('owner_id', null)
            .ilike('name', `%${q.replace(/[%_]/g, '')}%`).order('maturity_date').limit(15);
          return (data ?? []).map((a: { provider_id: string; ticker: string; name: string }) => ({
            provider: 'tesouro' as const, provider_id: a.provider_id, ticker: a.ticker, name: a.name, kind: 'treasury' as const, currency: 'BRL',
          }));
        })());
      }
      const settled = await Promise.allSettled(tasks);
      const candidates = settled.flatMap((s) => (s.status === 'fulfilled' ? s.value : []));
      return json(req, { candidates, partial: settled.some((s) => s.status === 'rejected') });
    }

    if (req.method === 'POST') {
      const body = await req.json().catch(() => ({})) as { register?: { provider: string; provider_id: string }[]; resolve_crypto_names?: string[] };
      // Resolução de nomes da planilha para ids da CoinGecko (sem cadastrar)
      if (body.resolve_crypto_names) {
        const out: Record<string, SearchCandidate | null> = {};
        for (const raw of body.resolve_crypto_names.slice(0, 30)) {
          const name = raw.trim().toUpperCase();
          const alias = COINGECKO_ALIASES[name];
          if (alias) { out[raw] = { provider: 'coingecko', provider_id: alias, ticker: name, name: raw, kind: 'crypto' }; continue; }
          const found = await searchCoinGecko(raw, cg());
          out[raw] = found[0] ?? null;
        }
        return json(req, { resolved: out });
      }
      const items = (body.register ?? []).slice(0, 40);
      if (!items.length) throw new HttpError(400, 'Nada para cadastrar.');
      const results: Record<string, unknown>[] = [];
      const errors: string[] = [];
      // CoinGecko: valida em lote
      const cgIds = items.filter((i) => i.provider === 'coingecko').map((i) => i.provider_id);
      const cgData = cgIds.length ? await fetchCoinGeckoQuotes(cgIds, cg()) : null;
      for (const item of items) {
        const { data: existing } = await db.from('assets').select('*').eq('provider', item.provider).eq('provider_id', item.provider_id).is('owner_id', null).maybeSingle();
        if (existing) { results.push(existing); continue; }
        let row: Record<string, unknown> | null = null;
        if (item.provider === 'brapi') {
          const symbol = item.provider_id.toUpperCase();
          if (!/^[A-Z0-9^.]{2,12}$/.test(symbol)) { errors.push(`${item.provider_id}: ticker inválido.`); continue; }
          const found = (await searchBrapi(symbol, env('BRAPI_TOKEN'))).find((c) => c.provider_id.toUpperCase() === symbol);
          if (!found) { errors.push(`${symbol}: não encontrado na B3 (brapi).`); continue; }
          row = { ticker: found.ticker, name: found.name, kind: found.kind, provider: 'brapi', provider_id: found.provider_id, currency: 'BRL',
            logo_url: found.logo_url, sector: found.sector, segment: found.segment, min_lot: 1, quantity_decimals: 0 };
        } else if (item.provider === 'coingecko') {
          const q = cgData?.quotes.find((x) => x.provider_id === item.provider_id);
          if (!q) {
            const err = cgData?.errors.find((x) => x.provider_id === item.provider_id)?.error ?? 'não encontrada';
            errors.push(`${item.provider_id}: ${err}`); continue;
          }
          row = { ticker: String(q.indicators.symbol ?? item.provider_id).toUpperCase(), name: q.meta?.name ?? item.provider_id, kind: 'crypto',
            provider: 'coingecko', provider_id: item.provider_id, currency: 'BRL', logo_url: q.meta?.logo_url ?? null,
            min_lot: 0.00000001, quantity_decimals: 8 };
        } else if (item.provider === 'finnhub') {
          const symbol = item.provider_id.toUpperCase();
          if (!/^[A-Z0-9.\-]{1,12}$/.test(symbol)) { errors.push(`${symbol}: inválido.`); continue; }
          if (!env('FINNHUB_API_KEY')) { errors.push(`${symbol}: configure FINNHUB_API_KEY para ativos internacionais.`); continue; }
          const found = (await searchFinnhub(symbol, env('FINNHUB_API_KEY'))).find((c) => c.provider_id === symbol);
          if (!found) { errors.push(`${symbol}: não encontrado.`); continue; }
          row = { ticker: symbol, name: found.name, kind: 'international', provider: 'finnhub', provider_id: symbol, currency: 'USD', min_lot: 1, quantity_decimals: 4 };
        } else {
          errors.push(`${item.provider_id}: provedor não suportado para cadastro.`);
          continue;
        }
        const { data: ins, error } = await db.from('assets').insert(row).select('*').single();
        if (error) {
          const { data: again } = await db.from('assets').select('*').eq('provider', item.provider).eq('provider_id', String(row.provider_id)).is('owner_id', null).maybeSingle();
          if (again) results.push(again); else errors.push(`${item.provider_id}: ${error.message}`);
        } else results.push(ins);
      }
      return json(req, { assets: results, errors });
    }
    throw new HttpError(405, 'Método não permitido.');
  } catch (e) {
    const status = e instanceof HttpError ? e.status : 500;
    return json(req, { error: (e as Error).message }, status);
  }
});
