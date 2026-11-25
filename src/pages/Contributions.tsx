import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Ban, Calculator, Info, Plus, Save, ShoppingCart, Split, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { usePortfolioModel, type PortfolioModel } from '@/data/model';
import { useMonthlyContributions, useSaveMonthlyContribution, useSavePortfolio } from '@/data/queries';
import type { Asset } from '@/data/types';
import { supabase } from '@/lib/supabase';
import { usePrefs } from '@/state/PrefsProvider';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/input';
import { Alert, Badge, EmptyState, Progress, Segmented, Skeleton, Switch, Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/misc';
import { useConfirm } from '@/components/ui/dialog';
import { AssetLogo, Money, PageHeader, Pct } from '@/components/common';
import { TransactionForm } from '@/components/TransactionForm';
import { formatBRL, formatNumber, formatPrice, formatQty, monthLabel, parseBRNumber } from '@/lib/format';
import { errorMessage } from '@/lib/errors';
import { cn } from '@/lib/utils';
import { suggestContributions, type RebalanceClass, type RebalanceResult, type Strategy } from '@domain/rebalance.ts';
import { validateAssetTargets, validateTargets } from '@domain/allocation.ts';
import { monthKey, monthStart, todayISO } from '@domain/dates.ts';
import { monthlyContributions } from '@/data/analytics';

const STATUS = {
  below: { label: 'Abaixo da meta', tone: 'warn' as const, bar: 'bg-amber-500' },
  balanced: { label: 'Equilibrada', tone: 'gain' as const, bar: 'bg-brand-500' },
  above: { label: 'Acima da meta', tone: 'loss' as const, bar: 'bg-red-500' },
};

function buildClasses(model: PortfolioModel, data: ReturnType<typeof usePortfolioModel>['data']): RebalanceClass[] {
  const ua = new Map(data.userAssets.map((u) => [u.asset_id, u]));
  const at = new Map(data.assetTargets.map((t) => [t.asset_id, Number(t.target_pct)]));
  return model.targets.map((t) => {
    const holdings = model.holdings.filter((h) => h.category_id && t.category_ids.includes(h.category_id));
    return {
      id: t.id, name: t.name, target_pct: t.target_pct,
      current_value: holdings.reduce((s, h) => s + (h.market_value ?? 0), 0),
      assets: holdings.map((h) => ({
        asset_id: h.asset.id, ticker: h.asset.ticker, name: h.asset.name,
        price: h.price_brl, current_value: h.market_value ?? 0, target_pct: at.get(h.asset.id) ?? null,
        min_lot: Number(h.asset.min_lot) || 1, min_investment: Number(h.asset.min_investment) || 0,
        value_based: h.asset.provider === 'manual' || h.asset.kind === 'fixed_income',
        blocked: ua.get(h.asset.id)?.blocked_for_contributions ?? false, priority: ua.get(h.asset.id)?.priority ?? false,
      })),
    };
  });
}

function Simulator({ model, data }: { model: PortfolioModel; data: ReturnType<typeof usePortfolioModel>['data'] }) {
  const { portfolio, pid } = usePortfolioModel();
  const savePlan = useSaveMonthlyContribution();
  const savePortfolio = useSavePortfolio();
  const { hideValues } = usePrefs();
  const [amount, setAmount] = useState(String(portfolio?.monthly_contribution ?? 300).replace('.', ','));
  const [useCash, setUseCash] = useState(false);
  const [useDividends, setUseDividends] = useState(false);
  const [strategy, setStrategy] = useState<Strategy>(portfolio?.rebalance_strategy ?? 'smart');
  const [feeOrder, setFeeOrder] = useState('');
  const [feePct, setFeePct] = useState('');
  const [overTarget, setOverTarget] = useState(!!portfolio?.allow_over_target);
  const [minOrder, setMinOrder] = useState(() => { try { return localStorage.getItem('ic-min-order') ?? ''; } catch { return ''; } });
  const [manual, setManual] = useState<Record<string, string>>({});
  const [buy, setBuy] = useState<{ asset: Asset; quantity: number; price: number } | null>(null);

  const aporte = Math.max(0, parseBRNumber(amount) ?? 0);
  const available = aporte + (useCash ? Math.max(0, model.balances.cash) : 0) + (useDividends ? Math.max(0, model.balances.dividendBalance) : 0);
  const minOrderV = Math.max(0, parseBRNumber(minOrder) ?? 0);
  const classes = useMemo(() => buildClasses(model, data).map((c) => ({ ...c, assets: c.assets.map((a) => ({ ...a, min_investment: Math.max(a.min_investment, minOrderV) })) })), [model, data, minOrderV]);
  const totalCurrent = classes.reduce((s, c) => s + c.current_value, 0);
  const result: RebalanceResult | null = useMemo(() => {
    if (!classes.length) return null;
    try {
      return suggestContributions({
        available, total_current: totalCurrent, classes, strategy, allow_over_target: overTarget,
        fee_per_order: parseBRNumber(feeOrder) ?? 0, fee_pct: parseBRNumber(feePct) ?? 0,
        manual_amounts: Object.fromEntries(Object.entries(manual).map(([k, v]) => [k, parseBRNumber(v) ?? 0])),
      });
    } catch (e) { toast.error((e as Error).message); return null; }
  }, [classes, available, totalCurrent, strategy, overTarget, feeOrder, feePct, manual]);

  if (!classes.length) return <Card><EmptyState title="Defina as metas de alocação" description="O sistema de aportes usa as metas por categoria. Configure-as na aba Metas." /></Card>;

  const save = async () => {
    if (!pid || !result) return;
    try {
      const month = monthStart(todayISO());
      const { data: existing } = await supabase.from('monthly_contributions').select('id').eq('portfolio_id', pid).eq('month', month).maybeSingle();
      await savePlan.mutateAsync({ ...(existing ? { id: existing.id } : {}), portfolio_id: pid, month, planned_amount: available, strategy, status: 'planned', plan: result as unknown as Record<string, unknown> });
      if (portfolio && (aporte !== Number(portfolio.monthly_contribution) || strategy !== portfolio.rebalance_strategy)) {
        await savePortfolio.mutateAsync({ id: portfolio.id, monthly_contribution: aporte, rebalance_strategy: strategy, allow_over_target: overTarget });
      }
      toast.success('Simulação salva. A carteira só muda quando você registrar as compras realizadas.');
    } catch (e) { toast.error(errorMessage(e)); }
  };

  return (
    <div className="space-y-4">
      <Card>
        <CardBody className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div className="space-y-3">
            <Field label="Valor do aporte (R$)">{(id) => <Input id={id} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} className="text-lg font-semibold" />}</Field>
            <label className="flex items-center justify-between gap-3 text-sm"><span>Incluir saldo em caixa (<Money value={model.balances.cash} />)</span><Switch checked={useCash} onCheckedChange={setUseCash} label="Incluir caixa" /></label>
            <label className="flex items-center justify-between gap-3 text-sm"><span>Incluir dividendos disponíveis (<Money value={model.balances.dividendBalance} />)</span><Switch checked={useDividends} onCheckedChange={setUseDividends} label="Incluir dividendos" /></label>
            <p className="text-sm">Disponível para investir: <strong className="tabular">{formatBRL(available, { hidden: hideValues })}</strong></p>
          </div>
          <div className="space-y-3">
            <div><p className="mb-1.5 text-xs font-medium text-muted">Estratégia</p>
              <Segmented value={strategy} onChange={setStrategy} options={[{ value: 'smart', label: 'Inteligente' }, { value: 'fixed', label: 'Fixa pelas metas' }, { value: 'manual', label: 'Manual' }]} /></div>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Taxa por ordem (R$)">{(id) => <Input id={id} inputMode="decimal" value={feeOrder} onChange={(e) => setFeeOrder(e.target.value)} placeholder="0,00" />}</Field>
              <Field label="Taxa percentual (%)">{(id) => <Input id={id} inputMode="decimal" value={feePct} onChange={(e) => setFeePct(e.target.value)} placeholder="0" />}</Field>
            </div>
            <Field label="Valor mínimo por ordem (R$)" hint="Ex.: mínimo exigido pela corretora/exchange. Ordens menores não são sugeridas.">{(id) => <Input id={id} inputMode="decimal" value={minOrder} placeholder="0,00" onChange={(e) => { setMinOrder(e.target.value); try { localStorage.setItem('ic-min-order', e.target.value); } catch { /* ignora */ } }} />}</Field>
            <label className="flex items-center justify-between gap-3 text-sm"><span>Permitir aportes em categorias acima da meta</span><Switch checked={overTarget} onCheckedChange={setOverTarget} label="Acima da meta" /></label>
          </div>
          {strategy === 'manual' && (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 md:col-span-2">
              {classes.map((c) => <Field key={c.id} label={`${c.name} (R$)`}>{(id) => <Input id={id} inputMode="decimal" value={manual[c.id] ?? ''} onChange={(e) => setManual((m) => ({ ...m, [c.id]: e.target.value }))} placeholder="0,00" />}</Field>)}
            </div>
          )}
        </CardBody>
      </Card>

      {result && (<>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <div className="rounded-2xl border border-app bg-elevated p-3"><p className="text-xs text-muted">Sugerido (com taxas)</p><Money value={result.total_spent} className="text-lg font-bold" /></div>
          <div className="rounded-2xl border border-app bg-elevated p-3"><p className="text-xs text-muted">Taxas estimadas</p><Money value={result.total_fees} className="text-lg font-bold" /></div>
          <div className="rounded-2xl border border-app bg-elevated p-3"><p className="text-xs text-muted">Saldo restante</p><Money value={result.leftover} className="text-lg font-bold" /><p className="text-[10px] text-muted">fica disponível para o próximo mês</p></div>
          <div className="rounded-2xl border border-app bg-elevated p-3"><p className="text-xs text-muted">Patrimônio projetado</p><Money value={result.projected_total} className="text-lg font-bold" /></div>
        </div>
        {result.warnings.map((w, i) => <Alert key={i} tone="warn">{w}</Alert>)}

        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          {result.classes.filter((c) => c.spent > 0 || c.deficit > 0 || c.notes.length).map((c) => (
            <Card key={c.class_id}>
              <CardHeader title={c.name} subtitle={<>Atual <Pct value={c.current_pct} signed={false} colored={false} /> → projetado <Pct value={c.projected_pct} signed={false} colored={false} /> · meta {formatNumber(c.target_pct, 2)}%</>}
                action={<Money value={c.spent} className="text-base font-bold" />} />
              <CardBody className="space-y-2 pt-2">
                <p className="text-[11px] text-muted">Valor ideal {formatBRL(c.ideal_value, { hidden: hideValues })} · déficit {formatBRL(c.deficit, { hidden: hideValues })}</p>
                {c.assets.map((a) => (
                  <div key={a.asset_id} className="flex items-center justify-between gap-2 rounded-xl bg-muted px-3 py-2 text-sm">
                    <span className="min-w-0"><span className="font-semibold">{a.ticker}</span>
                      <span className="block text-[11px] text-muted">{a.value_based ? 'aplicação por valor' : a.quantity > 0 ? `${formatQty(a.quantity, 8)} × ${formatPrice(a.price)}` : a.note}{a.fees > 0 && ` · taxas ${formatBRL(a.fees)}`}</span></span>
                    <span className="flex items-center gap-2"><Money value={a.total_cost} className="font-semibold" />
                      {(a.quantity > 0 || a.value_based) && a.total_cost > 0 && <Button size="sm" variant="outline" aria-label={`Registrar compra de ${a.ticker}`}
                        onClick={() => { const asset = data.assets.get(a.asset_id); if (asset) setBuy({ asset, quantity: a.value_based ? a.amount : a.quantity, price: a.value_based ? 1 : (a.price ?? 0) }); }}><ShoppingCart className="h-4 w-4" /></Button>}</span>
                  </div>
                ))}
                {c.unassigned_amount > 0 && <div className="rounded-xl border border-dashed border-app px-3 py-2 text-xs">Sugerido para a categoria: <strong>{formatBRL(c.unassigned_amount)}</strong></div>}
                {c.notes.map((n, i) => <p key={i} className="flex gap-1 text-[11px] text-muted"><Info className="mt-0.5 h-3 w-3 shrink-0" />{n}</p>)}
              </CardBody>
            </Card>
          ))}
        </div>

        {result.farthest_assets.length > 0 && (
          <Card>
            <CardHeader title="Ativos mais distantes da meta individual" subtitle="Diferença entre a meta e a participação atual dentro da categoria (p.p.)" />
            <CardBody className="flex flex-wrap gap-2 pt-2">{result.farthest_assets.map((f) => <Badge key={f.ticker} tone={f.gap_pp > 0 ? 'warn' : 'neutral'}>{f.ticker} ({f.class}): {f.gap_pp > 0 ? '+' : ''}{formatNumber(f.gap_pp, 1)} p.p.</Badge>)}</CardBody>
          </Card>
        )}

        <Card>
          <CardHeader title="Como a sugestão foi calculada" />
          <CardBody className="space-y-1.5 pt-2 text-sm text-muted">{result.explanation.map((e, i) => <p key={i}>{i + 1}. {e}</p>)}
            <p className="pt-2 text-xs">Auxílio matemático ao rebalanceamento — não é recomendação de investimento, não garante rentabilidade e não executa ordens.</p></CardBody>
        </Card>
        <div className="flex justify-end"><Button onClick={save} loading={savePlan.isPending}><Save className="h-4 w-4" />Salvar simulação do mês</Button></div>
      </>)}

      <TransactionForm open={!!buy} onOpenChange={(v) => !v && setBuy(null)} transactions={data.transactions} assets={data.assets}
        dividendBalance={model.balances.dividendBalance} cashBalance={model.balances.cash}
        preset={buy ? { type: 'buy', asset: buy.asset, quantity: buy.quantity, unit_price: buy.price } : undefined} />
    </div>
  );
}

