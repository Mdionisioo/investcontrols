import { useMemo, useState } from 'react';
import { Bell, ChartLine, Eye, MoreVertical, Plus, ShoppingCart, Target, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { usePortfolioModel } from '@/data/model';
import { useAlerts, useAssets, useDeleteAlert, useDeleteWatch, usePriceHistory, useQuotes, useSaveAlert, useSaveWatch, useWatchlist } from '@/data/queries';
import type { Asset, WatchRow } from '@/data/types';
import { Card, CardBody } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Field, Input, Select, Textarea } from '@/components/ui/input';
import { Badge, EmptyState, Skeleton } from '@/components/ui/misc';
import { Dialog, useConfirm } from '@/components/ui/dialog';
import { Menu } from '@/components/ui/menu';
import { AssetLogo, KIND_LABEL, PageHeader, Pct, QuoteBadge } from '@/components/common';
import { AssetPicker } from '@/components/AssetPicker';
import { TransactionForm } from '@/components/TransactionForm';
import { TimeChart } from '@/components/charts/Charts';
import { formatNumber, formatPrice, parseBRNumber } from '@/lib/format';
import { errorMessage } from '@/lib/errors';
import { quoteHealth } from '@domain/quoteStatus.ts';
import { addMonths, todayISO } from '@domain/dates.ts';

function HistoryChart({ assetId }: { assetId: string }) {
  const h = usePriceHistory(assetId, addMonths(todayISO(), -3));
  const pts = (h.data ?? []).map((p) => ({ date: p.date, close: Number(p.close) }));
  return pts.length >= 2 ? <TimeChart data={pts} series={[{ key: 'close', name: 'Fechamento', color: '#0ea5e9' }]} height={160} /> : <p className="py-4 text-center text-xs text-muted">Sem histórico de preços ainda.</p>;
}

