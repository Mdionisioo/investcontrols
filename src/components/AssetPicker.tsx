// Seleção de ativo: busca no catálogo local e, se necessário, na fonte de dados (brapi, CoinGecko,
// Tesouro, Finnhub) — o cadastro no catálogo público é feito pelo servidor após validação na fonte.
import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Globe, Loader2, Search } from 'lucide-react';
import { toast } from 'sonner';
import { useAssetSearchLocal } from '@/data/queries';
import type { Asset } from '@/data/types';
import { callFunction } from '@/lib/functions';
import { errorMessage } from '@/lib/errors';
import { Input } from './ui/input';
import { Button } from './ui/button';
import { AssetLogo, KIND_LABEL } from './common';
import { Badge } from './ui/misc';

interface Candidate { provider: string; provider_id: string; ticker: string; name: string; kind: string; logo_url?: string | null }

export function AssetPicker({ value, onChange, placeholder = 'Digite o ticker ou nome (ex.: PETR4, MXRF11, Bitcoin)' }: {
  value: Asset | null; onChange: (a: Asset | null) => void; placeholder?: string;
}) {
  const qc = useQueryClient();
  const [term, setTerm] = useState('');
  const local = useAssetSearchLocal(term);
  const [remote, setRemote] = useState<Candidate[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [registering, setRegistering] = useState<string | null>(null);

  if (value) {
    return (
      <div className="flex items-center justify-between gap-2 rounded-xl border border-app bg-elevated px-3 py-2">
        <span className="flex min-w-0 items-center gap-2.5"><AssetLogo asset={value} size={30} /><span className="min-w-0"><span className="block text-sm font-semibold">{value.ticker}</span><span className="block truncate text-[11px] text-muted">{value.name}</span></span></span>
        <Button type="button" variant="ghost" size="sm" onClick={() => { onChange(null); setRemote(null); }}>Trocar</Button>
      </div>
    );
  }

  const searchRemote = async () => {
    setSearching(true);
    try {
      const r = await callFunction<{ candidates: Candidate[] }>('asset-search', { query: { q: term.trim(), scope: 'all' } });
      setRemote(r.candidates);
      if (!r.candidates.length) toast.info('Nenhum ativo encontrado nas fontes de dados.');
    } catch (e) { toast.error(errorMessage(e)); } finally { setSearching(false); }
  };

  const register = async (c: Candidate) => {
    setRegistering(c.provider_id);
    try {
      const r = await callFunction<{ assets: Asset[]; errors: string[] }>('asset-search', { method: 'POST', body: { register: [{ provider: c.provider, provider_id: c.provider_id }] } });
      if (r.assets[0]) { onChange(r.assets[0]); void qc.invalidateQueries({ queryKey: ['asset-local-search'] }); }
      else toast.error(r.errors[0] ?? 'Não foi possível cadastrar o ativo.');
    } catch (e) { toast.error(errorMessage(e)); } finally { setRegistering(null); }
  };

  const localList = local.data ?? [];
  return (
    <div className="space-y-2">
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
        <Input value={term} onChange={(e) => { setTerm(e.target.value); setRemote(null); }} placeholder={placeholder} className="pl-9" autoComplete="off" aria-label="Buscar ativo"
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); if (term.trim().length >= 2) void searchRemote(); } }} />
      </div>
      {term.trim().length >= 2 && (
        <div className="max-h-64 overflow-y-auto rounded-xl border border-app">
          {local.isLoading && <p className="p-3 text-xs text-muted">Buscando…</p>}
          {localList.map((a) => (
            <button type="button" key={a.id} onClick={() => onChange(a)} className="flex w-full items-center gap-2.5 px-3 py-2 text-left hover:bg-muted">
              <AssetLogo asset={a} size={28} /><span className="min-w-0 flex-1"><span className="block text-sm font-semibold">{a.ticker}</span><span className="block truncate text-[11px] text-muted">{a.name}</span></span><Badge>{KIND_LABEL[a.kind]}</Badge>
            </button>
          ))}
          {remote?.map((c) => (
            <button type="button" key={`${c.provider}:${c.provider_id}`} disabled={!!registering} onClick={() => register(c)} className="flex w-full items-center gap-2.5 px-3 py-2 text-left hover:bg-muted disabled:opacity-60">
              <AssetLogo asset={{ ticker: c.ticker, logo_url: c.logo_url ?? null, kind: c.kind as Asset['kind'] }} size={28} />
              <span className="min-w-0 flex-1"><span className="block text-sm font-semibold">{c.ticker}</span><span className="block truncate text-[11px] text-muted">{c.name} · {c.provider}</span></span>
              {registering === c.provider_id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Badge tone="brand">{KIND_LABEL[c.kind] ?? c.kind}</Badge>}
            </button>
          ))}
          {!remote && (
            <button type="button" onClick={searchRemote} disabled={searching} className="flex w-full items-center gap-2 px-3 py-2.5 text-left text-xs font-semibold text-brand-700 hover:bg-muted dark:text-brand-300">
              {searching ? <Loader2 className="h-4 w-4 animate-spin" /> : <Globe className="h-4 w-4" />}Buscar “{term.trim()}” na B3, CoinGecko, Tesouro e mercado internacional
            </button>
          )}
        </div>
      )}
    </div>
  );
}
