import { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Ban, Minus, Plus, Star } from 'lucide-react';
import { toast } from 'sonner';
import { usePortfolioModel } from '@/data/model';
import { useCorporateActions, useDividendEvents, usePriceHistory, useSaveUserAsset } from '@/data/queries';
import type { Transaction } from '@/data/types';
import { usePrefs } from '@/state/PrefsProvider';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Field, Select, Textarea } from '@/components/ui/input';
import { Alert, Badge, EmptyState, Segmented, Skeleton, Switch } from '@/components/ui/misc';
import { AssetLogo, DIV_STATUS, DIV_TYPE_LABEL, KIND_LABEL, Money, PageHeader, Pct, QuoteBadge, TX_LABEL } from '@/components/common';
import { TimeChart } from '@/components/charts/Charts';
import { TransactionForm } from '@/components/TransactionForm';
import { formatDate, formatDateTime, formatNumber, formatPrice, formatQty } from '@/lib/format';
import { errorMessage } from '@/lib/errors';
import { dividendYield12m, yieldOnCost12m } from '@domain/dividends.ts';
import { addMonths, todayISO } from '@domain/dates.ts';

const RANGES = [{ value: '1', label: '1M' }, { value: '3', label: '3M' }, { value: '6', label: '6M' }, { value: '12', label: '1A' }, { value: '120', label: 'Máx' }] as const;

