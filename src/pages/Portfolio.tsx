import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowDownUp, Ban, Plus, Search, Star, WalletCards } from 'lucide-react';
import { toast } from 'sonner';
import { usePortfolioModel } from '@/data/model';
import { useBrokers, useSaveUserAsset } from '@/data/queries';
import { usePrefs } from '@/state/PrefsProvider';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/input';
import { Alert, Badge, EmptyState, Skeleton } from '@/components/ui/misc';
import { AssetLogo, KIND_LABEL, Money, PageHeader, Pct, QuoteBadge } from '@/components/common';
import { formatDateTime, formatPrice, formatQty } from '@/lib/format';
import { errorMessage } from '@/lib/errors';
import { cn } from '@/lib/utils';
import type { Holding } from '@domain/valuation.ts';

type SortKey = 'value' | 'ticker' | 'day' | 'return' | 'weight' | 'dividends';

export default function PortfolioPage() {
  const { model, loading, data } = usePortfolioModel();
  const brokers = useBrokers();
  const saveUA = useSaveUserAsset();
  const { hideValues } = usePrefs();
  const [q, setQ] = useState('');
  const [cat, setCat] = useState<string>('all');
  const [sort, setSort] = useState<SortKey>('value');
  const [onlyFav, setOnlyFav] = useState(false);

  const ua = useMemo(() => new Map(data.userAssets.map((u) => [u.asset_id, u])), [data.userAssets]);
  const brokerNames = useMemo(() => {
    const names = new Map((brokers.data ?? []).map((b) => [b.id, b.name]));
    const out = new Map<string, Set<string>>();
    for (const t of data.transactions) {
      if (!t.asset_id || !t.broker_account_id) continue;
      const set = out.get(t.asset_id) ?? new Set();
      set.add(names.get(t.broker_account_id) ?? '');
      if (t.to_broker_account_id) set.add(names.get(t.to_broker_account_id) ?? '');
      out.set(t.asset_id, set);
    }
    return out;
  }, [brokers.data, data.transactions]);

  const classOf = useMemo(() => {
    const m = new Map<string, { name: string; pctInClass: number; target: number | null }>();
    for (const c of model?.allocation.classes ?? []) for (const h of c.holdings) m.set(h.asset_id, { name: c.name, pctInClass: h.pct_in_class, target: h.target_pct_in_class });
    return m;
  }, [model]);

  const rows = useMemo(() => {
    if (!model) return [];
    const t = q.trim().toLowerCase();
    const list = model.holdings.filter((h) =>
      (!t || h.asset.ticker.toLowerCase().includes(t) || h.asset.name.toLowerCase().includes(t)) &&
      (cat === 'all' || h.category_id === cat) && (!onlyFav || ua.get(h.asset.id)?.favorite));
    const val = (h: Holding): number => {
      switch (sort) {
        case 'ticker': return 0;
        case 'day': return h.day_change_pct ?? -Infinity;
        case 'return': return h.unrealized_pct ?? -Infinity;
        case 'weight': return h.weight_total ?? -Infinity;
        case 'dividends': return h.dividends_total;
        default: return h.market_value ?? -Infinity;
      }
    };
    return [...list].sort((a, b) => {
      const fa = ua.get(a.asset.id)?.favorite ? 1 : 0;
      const fb = ua.get(b.asset.id)?.favorite ? 1 : 0;
      if (fa !== fb) return fb - fa;
      return sort === 'ticker' ? a.asset.ticker.localeCompare(b.asset.ticker) : val(b) - val(a);
    });
  }, [model, q, cat, sort, onlyFav, ua]);

  const toggleFav = async (assetId: string) => {
    try {
      await saveUA.mutateAsync({ asset_id: assetId, favorite: !ua.get(assetId)?.favorite, category_id: ua.get(assetId)?.category_id ?? model?.byAsset.get(assetId)?.category_id ?? null });
    } catch (e) { toast.error(errorMessage(e)); }
  };

  if (loading || !model) return <div className="space-y-3"><Skeleton className="h-10" /><Skeleton className="h-64" /></div>;

  const categoriesInUse = data.categories.filter((c) => model.holdings.some((h) => h.category_id === c.id));

  return (
    <div>
      <PageHeader title="Carteira" subtitle={`${model.holdings.length} ativo(s) · valor investido avaliado de ${hideValues ? '•••' : model.investments.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}`}
        actions={<Button asChild size="sm"><Link to="/movimentacoes?nova=1"><Plus className="h-4 w-4" />Movimentação</Link></Button>} />

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="relative min-w-[180px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar ativo" className="pl-9" aria-label="Buscar ativo" />
        </div>
        <Select value={cat} onChange={(e) => setCat(e.target.value)} className="w-auto min-w-[150px]" aria-label="Filtrar por categoria">
          <option value="all">Todas as categorias</option>
          {categoriesInUse.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </Select>
        <Select value={sort} onChange={(e) => setSort(e.target.value as SortKey)} className="w-auto" aria-label="Ordenar">
          <option value="value">Maior valor</option><option value="weight">Participação</option><option value="return">Rentabilidade</option>
          <option value="day">Variação do dia</option><option value="dividends">Dividendos</option><option value="ticker">Ticker (A–Z)</option>
        </Select>
        <Button variant={onlyFav ? 'default' : 'outline'} size="icon" onClick={() => setOnlyFav((v) => !v)} aria-pressed={onlyFav} aria-label="Somente favoritos"><Star className="h-4 w-4" /></Button>
      </div>

      {model.unknownCostHoldings.length > 0 && <Alert tone="info" className="mb-3">Posições marcadas com “custo desconhecido” vieram de saldos iniciais sem histórico de compra. Edite o saldo inicial em Movimentações para informar o custo e habilitar o cálculo de lucro.</Alert>}

      {rows.length === 0 ? (
        <Card><EmptyState icon={<WalletCards className="h-5 w-5" />} title="Nenhum ativo encontrado" description={model.holdings.length ? 'Ajuste a busca ou os filtros.' : 'Registre uma compra ou importe sua planilha.'} /></Card>
      ) : (
        <>
          {/* Celular: cartões */}
          <div className="space-y-2 lg:hidden">
            {rows.map((h) => {
              const c = classOf.get(h.asset.id);
              return (
                <Card key={h.asset.id} className="p-3.5">
                  <div className="flex items-start justify-between gap-3">
                    <Link to={`/carteira/${h.asset.id}`} className="flex min-w-0 items-center gap-3">
                      <AssetLogo asset={h.asset} />
                      <span className="min-w-0">
                        <span className="flex items-center gap-1.5"><span className="font-semibold">{h.asset.ticker}</span>{ua.get(h.asset.id)?.blocked_for_contributions && <Ban className="h-3.5 w-3.5 text-warn" aria-label="Bloqueado para aportes" />}</span>
                        <span className="block truncate text-[11px] text-muted">{data.categories.find((x) => x.id === h.category_id)?.name ?? KIND_LABEL[h.asset.kind]}</span>
                      </span>
                    </Link>
                    <button onClick={() => toggleFav(h.asset.id)} className="p-1" aria-label={ua.get(h.asset.id)?.favorite ? 'Remover dos favoritos' : 'Favoritar'}>
                      <Star className={cn('h-4 w-4', ua.get(h.asset.id)?.favorite ? 'fill-amber-400 text-amber-400' : 'text-muted')} />
                    </button>
                  </div>
                  <Link to={`/carteira/${h.asset.id}`} className="mt-3 grid grid-cols-3 gap-2 text-xs">
                    <div><p className="text-muted">Posição</p><Money value={h.market_value} className="font-semibold" /></div>
                    <div><p className="text-muted">Hoje</p>{h.day_change != null ? <><Money value={h.day_change} colored signed /> <Pct value={h.day_change_pct} className="block text-[11px]" /></> : <span className="text-muted">—</span>}</div>
                    <div><p className="text-muted">Lucro</p>{h.unrealized != null ? <><Money value={h.unrealized} colored signed /><Pct value={h.unrealized_pct} className="block text-[11px]" /></> : <span className="text-[11px] text-muted">custo desconhecido</span>}</div>
                    <div><p className="text-muted">Qtd · PM</p><span className="tabular">{formatQty(h.position.quantity, 8, hideValues)} · {formatPrice(h.position.avg_price, 'BRL', hideValues)}</span></div>
                    <div><p className="text-muted">Cotação</p><span className="tabular">{formatPrice(h.price_brl)}</span></div>
                    <div><p className="text-muted">Carteira · meta</p><span className="tabular">{h.weight_total?.toFixed(1).replace('.', ',') ?? '—'}%{c?.target != null && ` · ${c.target}%`}</span></div>
                  </Link>
                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    <QuoteBadge health={h.health} quote={h.quote} />
                    {h.value_source === 'manual' && <Badge tone="warn">valor manual</Badge>}
                    {h.value_source === 'curve' && <Badge tone="info">curva contratada</Badge>}
                    {h.position.unknown_cost_quantity > 0 && <Badge>custo desconhecido</Badge>}
                  </div>
                </Card>
              );
            })}
          </div>

          {/* Computador: tabela */}
          <Card className="hidden overflow-x-auto lg:block">
            <table className="w-full min-w-[1020px] text-sm">
              <thead className="border-b border-app text-left text-[11px] uppercase tracking-wide text-muted [&_th]:whitespace-nowrap">
                <tr>
                  <th className="px-4 py-3"><span className="inline-flex items-center gap-1"><ArrowDownUp className="h-3 w-3" />Ativo</span></th>
                  <th className="px-2 py-3 text-right">Qtd</th><th className="px-2 py-3 text-right">Preço médio</th><th className="px-2 py-3 text-right">Cotação</th>
                  <th className="px-2 py-3 text-right">Investido</th><th className="px-2 py-3 text-right">Posição</th><th className="px-2 py-3 text-right">Dia</th>
                  <th className="px-2 py-3 text-right">Lucro</th><th className="px-2 py-3 text-right">Proventos</th><th className="px-2 py-3 text-right" title="% da carteira / % na categoria / meta na categoria">Cart. · cat. · meta</th>
                  <th className="px-3 py-3">Fonte</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {rows.map((h) => {
                  const c = classOf.get(h.asset.id);
                  return (
                    <tr key={h.asset.id} className="hover:bg-muted/50">
                      <td className="px-4 py-2.5">
                        <div className="flex items-center gap-3">
                          <button onClick={() => toggleFav(h.asset.id)} aria-label="Favoritar"><Star className={cn('h-4 w-4', ua.get(h.asset.id)?.favorite ? 'fill-amber-400 text-amber-400' : 'text-muted/60')} /></button>
                          <AssetLogo asset={h.asset} size={32} />
                          <Link to={`/carteira/${h.asset.id}`} className="min-w-0">
                            <span className="block font-semibold">{h.asset.ticker}</span>
                            <span className="block max-w-[180px] truncate text-[11px] text-muted">{data.categories.find((x) => x.id === h.category_id)?.name} {h.asset.segment ? `· ${h.asset.segment}` : ''}</span>
                          </Link>
                        </div>
                      </td>
                      <td className="tabular px-2 text-right">{formatQty(h.position.quantity, 8, hideValues)}</td>
                      <td className="tabular px-2 text-right">{h.position.avg_price != null ? formatPrice(h.position.avg_price, 'BRL', hideValues) : <span className="text-muted">—</span>}</td>
                      <td className="tabular px-2 text-right">{formatPrice(h.price_brl)}</td>
                      <td className="px-2 text-right">{h.cost_basis != null ? <Money value={h.cost_basis} /> : <span className="text-[11px] text-muted">desconhecido</span>}</td>
                      <td className="px-2 text-right font-semibold"><Money value={h.market_value} /></td>
                      <td className="px-2 text-right">{h.day_change != null ? <><Money value={h.day_change} colored signed className="block" /><Pct value={h.day_change_pct} className="text-[11px]" /></> : '—'}</td>
                      <td className="px-2 text-right">{h.unrealized != null ? <><Money value={h.unrealized} colored signed className="block" /><Pct value={h.unrealized_pct} className="text-[11px]" /></> : '—'}</td>
                      <td className="px-2 text-right"><Money value={h.dividends_total} /></td>
                      <td className="tabular whitespace-nowrap px-2 text-right text-xs">{h.weight_total?.toFixed(1).replace('.', ',') ?? '—'}% · {c?.pctInClass.toFixed(0) ?? '—'}% · {c?.target != null ? `${c.target}%` : '—'}</td>
                      <td className="px-3 py-2.5" title={[h.quote?.quote_time ? `Cotação de ${formatDateTime(h.quote.quote_time)}` : '', brokerNames.get(h.asset.id)?.size ? `Corretora: ${[...brokerNames.get(h.asset.id)!].filter(Boolean).join(', ')}` : ''].filter(Boolean).join(' · ')}>
                        {h.value_source === 'quote' ? <QuoteBadge health={h.health} quote={h.quote} compact /> : <Badge tone={h.value_source === 'manual' ? 'warn' : h.value_source === 'curve' ? 'info' : 'loss'}>{h.value_source === 'manual' ? 'manual' : h.value_source === 'curve' ? 'curva' : 'sem preço'}</Badge>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </Card>
        </>
      )}
      <p className="mt-3 text-[11px] text-muted">Cotações da B3 via brapi.dev (com atraso conforme o plano), criptomoedas via CoinGecko, títulos públicos via Tesouro Transparente. Passe o cursor/toque no selo para ver fonte e horário.</p>
    </div>
  );
}
