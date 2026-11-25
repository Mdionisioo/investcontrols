import { useMemo, useState } from 'react';
import { CalendarDays, Check, ChevronLeft, ChevronRight, CircleDollarSign, MoreVertical, Pencil, Plus, Trash2, Wallet } from 'lucide-react';
import { toast } from 'sonner';
import { usePortfolioModel } from '@/data/model';
import { useDeleteReceipt, useProjections, useSaveReceipt } from '@/data/queries';
import type { DividendReceipt } from '@/data/types';
import { usePrefs } from '@/state/PrefsProvider';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/input';
import { Alert, Badge, EmptyState, Skeleton, Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/misc';
import { Dialog, useConfirm } from '@/components/ui/dialog';
import { Menu } from '@/components/ui/menu';
import { AssetLogo, DIV_STATUS, DIV_TYPE_LABEL, Money, PageHeader, StatTile } from '@/components/common';
import { BarsChart, DonutChart, LegendList } from '@/components/charts/Charts';
import { ReceiptForm } from '@/components/ReceiptForm';
import { TransactionForm } from '@/components/TransactionForm';
import { formatBRL, formatDate, formatNumber, formatPrice, formatQty, monthLabel } from '@/lib/format';
import { errorMessage } from '@/lib/errors';
import { cn } from '@/lib/utils';
import { byAsset, dividendYield12m, effectiveDate, groupByMonth, projectFromEstimates, totalsSummary, yieldOnCost12m } from '@domain/dividends.ts';
import { addMonths, isoFromParts, monthKey, todayISO } from '@domain/dates.ts';

export default function Dividends() {
  const { model, data, loading, pid } = usePortfolioModel();
  const projections = useProjections(pid);
  const save = useSaveReceipt();
  const del = useDeleteReceipt();
  const confirm = useConfirm();
  const { hideValues } = usePrefs();
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<DividendReceipt | null>(null);
  const [statusFilter, setStatusFilter] = useState('all');
  const [txOpen, setTxOpen] = useState<null | 'reinvest' | 'dividend_withdrawal'>(null);
  const [afterReceive, setAfterReceive] = useState<DividendReceipt | null>(null);
  const today = todayISO();

  const summary = useMemo(() => totalsSummary(data.receipts, today), [data.receipts, today]);
  const monthly = useMemo(() => groupByMonth(data.receipts), [data.receipts]);
  const annual = useMemo(() => {
    const m = new Map<string, number>();
    for (const x of monthly) m.set(x.month.slice(0, 4), (m.get(x.month.slice(0, 4)) ?? 0) + x.net);
    return [...m.entries()].map(([month, net]) => ({ month, net }));
  }, [monthly]);
  const perAsset = useMemo(() => byAsset(data.receipts), [data.receipts]);
  const perCategory = useMemo(() => {
    const m = new Map<string, number>();
    for (const [aid, v] of perAsset) {
      const a = data.assets.get(aid);
      const cat = a ? model?.categoryById.get(model.categoryOf(a) ?? '')?.name ?? 'Sem categoria' : 'Sem categoria';
      m.set(cat, (m.get(cat) ?? 0) + v.net);
    }
    const total = [...m.values()].reduce((s, v) => s + v, 0);
    return [...m.entries()].map(([name, value]) => ({ name, value, pct: total ? (value / total) * 100 : 0 })).sort((a, b) => b.value - a.value);
  }, [perAsset, data.assets, model]);
  const estimate = useMemo(() => {
    const q = new Map((model?.holdings ?? []).map((h) => [h.asset.id, h.position.quantity]));
    return projectFromEstimates((projections.data ?? []).map((p) => ({ asset_id: p.asset_id, amount_per_share: Number(p.amount_per_share), frequency: p.frequency })), q);
  }, [projections.data, model]);

  const confirmReceived = async (r: DividendReceipt) => {
    try {
      await save.mutateAsync({ id: r.id, status: 'received', received_date: r.payment_date && r.payment_date <= today ? r.payment_date : today });
      toast.success('Recebimento confirmado.');
      setAfterReceive(r);
    } catch (e) { toast.error(errorMessage(e)); }
  };
  const remove = async (r: DividendReceipt) => {
    if (!(await confirm({ title: 'Excluir provento?', description: `${data.assets.get(r.asset_id)?.ticker} · ${formatBRL(Number(r.net_amount))}`, confirmLabel: 'Excluir', destructive: true }))) return;
    try { await del.mutateAsync(r.id); toast.success('Provento excluído.'); } catch (e) { toast.error(errorMessage(e)); }
  };

  if (loading || !model) return <Skeleton className="h-96" />;
  const assetsList = [...new Map([...model.holdings.map((h) => h.asset), ...data.receipts.map((r) => data.assets.get(r.asset_id)).filter(Boolean)].map((a) => [a!.id, a!])).values()]
    .sort((a, b) => a.ticker.localeCompare(b.ticker));
  const list = data.receipts.filter((r) => statusFilter === 'all' || r.status === statusFilter)
    .sort((a, b) => (effectiveDate(b) ?? '').localeCompare(effectiveDate(a) ?? ''));
  const b = model.balances;

  return (
    <div>
      <PageHeader title="Dividendos e proventos" subtitle="Recebidos, anunciados e estimativas — sempre separados."
        actions={<Button size="sm" onClick={() => { setEditing(null); setFormOpen(true); }}><Plus className="h-4 w-4" />Provento</Button>} />

      <Tabs defaultValue="resumo">
        <TabsList className="mb-4"><TabsTrigger value="resumo">Resumo</TabsTrigger><TabsTrigger value="lancamentos">Lançamentos</TabsTrigger><TabsTrigger value="calendario">Calendário</TabsTrigger><TabsTrigger value="carteira">Carteira de dividendos</TabsTrigger></TabsList>

        <TabsContent value="resumo" className="space-y-4">
          {summary.pendingConfirmation.length > 0 && <Alert tone="warn" title={`${summary.pendingConfirmation.length} provento(s) aguardando confirmação`}>A data de pagamento já passou. Confirme o recebimento na aba Lançamentos.</Alert>}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatTile label="No mês" value={<Money value={summary.month} />} />
            <StatTile label="No ano" value={<Money value={summary.year} />} />
            <StatTile label="Desde o início" value={<Money value={summary.total} />} sub={`${summary.monthsActive} meses`} />
            <StatTile label="Média mensal (12m)" value={<Money value={summary.avgMonthly12} />} sub={<>desde o início: <Money value={summary.avgMonthlySinceStart} /></>} />
            <StatTile label="Disponível" value={<Money value={b.dividendBalance} />} sub="recebidos − reinvestidos − retirados" />
            <StatTile label="Reinvestidos" value={<Money value={b.dividendsReinvested} />} />
            <StatTile label="Retirados" value={<Money value={b.dividendsWithdrawn} />} />
            <StatTile label="Estimativa mensal" value={estimate.monthlyEstimate > 0 ? <Money value={estimate.monthlyEstimate} /> : '—'} sub="estimativa pessoal, não garantida" />
          </div>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <Card><CardHeader title="Proventos por mês" subtitle="Líquidos recebidos" /><CardBody>{monthly.length ? <BarsChart data={monthly.slice(-24)} series={[{ key: 'net', name: 'Recebido', color: '#10b981' }]} /> : <EmptyState title="Sem proventos recebidos" />}</CardBody></Card>
            <Card><CardHeader title="Proventos por ano" /><CardBody>{annual.length ? <BarsChart data={annual} series={[{ key: 'net', name: 'Recebido', color: '#0ea5e9' }]} /> : <EmptyState title="Sem dados" />}</CardBody></Card>
            <Card><CardHeader title="Por categoria" /><CardBody className="grid items-center gap-3 sm:grid-cols-2">{perCategory.length ? <><DonutChart data={perCategory} height={180} /><LegendList items={perCategory} /></> : <EmptyState title="Sem dados" />}</CardBody></Card>
            <Card>
              <CardHeader title="Por ativo" subtitle="DY 12m = proventos por cota pagos nos últimos 12 meses ÷ cotação atual. YoC = mesmo numerador ÷ preço médio." />
              <CardBody className="pt-2">
                <ul className="divide-y divide-[var(--border)]">
                  {[...perAsset.entries()].sort((x, y) => y[1].net - x[1].net).map(([aid, v]) => {
                    const a = data.assets.get(aid); const h = model.byAsset.get(aid);
                    const dy = dividendYield12m(data.receipts, aid, h?.price_brl ?? null, today);
                    const yoc = yieldOnCost12m(data.receipts, aid, h?.position.avg_price ?? null, today);
                    return (
                      <li key={aid} className="flex items-center justify-between gap-2 py-2 text-sm">
                        <span className="flex items-center gap-2">{a && <AssetLogo asset={a} size={28} />}<span><span className="font-semibold">{a?.ticker}</span><span className="block text-[11px] text-muted">{v.count} pagamento(s) · DY {dy != null ? `${formatNumber(dy)}%` : '—'} · YoC {yoc != null ? `${formatNumber(yoc)}%` : '—'}</span></span></span>
                        <Money value={v.net} className="font-semibold" />
                      </li>
                    );
                  })}
                </ul>
              </CardBody>
            </Card>
          </div>
          {(projections.data?.length ?? 0) > 0 && (
            <Card>
              <CardHeader title="Estimativas pessoais" subtitle="Valores por cota informados por você (ex.: aba Dividendos da planilha). Não são pagamentos anunciados." />
              <CardBody className="grid grid-cols-1 gap-2 pt-2 sm:grid-cols-2 lg:grid-cols-3">
                {projections.data!.map((p) => { const a = data.assets.get(p.asset_id); const m = estimate.perAsset.find((x) => x.asset_id === p.asset_id); return (
                  <div key={p.id} className="rounded-xl bg-muted px-3 py-2 text-xs"><span className="font-semibold">{a?.ticker}</span> · {formatPrice(Number(p.amount_per_share))}/cota · {({ monthly: 'mensal', quarterly: 'trimestral', semiannual: 'semestral', annual: 'anual', irregular: 'irregular' } as Record<string, string>)[p.frequency]}{p.payment_day ? ` · dia ${p.payment_day}` : ''}<span className="block text-muted">≈ {formatBRL(m?.monthly ?? 0, { hidden: hideValues })}/mês com a posição atual</span></div>
                ); })}
              </CardBody>
            </Card>
          )}
        </TabsContent>

        <TabsContent value="lancamentos">
          <div className="mb-3 flex gap-2">
            <Select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="w-auto" aria-label="Status">
              <option value="all">Todos os status</option>{Object.entries(DIV_STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
            </Select>
          </div>
          {list.length === 0 ? <Card><EmptyState icon={<CircleDollarSign className="h-5 w-5" />} title="Nenhum provento" description="Registre manualmente ou aguarde a integração automática (quando coberta pelo plano da API)." /></Card> : (
            <Card className="divide-y divide-[var(--border)]">
              {list.map((r) => {
                const a = data.assets.get(r.asset_id);
                const overdue = (r.status === 'announced' || r.status === 'pending') && (r.payment_date ?? '9999') < today;
                return (
                  <div key={r.id} className="flex items-center gap-3 px-3.5 py-3">
                    {a && <AssetLogo asset={a} size={34} />}
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5"><span className="text-sm font-semibold">{a?.ticker}</span><Badge tone={DIV_STATUS[r.status].tone}>{DIV_STATUS[r.status].label}</Badge><Badge>{DIV_TYPE_LABEL[r.type]}</Badge>{r.source === 'auto' && <Badge tone="info">automático</Badge>}{overdue && <Badge tone="warn">confirmar</Badge>}</div>
                      <p className="truncate text-[11px] text-muted">
                        {r.status === 'received' ? `Recebido em ${formatDate(r.received_date)}` : `Pagamento previsto ${formatDate(r.payment_date)}`}
                        {r.record_date && ` · data-com ${formatDate(r.record_date)}`}
                        {r.eligible_quantity != null && ` · ${formatQty(Number(r.eligible_quantity))} × ${formatPrice(Number(r.amount_per_share))}`}
                        {Number(r.withheld_tax) > 0 && ` · IR ${formatBRL(Number(r.withheld_tax))}`}
                      </p>
                    </div>
                    <Money value={Number(r.net_amount)} className="text-sm font-semibold" />
                    {(r.status === 'announced' || r.status === 'pending') && <Button size="sm" variant="outline" onClick={() => confirmReceived(r)} aria-label="Confirmar recebimento"><Check className="h-4 w-4" /></Button>}
                    <Menu trigger={<button className="rounded-lg p-1.5 text-muted hover:bg-muted" aria-label="Ações"><MoreVertical className="h-4 w-4" /></button>}
                      items={[{ label: 'Editar', icon: <Pencil className="h-4 w-4" />, onSelect: () => { setEditing(r); setFormOpen(true); } }, { label: 'Excluir', icon: <Trash2 className="h-4 w-4" />, destructive: true, onSelect: () => void remove(r) }]} />
                  </div>
                );
              })}
            </Card>
          )}
        </TabsContent>

        <TabsContent value="calendario"><DividendCalendar receipts={data.receipts} projections={projections.data ?? []} assets={data.assets} quantities={new Map(model.holdings.map((h) => [h.asset.id, h.position.quantity]))} /></TabsContent>

        <TabsContent value="carteira" className="space-y-4">
          <Card>
            <CardBody className="flex flex-wrap items-center justify-between gap-4">
              <div><p className="text-xs uppercase tracking-wide text-muted">Dividendos disponíveis</p><Money value={b.dividendBalance} className="text-3xl font-bold" /><p className="text-xs text-muted">= recebidos <Money value={b.dividendsReceived} /> − reinvestidos <Money value={b.dividendsReinvested} /> − retirados <Money value={b.dividendsWithdrawn} /></p></div>
              <div className="flex flex-wrap gap-2">
                <Button disabled={b.dividendBalance <= 0} onClick={() => setTxOpen('reinvest')}>Reinvestir</Button>
                <Button variant="outline" disabled={b.dividendBalance <= 0} onClick={() => setTxOpen('dividend_withdrawal')}>Retirar</Button>
              </div>
            </CardBody>
          </Card>
          <Alert tone="info">Reinvestimentos ficam vinculados à compra correspondente e não contam como aporte de capital próprio. “Manter como saldo” não exige ação: o valor permanece disponível.</Alert>
          <Card>
            <CardHeader title="Histórico de reinvestimentos e retiradas" />
            <CardBody className="pt-2">
              {(() => {
                const rows = [
                  ...data.reinvestments.map((r) => { const tx = data.transactions.find((t) => t.id === r.transaction_id); return { id: r.id, date: r.reinvested_on, label: `Reinvestimento${tx?.asset_id ? ` em ${data.assets.get(tx.asset_id)?.ticker}` : ''}`, detail: tx?.quantity != null ? `${formatQty(Number(tx.quantity))} × ${formatPrice(Number(tx.unit_price))}` : '', amount: -Number(r.amount) }; }),
                  ...data.transactions.filter((t) => t.type === 'dividend_withdrawal').map((t) => ({ id: t.id, date: t.trade_date, label: 'Retirada', detail: t.notes ?? '', amount: -Number(t.net_amount) })),
                ].sort((x, y) => y.date.localeCompare(x.date));
                return rows.length ? (
                  <ul className="divide-y divide-[var(--border)]">{rows.map((r) => <li key={r.id} className="flex justify-between gap-2 py-2 text-sm"><span>{r.label}<span className="block text-[11px] text-muted">{formatDate(r.date)} {r.detail && `· ${r.detail}`}</span></span><Money value={r.amount} colored /></li>)}</ul>
                ) : <EmptyState icon={<Wallet className="h-5 w-5" />} title="Nenhum reinvestimento ou retirada" />;
              })()}
            </CardBody>
          </Card>
        </TabsContent>
      </Tabs>

      <ReceiptForm open={formOpen} onOpenChange={setFormOpen} editing={editing} assets={assetsList} transactions={data.transactions} />
      <TransactionForm open={!!txOpen} onOpenChange={(v) => !v && setTxOpen(null)} transactions={data.transactions} assets={data.assets}
        dividendBalance={b.dividendBalance} cashBalance={b.cash} preset={txOpen ? { type: txOpen } : undefined} />
      <Dialog open={!!afterReceive} onOpenChange={(v) => !v && setAfterReceive(null)} title="O que fazer com este provento?"
        description={afterReceive ? `${data.assets.get(afterReceive.asset_id)?.ticker}: ${formatBRL(Number(afterReceive.net_amount))}` : ''}
        footer={<>
          <Button variant="ghost" onClick={() => setAfterReceive(null)}>Manter como saldo</Button>
          <Button variant="outline" onClick={() => { setAfterReceive(null); setTxOpen('dividend_withdrawal'); }}>Retirar</Button>
          <Button onClick={() => { setAfterReceive(null); setTxOpen('reinvest'); }}>Reinvestir</Button>
        </>}>
        <p className="text-sm text-muted">Você pode reinvestir total ou parcialmente (registrando a compra), retirar o valor ou mantê-lo disponível para aportes futuros.</p>
      </Dialog>
    </div>
  );
}

function DividendCalendar({ receipts, projections, assets, quantities }: {
  receipts: DividendReceipt[]; projections: { asset_id: string; amount_per_share: number; frequency: string; payment_day: number | null }[];
  assets: Map<string, { ticker: string }>; quantities: Map<string, number>;
}) {
  const { hideValues } = usePrefs();
  const [month, setMonth] = useState(monthKey(todayISO()));
  const [y, m] = month.split('-').map(Number);
  const first = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const events = new Map<number, { label: string; amount: number; kind: 'received' | 'announced' | 'estimated' }[]>();
  for (const r of receipts) {
    if (r.status === 'cancelled') continue;
    const d = r.status === 'received' ? r.received_date : r.payment_date;
    if (!d || monthKey(d) !== month) continue;
    const day = Number(d.slice(8, 10));
    events.set(day, [...(events.get(day) ?? []), { label: assets.get(r.asset_id)?.ticker ?? '?', amount: Number(r.net_amount), kind: r.status === 'received' ? 'received' : 'announced' }]);
  }
  // estimativas pessoais (somente meses futuros, sem anúncio no mês para o ativo)
  if (month >= monthKey(todayISO())) {
    for (const p of projections) {
      if (!p.payment_day) continue;
      const announced = receipts.some((r) => r.asset_id === p.asset_id && monthKey(r.payment_date ?? r.received_date ?? '') === month);
      if (announced) continue;
      const monthsSince = (y * 12 + m) % (p.frequency === 'quarterly' ? 3 : p.frequency === 'semiannual' ? 6 : p.frequency === 'annual' ? 12 : 1);
      if (p.frequency !== 'monthly' && monthsSince !== 0) continue;
      const day = Math.min(p.payment_day, days);
      const amount = (quantities.get(p.asset_id) ?? 0) * Number(p.amount_per_share);
      if (amount <= 0) continue;
      events.set(day, [...(events.get(day) ?? []), { label: assets.get(p.asset_id)?.ticker ?? '?', amount, kind: 'estimated' }]);
    }
  }
  const total = (k: string) => [...events.values()].flat().filter((e) => e.kind === k).reduce((s, e) => s + e.amount, 0);
  return (
    <Card>
      <CardHeader title={<span className="capitalize">{monthLabel(month, false)}</span>}
        subtitle={<>Recebido {formatBRL(total('received'), { hidden: hideValues })} · Anunciado {formatBRL(total('announced'), { hidden: hideValues })} · Estimado {formatBRL(total('estimated'), { hidden: hideValues })}</>}
        action={<div className="flex gap-1"><Button size="icon" variant="ghost" onClick={() => setMonth(monthKey(addMonths(`${month}-01`, -1)))} aria-label="Mês anterior"><ChevronLeft className="h-4 w-4" /></Button><Button size="icon" variant="ghost" onClick={() => setMonth(monthKey(addMonths(`${month}-01`, 1)))} aria-label="Próximo mês"><ChevronRight className="h-4 w-4" /></Button></div>} />
      <CardBody>
        <div className="grid grid-cols-7 gap-1 text-center text-[10px] font-semibold uppercase text-muted">{['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'].map((d) => <div key={d}>{d}</div>)}</div>
        <div className="mt-1 grid grid-cols-7 gap-1">
          {Array.from({ length: first }).map((_, i) => <div key={`e${i}`} />)}
          {Array.from({ length: days }, (_, i) => i + 1).map((day) => {
            const ev = events.get(day) ?? [];
            const isToday = isoFromParts(y, m, day) === todayISO();
            return (
              <div key={day} className={cn('min-h-[64px] rounded-lg border border-app p-1 text-left', isToday && 'border-brand-500')}>
                <span className="text-[10px] text-muted">{day}</span>
                {ev.slice(0, 3).map((e, i) => (
                  <div key={i} className={cn('mt-0.5 truncate rounded px-1 text-[9px] font-semibold leading-4',
                    e.kind === 'received' ? 'bg-green-500/15 text-gain' : e.kind === 'announced' ? 'bg-sky-500/15 text-sky-700 dark:text-sky-300' : 'border border-dashed border-amber-500/60 text-warn')}
                    title={`${e.label}: ${formatBRL(e.amount)} (${e.kind === 'received' ? 'recebido' : e.kind === 'announced' ? 'anunciado' : 'estimativa'})`}>
                    {e.label}
                  </div>
                ))}
                {ev.length > 3 && <span className="text-[9px] text-muted">+{ev.length - 3}</span>}
              </div>
            );
          })}
        </div>
        <div className="mt-3 flex flex-wrap gap-3 text-[11px] text-muted">
          <span className="flex items-center gap-1"><span className="h-2.5 w-2.5 rounded bg-green-500/40" />Recebido</span>
          <span className="flex items-center gap-1"><span className="h-2.5 w-2.5 rounded bg-sky-500/40" />Anunciado</span>
          <span className="flex items-center gap-1"><span className="h-2.5 w-2.5 rounded border border-dashed border-amber-500" />Estimativa (não garantida)</span>
          <span className="flex items-center gap-1"><CalendarDays className="h-3 w-3" />Dia do pagamento</span>
        </div>
      </CardBody>
    </Card>
  );
}
