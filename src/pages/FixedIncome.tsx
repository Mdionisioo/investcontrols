import { useEffect, useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Landmark, MoreVertical, Pencil, Plus, Trash2, Wallet } from 'lucide-react';
import { toast } from 'sonner';
import { usePortfolioModel } from '@/data/model';
import { useBrokers, useCategories, useSaveUserAsset, PORTFOLIO_KEYS } from '@/data/queries';
import type { Asset, FixedIncomeRow } from '@/data/types';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/state/AuthProvider';
import { Card, CardBody } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Field, Input, Select, Textarea } from '@/components/ui/input';
import { Alert, Badge, EmptyState, Skeleton } from '@/components/ui/misc';
import { Dialog, useConfirm } from '@/components/ui/dialog';
import { Menu } from '@/components/ui/menu';
import { Money, PageHeader, Pct } from '@/components/common';
import { AssetPicker } from '@/components/AssetPicker';
import { formatBRL, formatDate, formatNumber, parseBRNumber } from '@/lib/format';
import { errorMessage } from '@/lib/errors';
import { defaultCategoryFor } from '@/data/model';
import { diffDays, todayISO } from '@domain/dates.ts';
import { incomeTaxRate } from '@domain/fixedIncome.ts';

const PRODUCTS: { value: string; label: string; indexer: string; exempt?: boolean; treasury?: boolean }[] = [
  { value: 'cdb', label: 'CDB', indexer: 'cdi' }, { value: 'lci', label: 'LCI', indexer: 'cdi', exempt: true }, { value: 'lca', label: 'LCA', indexer: 'cdi', exempt: true },
  { value: 'cdi_account', label: 'Conta/fundo atrelado ao CDI', indexer: 'cdi' }, { value: 'rdb', label: 'RDB', indexer: 'cdi' }, { value: 'lc', label: 'LC', indexer: 'cdi' },
  { value: 'debenture', label: 'Debênture', indexer: 'ipca' }, { value: 'cri', label: 'CRI', indexer: 'ipca', exempt: true }, { value: 'cra', label: 'CRA', indexer: 'ipca', exempt: true },
  { value: 'treasury_selic', label: 'Tesouro Selic', indexer: 'selic', treasury: true }, { value: 'treasury_ipca', label: 'Tesouro IPCA+', indexer: 'ipca', treasury: true },
  { value: 'treasury_ipca_semiannual', label: 'Tesouro IPCA+ c/ juros semestrais', indexer: 'ipca', treasury: true },
  { value: 'treasury_prefixado', label: 'Tesouro Prefixado', indexer: 'prefixado', treasury: true },
  { value: 'treasury_prefixado_semiannual', label: 'Tesouro Prefixado c/ juros semestrais', indexer: 'prefixado', treasury: true },
  { value: 'treasury_renda', label: 'Tesouro RendA+', indexer: 'ipca', treasury: true }, { value: 'treasury_educa', label: 'Tesouro Educa+', indexer: 'ipca', treasury: true },
  { value: 'other', label: 'Outro', indexer: 'cdi' },
];
const productLabel = (v: string) => PRODUCTS.find((p) => p.value === v)?.label ?? v;

interface FormState {
  product_type: string; institution: string; broker: string; indexer: string; indexer_pct: string; fixed_rate: string;
  application_date: string; maturity_date: string; liquidity: string; liquidity_days: string; tax_regime: string; custody: string;
  amount: string; quantity: string; unit_price: string; name: string; notes: string;
}
const empty: FormState = { product_type: 'cdb', institution: '', broker: '', indexer: 'cdi', indexer_pct: '100', fixed_rate: '', application_date: todayISO(), maturity_date: '', liquidity: 'daily', liquidity_days: '', tax_regime: 'regressive', custody: '0', amount: '', quantity: '', unit_price: '', name: '', notes: '' };