function AllocationPanel({ model }: { model: PortfolioModel }) {
  const { hideValues } = usePrefs();
  return (
    <div className="space-y-3">
      {model.allocation.issues.map((i, k) => <Alert key={k} tone="warn">{i}</Alert>)}
      {model.allocation.classes.map((c) => {
        const st = c.target_id ? STATUS[c.status] : null;
        return (
          <Card key={c.name}>
            <CardBody className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2"><span className="h-3 w-3 rounded-full" style={{ background: c.color ?? '#64748b' }} /><span className="font-semibold">{c.name}</span>{st && <Badge tone={st.tone}>{st.label}</Badge>}</div>
                <Money value={c.value} className="font-semibold" />
              </div>
              <div className="relative h-2.5 rounded-full bg-muted">
                <div className={cn('absolute h-full rounded-full', st?.bar ?? 'bg-slate-400')} style={{ width: `${Math.min(100, c.pct)}%` }} />
                {c.target_id && <div className="absolute -top-1 h-4.5 w-0.5 bg-fg" style={{ left: `${Math.min(100, c.target_pct)}%` }} title={`Meta ${c.target_pct}%`} />}
              </div>
              <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-5">
                <span>Atual: <strong>{formatNumber(c.pct)}%</strong></span>
                <span>Meta: <strong>{formatNumber(c.target_pct)}%</strong></span>
                <span>Diferença: <strong className={c.diff_pp < 0 ? 'text-warn' : c.diff_pp > c.tolerance_pct ? 'text-loss' : ''}>{c.diff_pp > 0 ? '+' : ''}{formatNumber(c.diff_pp)} p.p.</strong></span>
                <span>Tolerância: <strong>±{formatNumber(c.tolerance_pct)} p.p.</strong></span>
                <span>Para a meta: <strong>{formatBRL(c.needed_to_target, { hidden: hideValues })}</strong></span>
              </div>
              {c.holdings.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {c.holdings.map((h) => <Badge key={h.asset_id}>{h.ticker} {formatNumber(h.pct_in_class, 1)}%{h.target_pct_in_class != null ? ` / meta ${formatNumber(h.target_pct_in_class, 1)}%` : ''}</Badge>)}
                </div>
              )}
            </CardBody>
          </Card>
        );
      })}
    </div>
  );
}

