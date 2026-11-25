// Verificação ao vivo dos provedores (requer acesso à internet). Executado pelo Deno:
//   npm run test:providers
import { fetchBrapiQuotes, searchBrapi } from '../supabase/functions/_shared/providers/brapi.ts';
import { fetchCoinGeckoQuotes } from '../supabase/functions/_shared/providers/coingecko.ts';
import { fetchSgs } from '../supabase/functions/_shared/providers/bcb.ts';
import { fetchTreasuryRecent } from '../supabase/functions/_shared/providers/tesouro.ts';
import { addDays, todayISO } from '../supabase/functions/_shared/domain/dates.ts';

let failed = 0;
const ok = (name: string, cond: boolean, detail: string) => { if (!cond) failed++; console.log(`${cond ? '✔' : '✘'} ${name} — ${detail}`); };

const b = await fetchBrapiQuotes([{ symbol: 'PETR4', kind: 'stock' }], { token: Deno.env.get('BRAPI_TOKEN'), history: '5d' });
ok('brapi: cotação PETR4', (b.quotes[0]?.price ?? 0) > 0, `R$ ${b.quotes[0]?.price} (${b.quotes[0]?.quote_time}), histórico ${b.quotes[0]?.history?.length ?? 0} dias`);
const s = await searchBrapi('MXRF11');
ok('brapi: busca/classificação', s.some((c) => c.ticker === 'MXRF11' && c.kind === 'fii'), s.map((c) => `${c.ticker}:${c.kind}`).join(', '));
const c = await fetchCoinGeckoQuotes(['bitcoin', 'measurable-data-token'], { apiKey: Deno.env.get('COINGECKO_API_KEY') });
ok('CoinGecko: BTC e MDT em BRL', c.quotes.length === 2 || !!c.rateLimited, c.rateLimited ? 'limite atingido (429) — tente novamente em 1 min' : c.quotes.map((q) => `${q.provider_id}=${q.price}`).join(', '));
const cdi = await fetchSgs('CDI', addDays(todayISO(), -10), todayISO());
ok('BCB: CDI diário', cdi.ok && cdi.points.length > 0, `${cdi.points.length} pontos; último ${JSON.stringify(cdi.points.at(-1))}`);
const t = await fetchTreasuryRecent(120_000);
ok('Tesouro Transparente: preços recentes', t.ok && t.rows.length > 0, `${t.rows.length} linhas; data-base ${t.rows[0]?.base_date}`);
Deno.exit(failed ? 1 : 0);