function FixedIncomeForm({ open, onOpenChange, editing }: { open: boolean; onOpenChange: (v: boolean) => void; editing: FixedIncomeRow | null }) {
  const qc = useQueryClient();
  const { user } = useAuth();
  const { pid, data, model } = usePortfolioModel();
  const brokers = useBrokers();
  const categories = useCategories();
  const saveUA = useSaveUserAsset();
  const [f, setF] = useState<FormState>(empty);
  const [bond, setBond] = useState<Asset | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const set = (k: keyof FormState, v: string) => setF((s) => ({ ...s, [k]: v }));
  const product = PRODUCTS.find((p) => p.value === f.product_type)!;
  const asset = editing ? data.assets.get(editing.asset_id) : null;
  const hasKnownApplication = editing ? data.transactions.some((t) => t.asset_id === editing.asset_id && (t.type === 'buy' || (t.type === 'opening_balance' && !t.cost_unknown))) : false;

  useEffect(() => {
    if (!open) return;
    setError(null);
    if (editing) {
      setF({
        ...empty, product_type: editing.product_type, institution: editing.institution ?? '', broker: editing.broker_account_id ?? '',
        indexer: editing.indexer ?? PRODUCTS.find((p) => p.value === editing.product_type)?.indexer ?? 'cdi',
        indexer_pct: editing.indexer_pct != null ? String(editing.indexer_pct).replace('.', ',') : (editing.indexer === 'selic' ? '100' : ''),
        fixed_rate: editing.fixed_rate != null ? String(editing.fixed_rate).replace('.', ',') : '',
        application_date: editing.application_date ?? '', maturity_date: editing.maturity_date ?? '', liquidity: editing.liquidity ?? 'daily',
        liquidity_days: editing.liquidity_days != null ? String(editing.liquidity_days) : '', tax_regime: editing.tax_regime, custody: String(editing.custody_fee_rate ?? 0).replace('.', ','),
        amount: editing.manual_value != null ? String(editing.manual_value).replace('.', ',') : '', notes: editing.notes ?? '', name: asset?.name ?? '',
      });
      setBond(asset?.kind === 'treasury' ? asset : null);
    } else { setF(empty); setBond(null); }
  }, [open, editing, asset]);

  useEffect(() => {
    if (editing) return;
    setF((s) => ({ ...s, indexer: product.indexer, tax_regime: product.exempt ? 'exempt' : 'regressive', custody: product.treasury ? '0,2' : '0', indexer_pct: product.indexer === 'selic' ? '100' : s.indexer_pct }));
  }, [f.product_type]); // eslint-disable-line react-hooks/exhaustive-deps

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!pid || !user) return;
    const pct = parseBRNumber(f.indexer_pct);
    const rate = parseBRNumber(f.fixed_rate);
    const amount = parseBRNumber(f.amount);
    const qty = parseBRNumber(f.quantity);
    const price = parseBRNumber(f.unit_price);
    if (!f.application_date) return setError('Informe a data de aplicação.');
    if ((f.indexer === 'cdi' || f.indexer === 'selic') && !pct) return setError('Informe o percentual do indexador (ex.: 100 para 100% do CDI).');
    if ((f.indexer === 'prefixado' || f.indexer === 'ipca') && rate == null) return setError('Informe a taxa contratada (% a.a.).');
    if (f.maturity_date && f.maturity_date < f.application_date) return setError('O vencimento deve ser posterior à aplicação.');
    const treasuryWithBond = product.treasury && !!bond;
    if (!editing || !hasKnownApplication) {
      if (treasuryWithBond && (!qty || !price)) return setError('Informe a quantidade de títulos e o preço unitário pago.');
      if (!treasuryWithBond && (!amount || amount <= 0)) return setError('Informe o valor aplicado.');
    }
    setSaving(true);
    try {
      let assetId = editing?.asset_id ?? null;
      if (!assetId) {
        if (treasuryWithBond) assetId = bond!.id;
        else {
          const name = f.name.trim() || `${productLabel(f.product_type)} ${f.institution}`.trim();
          const { data: a, error } = await supabase.from('assets').insert({
            owner_id: user.id, ticker: name.toUpperCase().replace(/\s+/g, '-').slice(0, 30) + '-' + Date.now().toString(36).slice(-4),
            name, kind: 'fixed_income', provider: 'manual', currency: 'BRL', min_lot: 0.01, quantity_decimals: 2, maturity_date: f.maturity_date || null,
          }).select('*').single();
          if (error) throw error;
          assetId = a.id;
        }
      }
      const contract = {
        portfolio_id: pid, asset_id: assetId, product_type: f.product_type, institution: f.institution || null, broker_account_id: f.broker || null,
        indexer: f.indexer, indexer_pct: f.indexer === 'cdi' || f.indexer === 'selic' ? pct : null, fixed_rate: rate,
        application_date: f.application_date, maturity_date: f.maturity_date || null, liquidity: f.liquidity, liquidity_days: f.liquidity_days ? Number(f.liquidity_days) : null,
        tax_regime: f.tax_regime, custody_fee_rate: parseBRNumber(f.custody) ?? 0, notes: f.notes || null,
        manual_value: null, manual_value_date: null,
      };
      const { error: cErr } = editing
        ? await supabase.from('fixed_income_positions').update(contract).eq('id', editing.id)
        : await supabase.from('fixed_income_positions').insert(contract);
      if (cErr) throw cErr;
      if (!editing || !hasKnownApplication) {
        // substitui o saldo inicial sem custo (importado) pela aplicação real
        if (editing) await supabase.from('transactions').delete().eq('portfolio_id', pid).eq('asset_id', assetId!).eq('type', 'opening_balance').eq('cost_unknown', true);
        const tx = treasuryWithBond
          ? { portfolio_id: pid, asset_id: assetId, type: 'buy', trade_date: f.application_date, quantity: qty, unit_price: price, broker_account_id: f.broker || null, funding_source: 'new_money', notes: 'Aplicação em título público' }
          : { portfolio_id: pid, asset_id: assetId, type: 'buy', trade_date: f.application_date, quantity: amount, unit_price: 1, broker_account_id: f.broker || null, funding_source: 'new_money', notes: 'Aplicação (quantidade = valor aplicado em R$)' };
        const { error } = await supabase.from('transactions').insert(tx);
        if (error) throw error;
      }
      const assetObj = data.assets.get(assetId!) ?? bond;
      if (assetObj && categories.data) {
        await saveUA.mutateAsync({ asset_id: assetId!, category_id: defaultCategoryFor(assetObj, categories.data, { ...contract, id: '', created_at: '' } as unknown as FixedIncomeRow) });
      }
      await Promise.all([...PORTFOLIO_KEYS, ['fixed-income'], ['indicators']].map((k) => qc.invalidateQueries({ queryKey: k })));
      toast.success(editing ? 'Contrato atualizado.' : 'Aplicação registrada.');
      onOpenChange(false);
    } catch (err) { setError(errorMessage(err)); } finally { setSaving(false); }
  };
  void model;

  return (
    <Dialog open={open} onOpenChange={onOpenChange} wide title={editing ? 'Dados do contrato' : 'Nova aplicação de renda fixa'}
      description="A evolução é calculada pela curva contratada com os indicadores oficiais (BCB). Dados incompletos não geram rendimentos estimados."
      footer={<><Button variant="ghost" onClick={() => onOpenChange(false)}>Cancelar</Button><Button type="submit" form="fi-form" loading={saving}>Salvar</Button></>}>
      <form id="fi-form" onSubmit={submit} className="space-y-3" noValidate>
        {error && <Alert tone="loss">{error}</Alert>}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Field label="Tipo de investimento">{(id) => <Select id={id} value={f.product_type} onChange={(e) => set('product_type', e.target.value)} disabled={!!editing && editing.product_type.startsWith('treasury') !== f.product_type.startsWith('treasury')}>{PRODUCTS.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}</Select>}</Field>
          <Field label="Instituição financeira">{(id) => <Input id={id} value={f.institution} onChange={(e) => set('institution', e.target.value)} placeholder="Ex.: Banco X" />}</Field>
          <Field label="Corretora">{(id) => <Select id={id} value={f.broker} onChange={(e) => set('broker', e.target.value)}><option value="">Não informada</option>{(brokers.data ?? []).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</Select>}</Field>
        </div>
        {product.treasury && !editing && (
          <div><p className="mb-1.5 text-xs font-medium text-muted">Título (Tesouro Direto)</p><AssetPicker value={bond} onChange={setBond} placeholder="Ex.: Tesouro IPCA+ 2035" />
            <p className="mt-1 text-[11px] text-muted">Selecionando o título, a posição é avaliada pelo preço de mercado (PU) publicado pelo Tesouro; a curva contratada é exibida para comparação.</p></div>
        )}
        {!product.treasury && !editing && <Field label="Nome (opcional)">{(id) => <Input id={id} value={f.name} onChange={(e) => set('name', e.target.value)} placeholder={`${productLabel(f.product_type)} ${f.institution}`} />}</Field>}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Field label="Indexador">{(id) => <Select id={id} value={f.indexer} onChange={(e) => set('indexer', e.target.value)}><option value="cdi">CDI</option><option value="selic">Selic</option><option value="ipca">IPCA+</option><option value="prefixado">Prefixado</option></Select>}</Field>
          {(f.indexer === 'cdi' || f.indexer === 'selic') && <Field label={`% do ${f.indexer.toUpperCase()}`}>{(id) => <Input id={id} inputMode="decimal" value={f.indexer_pct} onChange={(e) => set('indexer_pct', e.target.value)} placeholder="100" />}</Field>}
          <Field label={f.indexer === 'ipca' ? 'Taxa real (IPCA + % a.a.)' : f.indexer === 'prefixado' ? 'Taxa prefixada (% a.a.)' : 'Spread adicional (% a.a., opcional)'}>{(id) => <Input id={id} inputMode="decimal" value={f.fixed_rate} onChange={(e) => set('fixed_rate', e.target.value)} />}</Field>
          <Field label="Data de aplicação">{(id) => <Input id={id} type="date" value={f.application_date} max={todayISO()} onChange={(e) => set('application_date', e.target.value)} />}</Field>
          <Field label="Vencimento">{(id) => <Input id={id} type="date" value={f.maturity_date} onChange={(e) => set('maturity_date', e.target.value)} />}</Field>
          <Field label="Liquidez">{(id) => <Select id={id} value={f.liquidity} onChange={(e) => set('liquidity', e.target.value)}><option value="daily">Diária</option><option value="d_plus">D+N</option><option value="at_maturity">No vencimento</option></Select>}</Field>
          <Field label="Tributação">{(id) => <Select id={id} value={f.tax_regime} onChange={(e) => set('tax_regime', e.target.value)}><option value="regressive">IR regressivo (22,5% a 15%)</option><option value="exempt">Isento (PF)</option></Select>}</Field>
          <Field label="Taxa de custódia (% a.a.)" hint={product.treasury ? 'B3: 0,20% a.a.; Tesouro Selic isento até R$ 10 mil.' : undefined}>{(id) => <Input id={id} inputMode="decimal" value={f.custody} onChange={(e) => set('custody', e.target.value)} />}</Field>
          {f.liquidity === 'd_plus' && <Field label="Dias para resgate (D+)">{(id) => <Input id={id} inputMode="numeric" value={f.liquidity_days} onChange={(e) => set('liquidity_days', e.target.value)} />}</Field>}
        </div>
        {(!editing || !hasKnownApplication) && (product.treasury && bond ? (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Quantidade de títulos">{(id) => <Input id={id} inputMode="decimal" value={f.quantity} onChange={(e) => set('quantity', e.target.value)} placeholder="0,01" />}</Field>
            <Field label="Preço de aquisição (PU)">{(id) => <Input id={id} inputMode="decimal" value={f.unit_price} onChange={(e) => set('unit_price', e.target.value)} />}</Field>
          </div>
        ) : (
          <Field label="Valor aplicado (R$)" hint={editing?.manual_value != null ? `Valor informado na planilha: ${formatBRL(Number(editing.manual_value))} — informe o valor efetivamente aplicado.` : undefined}>{(id) => <Input id={id} inputMode="decimal" value={f.amount} onChange={(e) => set('amount', e.target.value)} />}</Field>
        ))}
        <Field label="Observações">{(id) => <Textarea id={id} value={f.notes} onChange={(e) => set('notes', e.target.value)} />}</Field>
      </form>
    </Dialog>
  );
}