export default function AssetDetail() {
  const { assetId } = useParams();
  const { model, data, loading } = usePortfolioModel();
  const { hideValues } = usePrefs();
  const [range, setRange] = useState<string>('3');
  const history = usePriceHistory(assetId ?? null, addMonths(todayISO(), -Number(range)));
  const events = useDividendEvents(assetId ? [assetId] : []);
  const actions = useCorporateActions(assetId ? [assetId] : []);
  const saveUA = useSaveUserAsset();
  const [txOpen, setTxOpen] = useState(false);
  const [preset, setPreset] = useState<{ type: 'buy' | 'sell' | 'split' | 'reverse_split' | 'bonus' } | null>(null);
  const [editing, setEditing] = useState<Transaction | null>(null);

  const asset = assetId ? data.assets.get(assetId) : undefined;
  const h = assetId ? model?.byAsset.get(assetId) : undefined;
  const ua = data.userAssets.find((u) => u.asset_id === assetId);
  const txs = useMemo(() => data.transactions.filter((t) => t.asset_id === assetId), [data.transactions, assetId]);
  const receipts = useMemo(() => data.receipts.filter((r) => r.asset_id === assetId), [data.receipts, assetId]);
  const cls = model?.allocation.classes.find((c) => c.holdings.some((x) => x.asset_id === assetId));
  const inClass = cls?.holdings.find((x) => x.asset_id === assetId);

  if (loading || !model) return <Skeleton className="h-96" />;
  if (!asset) return <Card><EmptyState title="Ativo não encontrado nesta carteira" action={<Button asChild variant="outline"><Link to="/carteira">Voltar</Link></Button>} /></Card>;

  const quote = data.quotes.get(asset.id);
  const ind = (quote?.indicators ?? {}) as Record<string, number | string | null>;
  const price = h?.price_brl ?? (quote?.price != null ? Number(quote.price) : null);
  const dy = dividendYield12m(data.receipts, asset.id, price, todayISO());
  const yoc = yieldOnCost12m(data.receipts, asset.id, h?.position.avg_price ?? null, todayISO());
  const updateUA = async (patch: Record<string, unknown>) => {
    try { await saveUA.mutateAsync({ asset_id: asset.id, category_id: ua?.category_id ?? h?.category_id ?? null, ...patch }); toast.success('Preferência salva.'); }
    catch (e) { toast.error(errorMessage(e)); }
  };
  const chart = (history.data ?? []).map((p) => ({ date: p.date, close: Number(p.close) }));

  return (
    <div className="space-y-4">
      <PageHeader back="/carteira" title={<span className="flex items-center gap-3"><AssetLogo asset={asset} size={40} /><span>{asset.ticker}<span className="block text-xs font-normal text-muted">{asset.name}</span></span></span>}
        actions={<>
          <Button size="sm" onClick={() => { setEditing(null); setPreset({ type: 'buy' }); setTxOpen(true); }}><Plus className="h-4 w-4" />Comprar</Button>
          <Button size="sm" variant="outline" disabled={!h} onClick={() => { setEditing(null); setPreset({ type: 'sell' }); setTxOpen(true); }}><Minus className="h-4 w-4" />Vender</Button>
        </>} />

      <Card>
        <CardBody className="space-y-3">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <p className="tabular text-3xl font-bold">{formatPrice(price, 'BRL')}</p>
              <p className="text-sm">{quote?.change != null ? <><Pct value={quote.change_pct != null ? Number(quote.change_pct) : null} /> <span className="text-muted">({formatPrice(Number(quote.change), asset.currency)} {asset.kind === 'crypto' ? 'em 24h' : 'no dia'})</span></> : <span className="text-muted">Variação indisponível</span>}</p>
            </div>
            <div className="flex flex-col items-end gap-1">
              {h ? <QuoteBadge health={h.health} quote={quote} /> : null}
              <span className="text-[11px] text-muted">{quote?.quote_time ? `Cotação de ${formatDateTime(quote.quote_time)}` : ''}{quote?.source ? ` · ${quote.source}` : ''}</span>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-4">
            <div><p className="text-muted">Abertura</p><p className="tabular font-semibold">{formatPrice(quote?.open != null ? Number(quote.open) : null)}</p></div>
            <div><p className="text-muted">Máxima</p><p className="tabular font-semibold">{formatPrice(quote?.high != null ? Number(quote.high) : null)}</p></div>
            <div><p className="text-muted">Mínima</p><p className="tabular font-semibold">{formatPrice(quote?.low != null ? Number(quote.low) : null)}</p></div>
            <div><p className="text-muted">Fech. anterior</p><p className="tabular font-semibold">{formatPrice(quote?.previous_close != null ? Number(quote.previous_close) : null)}</p></div>
            {ind.pe != null && <div><p className="text-muted">P/L (fonte)</p><p className="tabular font-semibold">{formatNumber(Number(ind.pe))}</p></div>}
            {ind.pvp != null && <div><p className="text-muted">P/VP (fonte)</p><p className="tabular font-semibold">{formatNumber(Number(ind.pvp))}</p></div>}
            {ind.week52_high != null && <div><p className="text-muted">Máx. 52 sem.</p><p className="tabular font-semibold">{formatPrice(Number(ind.week52_high))}</p></div>}
            {ind.week52_low != null && <div><p className="text-muted">Mín. 52 sem.</p><p className="tabular font-semibold">{formatPrice(Number(ind.week52_low))}</p></div>}
            {asset.kind === 'treasury' && ind.sell_rate != null && <div><p className="text-muted">Taxa (venda)</p><p className="tabular font-semibold">{formatNumber(Number(ind.sell_rate))}% a.a.</p></div>}
            {asset.kind === 'treasury' && ind.base_date != null && <div><p className="text-muted">Data-base</p><p className="tabular font-semibold">{formatDate(String(ind.base_date))}</p></div>}
          </div>
          <div className="flex flex-wrap gap-1.5"><Badge>{KIND_LABEL[asset.kind]}</Badge>{asset.sector && <Badge>{asset.sector}</Badge>}{asset.segment && <Badge>{asset.segment}</Badge>}</div>
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Histórico de preços" subtitle={`Fechamentos diários (${quote?.source ?? 'fonte'}). O plano gratuito da brapi cobre até 3 meses.`} action={<Segmented value={range} onChange={setRange} options={RANGES.map((r) => ({ value: r.value, label: r.label }))} size="sm" />} />
        <CardBody>{chart.length >= 2 ? <TimeChart data={chart} series={[{ key: 'close', name: 'Fechamento', color: '#10b981' }]} /> : <EmptyState title="Sem histórico de preços" description="O histórico é gravado pelo servidor a cada atualização diária." />}</CardBody>
      </Card>

      {h && (
        <Card>
          <CardHeader title="Minha posição" />
          <CardBody className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
            <div><p className="text-xs text-muted">Quantidade</p><p className="tabular font-semibold">{formatQty(h.position.quantity, 8, hideValues)}</p></div>
            <div><p className="text-xs text-muted">Preço médio</p><p className="tabular font-semibold">{h.position.avg_price != null ? formatPrice(h.position.avg_price, 'BRL', hideValues) : 'desconhecido'}</p></div>
            <div><p className="text-xs text-muted">Total investido</p><p className="font-semibold">{h.cost_basis != null ? <Money value={h.cost_basis} /> : <>parcial: <Money value={h.known_cost} /></>}</p></div>
            <div><p className="text-xs text-muted">Valor atual</p><Money value={h.market_value} className="font-semibold" /></div>
            <div><p className="text-xs text-muted">Lucro/prejuízo</p>{h.unrealized != null ? <Money value={h.unrealized} colored signed className="font-semibold" /> : <span className="text-xs text-muted">custo desconhecido</span>}</div>
            <div><p className="text-xs text-muted">Rentabilidade</p><Pct value={h.unrealized_pct} className="font-semibold" /></div>
            <div><p className="text-xs text-muted">Resultado realizado</p><Money value={h.position.realized_result} colored signed className="font-semibold" />{!h.position.realized_result_complete && <span className="block text-[10px] text-muted">parcial</span>}</div>
            <div><p className="text-xs text-muted">Proventos recebidos</p><Money value={h.dividends_total} className="font-semibold" /></div>
            <div><p className="text-xs text-muted">% da carteira</p><p className="tabular font-semibold">{h.weight_total?.toFixed(2).replace('.', ',') ?? '—'}%</p></div>
            <div><p className="text-xs text-muted">% em {cls?.name ?? 'categoria'}</p><p className="tabular font-semibold">{inClass ? inClass.pct_in_class.toFixed(2).replace('.', ',') : '—'}%</p></div>
            <div><p className="text-xs text-muted">Meta no grupo</p><p className="tabular font-semibold">{inClass?.target_pct_in_class != null ? `${inClass.target_pct_in_class}%` : '—'}</p></div>
            <div><p className="text-xs text-muted" title="Proventos por cota nos últimos 12 meses ÷ cotação atual (ou ÷ preço médio no YoC)">DY 12m · YoC</p><p className="tabular font-semibold">{dy != null ? `${formatNumber(dy)}%` : '—'} · {yoc != null ? `${formatNumber(yoc)}%` : '—'}</p></div>
          </CardBody>
          {h.fixed_income && h.fixed_income.status !== 'curve' && h.fixed_income.missing.length > 0 && (
            <div className="px-4 pb-4"><Alert tone="warn">Dados contratuais incompletos ({h.fixed_income.missing.join(', ')}). <Link to="/renda-fixa" className="font-semibold underline">Completar em Renda fixa</Link></Alert></div>
          )}
        </Card>
      )}

      <Card>
        <CardHeader title="Preferências do ativo" />
        <CardBody className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Categoria">{(id) => (
            <Select id={id} value={ua?.category_id ?? h?.category_id ?? ''} onChange={(e) => updateUA({ category_id: e.target.value || null })}>
              {data.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </Select>
          )}</Field>
          <div className="space-y-3">
            <label className="flex items-center justify-between gap-3 text-sm"><span className="flex items-center gap-2"><Star className="h-4 w-4 text-amber-400" />Favorito</span><Switch checked={!!ua?.favorite} onCheckedChange={(v) => updateUA({ favorite: v })} label="Favorito" /></label>
            <label className="flex items-center justify-between gap-3 text-sm"><span className="flex items-center gap-2"><Ban className="h-4 w-4 text-warn" />Bloquear para novos aportes</span><Switch checked={!!ua?.blocked_for_contributions} onCheckedChange={(v) => updateUA({ blocked_for_contributions: v })} label="Bloquear" /></label>
            <label className="flex items-center justify-between gap-3 text-sm"><span>Prioritário nas sobras do aporte</span><Switch checked={!!ua?.priority} onCheckedChange={(v) => updateUA({ priority: v })} label="Prioritário" /></label>
          </div>
          <Field label="Notas pessoais" className="sm:col-span-2">{(id) => <Textarea id={id} defaultValue={ua?.notes ?? ''} onBlur={(e) => e.target.value !== (ua?.notes ?? '') && updateUA({ notes: e.target.value })} />}</Field>
        </CardBody>
      </Card>

      {(actions.data?.length ?? 0) > 0 && (
        <Card>
          <CardHeader title="Eventos societários (fonte)" subtitle="Desdobramentos, grupamentos e bonificações informados pela fonte. Registre-os para ajustar a posição." />
          <CardBody className="space-y-2 pt-2">
            {actions.data!.slice(0, 6).map((a) => (
              <div key={a.id} className="flex items-center justify-between gap-2 text-sm">
                <span>{a.type === 'split' ? 'Desdobramento' : a.type === 'reverse_split' ? 'Grupamento' : 'Bonificação'} · fator {String(a.factor).replace('.', ',')} · {formatDate(a.ex_date)}</span>
                <Button size="sm" variant="outline" onClick={() => { setEditing(null); setPreset({ type: a.type }); setTxOpen(true); }}>Registrar</Button>
              </div>
            ))}
          </CardBody>
        </Card>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader title="Movimentações" subtitle={`${txs.length} registro(s)`} />
          <CardBody className="pt-2">
            {txs.length === 0 ? <p className="text-xs text-muted">Nenhuma movimentação.</p> : (
              <ul className="divide-y divide-[var(--border)]">
                {txs.slice(0, 30).map((t) => (
                  <li key={t.id}>
                    <button onClick={() => { setPreset(null); setEditing(t); setTxOpen(true); }} className="flex w-full items-center justify-between gap-2 py-2 text-left text-sm">
                      <span><span className="font-medium">{t.funding_source === 'dividends' ? 'Reinvestimento' : TX_LABEL[t.type]}</span><span className="block text-[11px] text-muted">{formatDate(t.trade_date)}{t.quantity != null && ` · ${formatQty(Number(t.quantity), 8, hideValues)}`}{t.unit_price != null && ` × ${formatPrice(Number(t.unit_price), 'BRL', hideValues)}`}</span></span>
                      {t.net_amount != null && <Money value={Number(t.net_amount)} className="text-sm" />}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Proventos" subtitle={events.data?.length ? `${events.data.length} evento(s) anunciados pela fonte` : 'Recebidos e previstos'} action={<Link to="/dividendos" className="text-xs font-semibold text-brand-600 dark:text-brand-400">Gerenciar</Link>} />
          <CardBody className="pt-2">
            {receipts.length === 0 ? <p className="text-xs text-muted">Nenhum provento registrado.</p> : (
              <ul className="divide-y divide-[var(--border)]">
                {receipts.slice(0, 30).map((r) => (
                  <li key={r.id} className="flex items-center justify-between gap-2 py-2 text-sm">
                    <span><span className="font-medium">{DIV_TYPE_LABEL[r.type]}</span> <Badge tone={DIV_STATUS[r.status].tone}>{DIV_STATUS[r.status].label}</Badge><span className="block text-[11px] text-muted">{formatDate(r.received_date ?? r.payment_date)}{r.eligible_quantity != null && ` · ${formatQty(Number(r.eligible_quantity))} cotas`}{r.amount_per_share != null && ` × ${formatPrice(Number(r.amount_per_share))}`}</span></span>
                    <Money value={Number(r.net_amount)} />
                  </li>
                ))}
              </ul>
            )}
          </CardBody>
        </Card>
      </div>

      <TransactionForm open={txOpen} onOpenChange={setTxOpen} editing={editing} transactions={data.transactions} assets={data.assets}
        dividendBalance={model.balances.dividendBalance} cashBalance={model.balances.cash}
        preset={preset ? { type: preset.type, asset, unit_price: preset.type === 'buy' || preset.type === 'sell' ? price ?? undefined : undefined } : undefined} />
    </div>
  );
}