interface EditableTarget { id?: string; name: string; target: string; tolerance: string; categories: string[]; color: string | null }

function TargetsEditor({ model, data }: { model: PortfolioModel; data: ReturnType<typeof usePortfolioModel>['data'] }) {
  const qc = useQueryClient();
  const { pid } = usePortfolioModel();
  const confirm = useConfirm();
  const [rows, setRows] = useState<EditableTarget[]>([]);
  const [assetPct, setAssetPct] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    setRows(data.targets.map((t) => ({ id: t.id, name: t.name, target: String(t.target_pct).replace('.', ','), tolerance: String(t.tolerance_pct).replace('.', ','), categories: t.allocation_target_categories.map((c) => c.category_id), color: t.color })));
    setAssetPct(Object.fromEntries(data.assetTargets.map((a) => [a.asset_id, String(a.target_pct).replace('.', ',')])));
  }, [data.targets, data.assetTargets]);

  const parsed = rows.map((r) => ({ ...r, t: parseBRNumber(r.target) ?? NaN, tol: parseBRNumber(r.tolerance) ?? NaN }));
  const sumCheck = validateTargets(parsed.map((r) => ({ target_pct: Number.isFinite(r.t) ? r.t : 0 })));
  const usedCats = new Map<string, number>();
  rows.forEach((r, i) => r.categories.forEach((c) => usedCats.set(c, i)));
  const classAssets = (r: EditableTarget) => model.holdings.filter((h) => h.category_id && r.categories.includes(h.category_id));
  const assetIssues = validateAssetTargets(rows.map((r) => ({ name: r.name, asset_targets: classAssets(r).map((h) => parseBRNumber(assetPct[h.asset.id] ?? '') ).filter((x): x is number => x != null) })));

  const splitFiis = () => {
    const i = rows.findIndex((r) => r.categories.length > 1);
    if (i < 0) return;
    const r = rows[i];
    const total = parseBRNumber(r.target) ?? 0;
    const values = r.categories.map((c) => model.holdings.filter((h) => h.category_id === c).reduce((s, h) => s + (h.market_value ?? 0), 0));
    const sum = values.reduce((s, v) => s + v, 0);
    const parts = r.categories.map((c, k) => ({
      name: data.categories.find((x) => x.id === c)?.name ?? 'Categoria',
      target: String(Math.round((sum > 0 ? (total * values[k]) / sum : total / r.categories.length) * 100) / 100).replace('.', ','),
      tolerance: r.tolerance, categories: [c], color: data.categories.find((x) => x.id === c)?.color ?? null,
    }));
    // ajuste de arredondamento para preservar exatamente a meta combinada
    const diff = total - parts.reduce((s, p) => s + (parseBRNumber(p.target) ?? 0), 0);
    parts[0].target = String(Math.round(((parseBRNumber(parts[0].target) ?? 0) + diff) * 100) / 100).replace('.', ',');
    setRows([...rows.slice(0, i), ...parts, ...rows.slice(i + 1)]);
    toast.info('Metas separadas proporcionalmente ao valor atual de cada categoria, preservando a meta combinada. Revise e salve.');
  };

  const save = async () => {
    if (!pid) return;
    if (!sumCheck.ok) { toast.error(sumCheck.message); return; }
    if (parsed.some((r) => !r.name.trim() || !Number.isFinite(r.t) || !Number.isFinite(r.tol) || r.t < 0 || r.t > 100)) { toast.error('Preencha nome, meta (0–100%) e tolerância de todas as linhas.'); return; }
    if (assetIssues.length && !(await confirm({ title: 'Metas individuais não somam 100%', description: assetIssues.map((a) => `${a.name}: ${a.total}%`).join(' · ') + '. Salvar mesmo assim?' }))) return;
    setSaving(true);
    try {
      const keep = new Set(rows.filter((r) => r.id).map((r) => r.id));
      for (const t of data.targets) if (!keep.has(t.id)) await supabase.from('allocation_targets').delete().eq('id', t.id);
      for (const [i, r] of parsed.entries()) {
        const payload = { portfolio_id: pid, name: r.name.trim(), target_pct: r.t, tolerance_pct: r.tol, sort_order: i + 1, color: r.color };
        let id = r.id;
        if (id) { const { error } = await supabase.from('allocation_targets').update(payload).eq('id', id); if (error) throw error; }
        else { const { data: ins, error } = await supabase.from('allocation_targets').insert(payload).select('id').single(); if (error) throw error; id = ins.id; }
        await supabase.from('allocation_target_categories').delete().eq('allocation_target_id', id!);
        if (r.categories.length) {
          await supabase.from('allocation_target_categories').delete().eq('portfolio_id', pid).in('category_id', r.categories);
          const { error } = await supabase.from('allocation_target_categories').insert(r.categories.map((c) => ({ allocation_target_id: id, category_id: c, portfolio_id: pid })));
          if (error) throw error;
        }
      }
      const upserts = Object.entries(assetPct).map(([asset_id, v]) => ({ asset_id, v: parseBRNumber(v) }));
      const del = upserts.filter((u) => u.v == null).map((u) => u.asset_id);
      if (del.length) await supabase.from('asset_targets').delete().eq('portfolio_id', pid).in('asset_id', del);
      const ups = upserts.filter((u) => u.v != null).map((u) => ({ portfolio_id: pid, asset_id: u.asset_id, target_pct: u.v }));
      if (ups.length) { const { error } = await supabase.from('asset_targets').upsert(ups, { onConflict: 'portfolio_id,asset_id' }); if (error) throw error; }
      await Promise.all([['targets'], ['asset-targets']].map((k) => qc.invalidateQueries({ queryKey: k })));
      toast.success('Metas salvas.');
    } catch (e) { toast.error(errorMessage(e)); } finally { setSaving(false); }
  };

  return (
    <div className="space-y-3">
      <Alert tone={sumCheck.ok ? 'gain' : 'loss'}>Soma das metas por categoria: <strong>{formatNumber(sumCheck.total)}%</strong> {sumCheck.ok ? '✓' : '— deve totalizar 100%.'}</Alert>
      {rows.map((r, i) => (
        <Card key={r.id ?? `n${i}`}>
          <CardBody className="space-y-3">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_120px_140px_auto]">
              <Field label="Classe">{(id) => <Input id={id} value={r.name} onChange={(e) => setRows((x) => x.map((y, k) => (k === i ? { ...y, name: e.target.value } : y)))} />}</Field>
              <Field label="Meta (%)">{(id) => <Input id={id} inputMode="decimal" value={r.target} onChange={(e) => setRows((x) => x.map((y, k) => (k === i ? { ...y, target: e.target.value } : y)))} />}</Field>
              <Field label="Tolerância (p.p.)">{(id) => <Input id={id} inputMode="decimal" value={r.tolerance} onChange={(e) => setRows((x) => x.map((y, k) => (k === i ? { ...y, tolerance: e.target.value } : y)))} />}</Field>
              <div className="flex items-end"><Button variant="ghost" size="icon" aria-label="Remover classe" onClick={() => setRows((x) => x.filter((_, k) => k !== i))}><Trash2 className="h-4 w-4" /></Button></div>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {data.categories.map((c) => {
                const on = r.categories.includes(c.id);
                const elsewhere = !on && usedCats.has(c.id);
                return <button key={c.id} type="button" disabled={elsewhere} onClick={() => setRows((x) => x.map((y, k) => (k === i ? { ...y, categories: on ? y.categories.filter((z) => z !== c.id) : [...y.categories, c.id] } : y)))}
                  className={cn('rounded-full border px-2.5 py-1 text-[11px] font-medium transition', on ? 'border-brand-500 bg-brand-500/12 text-brand-700 dark:text-brand-300' : 'border-app text-muted', elsewhere && 'opacity-30')}>{c.name}</button>;
              })}
            </div>
            {classAssets(r).length > 0 && (
              <div className="grid grid-cols-1 gap-2 rounded-xl bg-muted p-3 sm:grid-cols-2 lg:grid-cols-4">
                {classAssets(r).map((h) => (
                  <label key={h.asset.id} className="flex items-center gap-2 text-xs"><AssetLogo asset={h.asset} size={22} /><span className="w-16 font-semibold">{h.asset.ticker}</span>
                    <Input inputMode="decimal" className="h-8 w-20 text-xs" placeholder="meta %" value={assetPct[h.asset.id] ?? ''} onChange={(e) => setAssetPct((m) => ({ ...m, [h.asset.id]: e.target.value }))} aria-label={`Meta de ${h.asset.ticker} na classe`} />%</label>
                ))}
                {(() => { const s = classAssets(r).reduce((t, h) => t + (parseBRNumber(assetPct[h.asset.id] ?? '') ?? 0), 0); return <p className={cn('text-[11px] sm:col-span-2 lg:col-span-4', Math.abs(s - 100) > 0.01 && s > 0 ? 'text-loss' : 'text-muted')}>Metas individuais: {formatNumber(s)}% {s > 0 && Math.abs(s - 100) > 0.01 ? '(devem somar 100%)' : ''}</p>; })()}
              </div>
            )}
          </CardBody>
        </Card>
      ))}
      <div className="flex flex-wrap justify-between gap-2">
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={() => setRows((x) => [...x, { name: 'Nova classe', target: '0', tolerance: '2', categories: [], color: null }])}><Plus className="h-4 w-4" />Classe</Button>
          {rows.some((r) => r.categories.length > 1) && <Button variant="outline" size="sm" onClick={splitFiis}><Split className="h-4 w-4" />Separar categorias agrupadas</Button>}
        </div>
        <Button onClick={save} loading={saving}><Save className="h-4 w-4" />Salvar metas</Button>
      </div>
    </div>
  );
}