function RedeemDialog({ target, onClose }: { target: { row: FixedIncomeRow; asset: Asset; qty: number; gross: number | null; invested: number | null; days: number } | null; onClose: () => void }) {
  const qc = useQueryClient();
  const { pid } = usePortfolioModel();
  const [amount, setAmount] = useState('');
  const [taxes, setTaxes] = useState('');
  const [date, setDate] = useState(todayISO());
  const [saving, setSaving] = useState(false);
  useEffect(() => { if (target) { setAmount(''); setTaxes(''); setDate(todayISO()); } }, [target]);
  if (!target) return null;
  const gross = parseBRNumber(amount);
  const frac = gross && target.gross ? Math.min(1, gross / target.gross) : null;
  const gainPart = frac != null && target.gross != null && target.invested != null ? Math.max(0, (target.gross - target.invested) * frac) : null;
  const irEstimate = gainPart != null && target.row.tax_regime !== 'exempt' ? gainPart * incomeTaxRate(target.days) : 0;
  const save = async () => {
    if (!pid || !gross || !frac) return;
    setSaving(true);
    try {
      const qty = Math.round(target.qty * frac * 1e8) / 1e8;
      const { error } = await supabase.from('transactions').insert({ portfolio_id: pid, asset_id: target.asset.id, type: 'redemption', trade_date: date, quantity: frac >= 0.9999 ? target.qty : qty, gross_amount: gross, taxes: parseBRNumber(taxes) ?? 0, notes: 'Resgate de renda fixa' });
      if (error) throw error;
      await Promise.all(PORTFOLIO_KEYS.map((k) => qc.invalidateQueries({ queryKey: k })));
      toast.success('Resgate registrado.');
      onClose();
    } catch (e) { toast.error(errorMessage(e)); } finally { setSaving(false); }
  };
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()} title={`Resgatar ${target.asset.name}`} description={target.gross != null ? `Valor bruto atual estimado: ${formatBRL(target.gross)}` : 'Valor atual indisponível'}
      footer={<><Button variant="ghost" onClick={onClose}>Cancelar</Button><Button onClick={save} loading={saving} disabled={!frac}>Registrar resgate</Button></>}>
      <div className="space-y-3">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Field label="Data">{(id) => <Input id={id} type="date" value={date} max={todayISO()} onChange={(e) => setDate(e.target.value)} />}</Field>
          <Field label="Valor bruto resgatado (R$)">{(id) => <Input id={id} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />}</Field>
          <Field label="IR/IOF retidos (R$)" hint={irEstimate > 0 ? `Estimativa: ${formatBRL(irEstimate)}` : undefined}>{(id) => <Input id={id} inputMode="decimal" value={taxes} onChange={(e) => setTaxes(e.target.value)} />}</Field>
        </div>
        {frac != null && <p className="text-xs text-muted">Proporção resgatada: {formatNumber(frac * 100)}% da posição. O custo é baixado proporcionalmente (preço médio preservado).</p>}
      </div>
    </Dialog>
  );
}