export default function Watchlist() {
  const watch = useWatchlist();
  const ids = useMemo(() => (watch.data ?? []).map((w) => w.asset_id), [watch.data]);
  const assets = useAssets(ids);
  const quotes = useQuotes(ids);
  const alerts = useAlerts();
  const saveWatch = useSaveWatch();
  const delWatch = useDeleteWatch();
  const saveAlert = useSaveAlert();
  const delAlert = useDeleteAlert();
  const confirm = useConfirm();
  const { model, data } = usePortfolioModel();
  const [adding, setAdding] = useState(false);
  const [pick, setPick] = useState<Asset | null>(null);
  const [editing, setEditing] = useState<WatchRow | null>(null);
  const [form, setForm] = useState({ target: '', notes: '', segment: '' });
  const [alertFor, setAlertFor] = useState<Asset | null>(null);
  const [alertForm, setAlertForm] = useState({ kind: 'price_below', threshold: '' });
  const [expanded, setExpanded] = useState<string | null>(null);
  const [buy, setBuy] = useState<Asset | null>(null);

  const add = async () => {
    if (!pick) return;
    try { await saveWatch.mutateAsync({ asset_id: pick.id }); toast.success(`${pick.ticker} adicionado à watchlist.`); setAdding(false); setPick(null); }
    catch (e) { toast.error(errorMessage(e)); }
  };
  const saveEdit = async () => {
    if (!editing) return;
    const target = parseBRNumber(form.target);
    try { await saveWatch.mutateAsync({ id: editing.id, target_price: target, notes: form.notes || null, user_segment: form.segment || null }); toast.success('Salvo.'); setEditing(null); }
    catch (e) { toast.error(errorMessage(e)); }
  };
  const createAlert = async () => {
    if (!alertFor) return;
    const v = parseBRNumber(alertForm.threshold);
    if (!v || v <= 0) { toast.error('Informe um preço válido.'); return; }
    try { await saveAlert.mutateAsync({ asset_id: alertFor.id, kind: alertForm.kind as 'price_below' | 'price_above', threshold: v, active: true }); toast.success('Alerta criado. Você será notificado quando a condição ocorrer.'); setAlertFor(null); }
    catch (e) { toast.error(errorMessage(e)); }
  };

  if (watch.isLoading) return <Skeleton className="h-96" />;
  const rows = watch.data ?? [];

  return (
    <div>
      <PageHeader title="Watchlist" subtitle="Acompanhe ativos sem comprá-los. Indicadores só aparecem quando fornecidos pela fonte."
        actions={<Button size="sm" onClick={() => setAdding(true)}><Plus className="h-4 w-4" />Adicionar</Button>} />
      {rows.length === 0 ? <Card><EmptyState icon={<Eye className="h-5 w-5" />} title="Watchlist vazia" description="Adicione ativos ou importe a aba Recomendações da sua planilha." /></Card> : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {rows.map((w) => {
            const a = assets.data?.get(w.asset_id);
            if (!a) return null;
            const q = quotes.data?.get(a.id) ?? null;
            const health = quoteHealth(q, a.kind);
            const ind = (q?.indicators ?? {}) as Record<string, number | null>;
            const price = q?.price != null ? Number(q.price) : null;
            const hit = w.target_price != null && price != null && price <= Number(w.target_price);
            const myAlerts = (alerts.data ?? []).filter((x) => x.asset_id === a.id);
            const held = model?.byAsset.get(a.id);
            return (
              <Card key={w.id}>
                <CardBody className="space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-3"><AssetLogo asset={a} /><div className="min-w-0"><p className="font-semibold">{a.ticker} {held && <Badge tone="brand">na carteira</Badge>}</p><p className="truncate text-[11px] text-muted">{a.name} · {KIND_LABEL[a.kind]}{(w.user_segment ?? a.segment) ? ` · ${w.user_segment ?? a.segment}` : ''}</p></div></div>
                    <Menu trigger={<button className="rounded-lg p-1.5 text-muted hover:bg-muted" aria-label="Ações"><MoreVertical className="h-4 w-4" /></button>} items={[
                      { label: 'Preço-alvo e notas', icon: <Target className="h-4 w-4" />, onSelect: () => { setEditing(w); setForm({ target: w.target_price != null ? String(w.target_price).replace('.', ',') : '', notes: w.notes ?? '', segment: w.user_segment ?? '' }); } },
                      { label: 'Criar alerta de preço', icon: <Bell className="h-4 w-4" />, onSelect: () => { setAlertFor(a); setAlertForm({ kind: 'price_below', threshold: '' }); } },
                      { label: 'Registrar compra', icon: <ShoppingCart className="h-4 w-4" />, onSelect: () => setBuy(a) },
                      { label: 'Remover', icon: <Trash2 className="h-4 w-4" />, destructive: true, onSelect: async () => { if (await confirm({ title: `Remover ${a.ticker} da watchlist?`, confirmLabel: 'Remover', destructive: true })) delWatch.mutate(w.id); } },
                    ]} />
                  </div>
                  <div className="flex items-end justify-between gap-2">
                    <div><p className="tabular text-2xl font-bold">{formatPrice(price, a.currency)}</p>{q?.change_pct != null ? <Pct value={Number(q.change_pct)} className="text-sm" /> : <span className="text-xs text-muted">sem variação</span>}</div>
                    <QuoteBadge health={health} quote={q} />
                  </div>
                  <div className="grid grid-cols-3 gap-2 text-xs">
                    <div><p className="text-muted">Abertura</p><p className="tabular">{formatPrice(q?.open != null ? Number(q.open) : null)}</p></div>
                    <div><p className="text-muted">Máx./mín.</p><p className="tabular">{formatPrice(q?.high != null ? Number(q.high) : null)} / {formatPrice(q?.low != null ? Number(q.low) : null)}</p></div>
                    <div><p className="text-muted">Preço-alvo</p><p className={`tabular ${hit ? 'font-bold text-gain' : ''}`}>{w.target_price != null ? formatPrice(Number(w.target_price)) : '—'}</p></div>
                    {ind.pe != null && <div><p className="text-muted">P/L</p><p className="tabular">{formatNumber(Number(ind.pe))}</p></div>}
                    {ind.pvp != null && <div><p className="text-muted">P/VP</p><p className="tabular">{formatNumber(Number(ind.pvp))}</p></div>}
                    {ind.dy != null && <div><p className="text-muted">DY (fonte)</p><p className="tabular">{formatNumber(Number(ind.dy))}%</p></div>}
                    {ind.market_cap != null && <div><p className="text-muted">Valor de mercado</p><p className="tabular">{Number(ind.market_cap).toLocaleString('pt-BR', { notation: 'compact', style: 'currency', currency: 'BRL' })}</p></div>}
                  </div>
                  {hit && <Badge tone="gain">Cotação abaixo do preço-alvo</Badge>}
                  {myAlerts.length > 0 && <div className="flex flex-wrap gap-1.5">{myAlerts.map((al) => <Badge key={al.id} tone={al.active ? 'info' : 'neutral'}><Bell className="h-3 w-3" />{al.kind === 'price_below' ? '≤' : '≥'} {formatPrice(Number(al.threshold))}<button className="ml-1" aria-label="Excluir alerta" onClick={() => delAlert.mutate(al.id)}>×</button></Badge>)}</div>}
                  {w.notes && <p className="rounded-xl bg-muted px-3 py-2 text-xs">{w.notes}</p>}
                  {Object.keys(w.extra ?? {}).length > 0 && <p className="text-[11px] text-muted">{Object.entries(w.extra).map(([k, v]) => `${k.replace(/_/g, ' ')}: ${v}`).join(' · ')}</p>}
                  <button className="flex items-center gap-1 text-xs font-semibold text-brand-600 dark:text-brand-400" onClick={() => setExpanded(expanded === a.id ? null : a.id)}><ChartLine className="h-3.5 w-3.5" />{expanded === a.id ? 'Ocultar histórico' : 'Histórico de preços'}</button>
                  {expanded === a.id && <HistoryChart assetId={a.id} />}
                </CardBody>
              </Card>
            );
          })}
        </div>
      )}

      <Dialog open={adding} onOpenChange={setAdding} title="Adicionar à watchlist" footer={<><Button variant="ghost" onClick={() => setAdding(false)}>Cancelar</Button><Button onClick={add} disabled={!pick}>Adicionar</Button></>}>
        <AssetPicker value={pick} onChange={setPick} />
      </Dialog>
      <Dialog open={!!editing} onOpenChange={(v) => !v && setEditing(null)} title="Preço-alvo e notas" footer={<><Button variant="ghost" onClick={() => setEditing(null)}>Cancelar</Button><Button onClick={saveEdit}>Salvar</Button></>}>
        <div className="space-y-3">
          <Field label="Preço-alvo (R$)" hint="Você recebe uma notificação quando a cotação ficar igual ou abaixo deste valor.">{(id) => <Input id={id} inputMode="decimal" value={form.target} onChange={(e) => setForm((f) => ({ ...f, target: e.target.value }))} />}</Field>
          <Field label="Segmento (pessoal)">{(id) => <Input id={id} value={form.segment} onChange={(e) => setForm((f) => ({ ...f, segment: e.target.value }))} placeholder="Ex.: Tijolo, Papel, Bancos" />}</Field>
          <Field label="Notas pessoais">{(id) => <Textarea id={id} value={form.notes} onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))} />}</Field>
        </div>
      </Dialog>
      <Dialog open={!!alertFor} onOpenChange={(v) => !v && setAlertFor(null)} title={`Alerta de preço — ${alertFor?.ticker ?? ''}`} footer={<><Button variant="ghost" onClick={() => setAlertFor(null)}>Cancelar</Button><Button onClick={createAlert}>Criar alerta</Button></>}>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Condição">{(id) => <Select id={id} value={alertForm.kind} onChange={(e) => setAlertForm((f) => ({ ...f, kind: e.target.value }))}><option value="price_below">Cotação igual ou abaixo de</option><option value="price_above">Cotação igual ou acima de</option></Select>}</Field>
          <Field label="Preço (R$)">{(id) => <Input id={id} inputMode="decimal" value={alertForm.threshold} onChange={(e) => setAlertForm((f) => ({ ...f, threshold: e.target.value }))} />}</Field>
        </div>
        <p className="mt-2 text-xs text-muted">Os alertas são verificados no servidor a cada hora com as cotações mais recentes.</p>
      </Dialog>
      {model && <TransactionForm open={!!buy} onOpenChange={(v) => !v && setBuy(null)} transactions={data.transactions} assets={data.assets} dividendBalance={model.balances.dividendBalance} cashBalance={model.balances.cash}
        preset={buy ? { type: 'buy', asset: buy, unit_price: quotes.data?.get(buy.id)?.price != null ? Number(quotes.data.get(buy.id)!.price) : undefined } : undefined} />}
    </div>
  );
}