function History({ data, pid }: { data: ReturnType<typeof usePortfolioModel>['data']; pid: string | null }) {
  const plans = useMonthlyContributions(pid);
  const executed = useMemo(() => new Map(monthlyContributions(data.transactions).map((m) => [m.month, m])), [data.transactions]);
  if (!plans.data?.length && !executed.size) return <Card><EmptyState icon={<Calculator className="h-5 w-5" />} title="Sem histórico de aportes" /></Card>;
  const months = [...new Set([...(plans.data ?? []).map((p) => monthKey(p.month)), ...executed.keys()])].sort().reverse().slice(0, 24);
  return (
    <Card className="divide-y divide-[var(--border)]">
      {months.map((m) => {
        const p = plans.data?.find((x) => monthKey(x.month) === m);
        const e = executed.get(m);
        const pct = p && Number(p.planned_amount) > 0 ? ((e?.contributions ?? 0) / Number(p.planned_amount)) * 100 : null;
        return (
          <div key={m} className="space-y-1.5 px-4 py-3 text-sm">
            <div className="flex justify-between"><span className="font-semibold capitalize">{monthLabel(m, false)}</span><span className="text-xs text-muted">{p ? `planejado ${formatBRL(Number(p.planned_amount))} (${({ smart: 'inteligente', fixed: 'fixa', manual: 'manual' } as Record<string, string>)[p.strategy]})` : 'sem simulação salva'}</span></div>
            <div className="flex justify-between text-xs"><span>Aportado: <strong>{formatBRL(e?.contributions ?? 0)}</strong>{(e?.reinvested ?? 0) > 0 && ` · reinvestido ${formatBRL(e!.reinvested)}`}</span>{pct != null && <span>{formatNumber(pct, 0)}%</span>}</div>
            {pct != null && <Progress value={pct} />}
          </div>
        );
      })}
    </Card>
  );
}