export default function FixedIncome() {
  const { model, data, loading } = usePortfolioModel();
  const confirm = useConfirm();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<FixedIncomeRow | null>(null);
  const [redeem, setRedeem] = useState<Parameters<typeof RedeemDialog>[0]['target']>(null);
  if (loading || !model) return <Skeleton className="h-96" />;
  const rows = data.fixedIncome;
  const remove = async (r: FixedIncomeRow) => {
    const a = data.assets.get(r.asset_id);
    if (!(await confirm({ title: 'Excluir esta aplicação?', description: `${a?.name}: o contrato e todas as movimentações deste ativo nesta carteira serão excluídos.`, confirmLabel: 'Excluir', destructive: true }))) return;
    try {
      await supabase.from('transactions').delete().eq('portfolio_id', r.portfolio_id).eq('asset_id', r.asset_id);
      await supabase.from('fixed_income_positions').delete().eq('id', r.id);
      await Promise.all([...PORTFOLIO_KEYS, ['fixed-income']].map((k) => qc.invalidateQueries({ queryKey: k })));
      toast.success('Aplicação excluída.');
    } catch (e) { toast.error(errorMessage(e)); }
  };
  const totals = rows.reduce((acc, r) => {
    const h = model.byAsset.get(r.asset_id);
    acc.value += h?.market_value ?? 0;
    acc.net += h?.fixed_income?.net_value ?? h?.market_value ?? 0;
    return acc;
  }, { value: 0, net: 0 });
  return (
    <div>
      <PageHeader title="Renda fixa" subtitle={<>Total avaliado <Money value={totals.value} /> · líquido estimado <Money value={totals.net} /></>}
        actions={<Button size="sm" onClick={() => { setEditing(null); setOpen(true); }}><Plus className="h-4 w-4" />Aplicação</Button>} />
      {rows.length === 0 ? <Card><EmptyState icon={<Landmark className="h-5 w-5" />} title="Nenhuma aplicação de renda fixa" description="Cadastre CDB, LCI, LCA, títulos do Tesouro e investimentos atrelados ao CDI." /></Card> : (
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          {rows.map((r) => {
            const a = data.assets.get(r.asset_id);
            const h = model.byAsset.get(r.asset_id);
            const v = h?.fixed_income;
            const quote = data.quotes.get(r.asset_id);
            const days = r.application_date ? diffDays(r.application_date, todayISO()) : 0;
            const toMaturity = r.maturity_date ? diffDays(todayISO(), r.maturity_date) : null;
            return (
              <Card key={r.id}>
                <CardBody className="space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0"><p className="font-semibold">{a?.name}</p>
                      <p className="text-xs text-muted">{productLabel(r.product_type)}{r.institution && ` · ${r.institution}`} · {r.indexer === 'cdi' || r.indexer === 'selic' ? `${formatNumber(Number(r.indexer_pct ?? 0), 0)}% do ${r.indexer.toUpperCase()}${r.fixed_rate ? ` + ${formatNumber(Number(r.fixed_rate))}%` : ''}` : r.indexer === 'ipca' ? `IPCA + ${r.fixed_rate != null ? formatNumber(Number(r.fixed_rate)) : '?'}%` : r.indexer === 'prefixado' ? `${r.fixed_rate != null ? formatNumber(Number(r.fixed_rate)) : '?'}% a.a.` : '—'}</p></div>
                    <Menu trigger={<button className="rounded-lg p-1.5 text-muted hover:bg-muted" aria-label="Ações"><MoreVertical className="h-4 w-4" /></button>} items={[
                      { label: v?.status === 'curve' ? 'Editar contrato' : 'Completar dados do contrato', icon: <Pencil className="h-4 w-4" />, onSelect: () => { setEditing(r); setOpen(true); } },
                      { label: 'Registrar resgate', icon: <Wallet className="h-4 w-4" />, disabled: !h, onSelect: () => a && h && setRedeem({ row: r, asset: a, qty: h.position.quantity, gross: h.market_value, invested: h.cost_basis, days }) },
                      { label: 'Excluir', icon: <Trash2 className="h-4 w-4" />, destructive: true, onSelect: () => void remove(r) },
                    ]} />
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {v?.status === 'curve' && <Badge tone="info">curva contratada</Badge>}
                    {v?.status === 'manual' && <Badge tone="warn">valor informado manualmente{r.manual_value_date ? ` em ${formatDate(r.manual_value_date)}` : ''}</Badge>}
                    {v?.status === 'incomplete' && <Badge tone="loss">dados incompletos</Badge>}
                    {h?.value_source === 'quote' && <Badge tone="brand">marcação a mercado (Tesouro)</Badge>}
                    {r.tax_regime === 'exempt' && <Badge tone="gain">isento de IR</Badge>}
                    {toMaturity != null && toMaturity <= 30 && toMaturity >= 0 && <Badge tone="warn">vence em {toMaturity} dias</Badge>}
                  </div>
                  {v && v.missing.length > 0 && <Alert tone="warn">Faltam: {v.missing.join(', ')}. Sem esses dados o app não calcula rendimentos.</Alert>}
                  <div className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
                    <div><p className="text-xs text-muted">Aplicado</p>{h?.cost_basis != null ? <Money value={h.cost_basis} /> : <span className="text-xs text-muted">desconhecido</span>}</div>
                    <div><p className="text-xs text-muted">{h?.value_source === 'quote' ? 'Valor de mercado' : 'Valor bruto'}</p><Money value={h?.market_value ?? null} className="font-semibold" /></div>
                    <div><p className="text-xs text-muted">Líquido estimado</p><Money value={v?.net_value ?? null} /></div>
                    {v?.status === 'curve' && <>
                      <div><p className="text-xs text-muted">Rendimento (curva)</p><Money value={v.income} colored signed /></div>
                      <div><p className="text-xs text-muted">Rentabilidade</p><Pct value={v.return_pct} /></div>
                      <div><p className="text-xs text-muted">IR / IOF estimados</p><span className="tabular text-xs"><Money value={v.income_tax} /> / <Money value={v.iof} /></span></div>
                      {h?.value_source === 'quote' && <div><p className="text-xs text-muted">Curva contratada</p><Money value={v.gross_value} /></div>}
                      <div><p className="text-xs text-muted">Estimativa no vencimento</p><Money value={v.maturity_estimate} /></div>
                    </>}
                    <div><p className="text-xs text-muted">Aplicação · vencimento</p><span className="text-xs">{formatDate(r.application_date)} · {formatDate(r.maturity_date)}</span></div>
                  </div>
                  {h?.value_source === 'quote' && quote?.indicators && <p className="text-[11px] text-muted">PU de mercado {formatBRL(Number(quote.price))} (data-base {formatDate(String((quote.indicators as Record<string, unknown>).base_date ?? ''))}, Tesouro Transparente).</p>}
                  {v?.maturity_assumption && <p className="text-[11px] text-muted">{v.maturity_assumption}</p>}
                  {v?.notes.map((n, i) => <p key={i} className="text-[11px] text-muted">{n}</p>)}
                </CardBody>
              </Card>
            );
          })}
        </div>
      )}
      <p className="mt-4 text-[11px] text-muted">Metodologia: CDI/Selic pelas taxas diárias do Banco Central (SGS 12/11) com capitalização composta; prefixados por (1+taxa)^(DU/252) com feriados nacionais; IPCA+ pelo IPCA mensal divulgado (SGS 433) pró-rata por dias úteis + juro real. IR regressivo (22,5%/20%/17,5%/15%) e IOF nos primeiros 30 dias. Títulos do Tesouro selecionados no catálogo também mostram a marcação a mercado (PU).</p>
      <FixedIncomeForm open={open} onOpenChange={setOpen} editing={editing} />
      <RedeemDialog target={redeem} onClose={() => setRedeem(null)} />
    </div>
  );
}