export default function Contributions() {
  const { model, data, loading, pid } = usePortfolioModel();
  const [params] = useSearchParams();
  if (loading || !model) return <Skeleton className="h-96" />;
  const blocked = data.userAssets.filter((u) => u.blocked_for_contributions).map((u) => data.assets.get(u.asset_id)?.ticker).filter(Boolean);
  return (
    <div>
      <PageHeader title="Aportes e alocação" subtitle="Distribua o aporte do mês de acordo com as suas metas." />
      {blocked.length > 0 && <p className="mb-3 flex items-center gap-1.5 text-xs text-muted"><Ban className="h-3.5 w-3.5 text-warn" />Bloqueados para novos aportes: {blocked.join(', ')}</p>}
      <Tabs defaultValue={params.get('tab') === 'alocacao' ? 'alocacao' : 'aporte'}>
        <TabsList className="mb-4"><TabsTrigger value="aporte">Aporte do mês</TabsTrigger><TabsTrigger value="alocacao">Alocação</TabsTrigger><TabsTrigger value="metas">Metas</TabsTrigger><TabsTrigger value="historico">Histórico</TabsTrigger></TabsList>
        <TabsContent value="aporte"><Simulator model={model} data={data} /></TabsContent>
        <TabsContent value="alocacao"><AllocationPanel model={model} /></TabsContent>
        <TabsContent value="metas"><TargetsEditor model={model} data={data} /></TabsContent>
        <TabsContent value="historico"><History data={data} pid={pid} /></TabsContent>
      </Tabs>
    </div>
  );
}
