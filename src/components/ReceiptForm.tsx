// Cadastro/edição de proventos. A quantidade elegível é calculada na data-com a partir das
// movimentações (não na quantidade atual).
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { toast } from 'sonner';
import { usePrefs } from '@/state/PrefsProvider';
import { useSaveReceipt, useSettings } from '@/data/queries';
import type { Asset, DividendReceipt, Transaction } from '@/data/types';
import { errorMessage } from '@/lib/errors';
import { formatBRL, formatQty, parseBRNumber } from '@/lib/format';
import { quantityAt } from '@domain/positions.ts';
import { dedupeKeyForReceipt } from '@domain/dividends.ts';
import { todayISO } from '@domain/dates.ts';
import { Dialog } from './ui/dialog';
import { Button } from './ui/button';
import { Field, Input, Select, Textarea } from './ui/input';
import { Alert } from './ui/misc';

const num = (s: string) => parseBRNumber(s);
const str = (v: number | null | undefined) => (v == null ? '' : String(v).replace('.', ','));

export function ReceiptForm({ open, onOpenChange, assets, transactions, editing, presetAssetId }: {
  open: boolean; onOpenChange: (v: boolean) => void; assets: Asset[]; transactions: Transaction[];
  editing?: DividendReceipt | null; presetAssetId?: string;
}) {
  const { portfolioId } = usePrefs();
  const settings = useSettings();
  const save = useSaveReceipt();
  const [f, setF] = useState({
    asset_id: '', type: 'dividend' as DividendReceipt['type'], status: 'received' as DividendReceipt['status'],
    announcement_date: '', record_date: '', ex_date: '', payment_date: '', received_date: todayISO(),
    eligible_quantity: '', amount_per_share: '', gross_amount: '', withheld_tax: '', notes: '',
  });
  const [qtyTouched, setQtyTouched] = useState(false);
  const [taxTouched, setTaxTouched] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (k: keyof typeof f, v: string) => setF((s) => ({ ...s, [k]: v }));

  useEffect(() => {
    if (!open) return;
    setError(null); setQtyTouched(!!editing); setTaxTouched(!!editing);
    if (editing) {
      setF({
        asset_id: editing.asset_id, type: editing.type, status: editing.status,
        announcement_date: editing.announcement_date ?? '', record_date: editing.record_date ?? '', ex_date: editing.ex_date ?? '',
        payment_date: editing.payment_date ?? '', received_date: editing.received_date ?? '',
        eligible_quantity: str(editing.eligible_quantity), amount_per_share: str(editing.amount_per_share),
        gross_amount: str(editing.gross_amount), withheld_tax: str(editing.withheld_tax), notes: editing.notes ?? '',
      });
    } else {
      const a = assets.find((x) => x.id === presetAssetId);
      setF((s) => ({ ...s, asset_id: presetAssetId ?? '', type: a?.kind === 'fii' ? 'fii_income' : a?.kind === 'fiagro' ? 'fiagro_income' : 'dividend', status: 'received', received_date: todayISO(), payment_date: '', record_date: '', ex_date: '', announcement_date: '', eligible_quantity: '', amount_per_share: '', gross_amount: '', withheld_tax: '', notes: '' }));
    }
  }, [open, editing, presetAssetId, assets]);

  // quantidade elegível na data-com (ou na data de pagamento, se a data-com não for informada)
  const eligibleAuto = useMemo(() => {
    const d = f.record_date || f.ex_date || f.payment_date || f.received_date;
    if (!f.asset_id || !d) return null;
    return quantityAt(f.asset_id, transactions, f.record_date || d);
  }, [f.asset_id, f.record_date, f.ex_date, f.payment_date, f.received_date, transactions]);
  useEffect(() => {
    if (!qtyTouched && eligibleAuto != null) setF((s) => ({ ...s, eligible_quantity: str(eligibleAuto) }));
  }, [eligibleAuto, qtyTouched]);

  const qty = num(f.eligible_quantity);
  const per = num(f.amount_per_share);
  const gross = num(f.gross_amount) ?? (qty != null && per != null ? Math.round(qty * per * 100) / 100 : null);
  const rate = f.type === 'jcp' ? Number(settings.data?.jcp_withholding_rate ?? 0.175) : f.type === 'dividend' ? Number(settings.data?.dividend_withholding_rate ?? 0) : 0;
  const taxAuto = gross != null ? Math.round(gross * rate * 100) / 100 : 0;
  const tax = taxTouched ? num(f.withheld_tax) ?? 0 : taxAuto;
  const net = gross != null ? gross - tax : null;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!portfolioId || !f.asset_id) return setError('Selecione o ativo.');
    if (gross == null || gross < 0) return setError('Informe o valor por cota e a quantidade, ou o valor bruto.');
    if (tax > gross) return setError('Imposto maior que o valor bruto.');
    if (f.status === 'received' && !f.received_date) return setError('Informe a data efetiva de recebimento.');
    if ((f.status === 'announced' || f.status === 'pending') && !f.payment_date) return setError('Informe a data prevista de pagamento.');
    const row = {
      ...(editing ? { id: editing.id } : {}),
      portfolio_id: portfolioId, asset_id: f.asset_id, type: f.type, status: f.status,
      announcement_date: f.announcement_date || null, record_date: f.record_date || null, ex_date: f.ex_date || null,
      payment_date: f.payment_date || null, received_date: f.status === 'received' ? f.received_date || null : null,
      eligible_quantity: qty, amount_per_share: per, gross_amount: gross, withheld_tax: tax, net_amount: net!,
      notes: f.notes.trim() || null,
      ...(editing ? {} : { source: 'manual' as const }),
    };
    const dedupe = editing?.source === 'auto' ? undefined : `manual:${dedupeKeyForReceipt({ ...row, gross_amount: gross })}`;
    try {
      await save.mutateAsync({ ...row, ...(dedupe && !editing ? { dedupe_key: dedupe } : {}) } as Partial<DividendReceipt>);
      toast.success(editing ? 'Provento atualizado.' : 'Provento registrado.');
      onOpenChange(false);
    } catch (err) { setError(errorMessage(err)); }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={editing ? 'Editar provento' : 'Novo provento'} description="Proventos previstos usam a quantidade elegível na data-com."
      footer={<><Button variant="ghost" onClick={() => onOpenChange(false)}>Cancelar</Button><Button type="submit" form="rc-form" loading={save.isPending}>Salvar</Button></>}>
      <form id="rc-form" onSubmit={submit} className="space-y-3" noValidate>
        {error && <Alert tone="loss">{error}</Alert>}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Ativo">{(id) => (
            <Select id={id} value={f.asset_id} onChange={(e) => set('asset_id', e.target.value)} disabled={!!editing}>
              <option value="">Selecione</option>{assets.map((a) => <option key={a.id} value={a.id}>{a.ticker} — {a.name}</option>)}
            </Select>
          )}</Field>
          <Field label="Tipo de provento">{(id) => (
            <Select id={id} value={f.type} onChange={(e) => set('type', e.target.value)}>
              <option value="dividend">Dividendo</option><option value="jcp">Juros sobre capital próprio (JCP)</option>
              <option value="fii_income">Rendimento de FII</option><option value="fiagro_income">Rendimento de FIAGRO</option><option value="other">Outro provento</option>
            </Select>
          )}</Field>
          <Field label="Status">{(id) => (
            <Select id={id} value={f.status} onChange={(e) => set('status', e.target.value)}>
              <option value="announced">Anunciado</option><option value="estimated">Estimado</option><option value="pending">Pendente</option>
              <option value="received">Recebido</option><option value="cancelled">Cancelado</option>
            </Select>
          )}</Field>
          <Field label="Data de anúncio">{(id) => <Input id={id} type="date" value={f.announcement_date} onChange={(e) => set('announcement_date', e.target.value)} />}</Field>
          <Field label="Data-com">{(id) => <Input id={id} type="date" value={f.record_date} onChange={(e) => set('record_date', e.target.value)} />}</Field>
          <Field label="Data-ex">{(id) => <Input id={id} type="date" value={f.ex_date} onChange={(e) => set('ex_date', e.target.value)} />}</Field>
          <Field label="Pagamento previsto">{(id) => <Input id={id} type="date" value={f.payment_date} onChange={(e) => set('payment_date', e.target.value)} />}</Field>
          {f.status === 'received' && <Field label="Recebimento efetivo">{(id) => <Input id={id} type="date" value={f.received_date} max={todayISO()} onChange={(e) => set('received_date', e.target.value)} />}</Field>}
          <Field label="Quantidade elegível" hint={eligibleAuto != null ? `Calculada na data-com: ${formatQty(eligibleAuto)}` : undefined}>{(id) => <Input id={id} inputMode="decimal" value={f.eligible_quantity} onChange={(e) => { setQtyTouched(true); set('eligible_quantity', e.target.value); }} />}</Field>
          <Field label="Valor por cota (R$)">{(id) => <Input id={id} inputMode="decimal" value={f.amount_per_share} onChange={(e) => { set('amount_per_share', e.target.value); set('gross_amount', ''); }} />}</Field>
          <Field label="Valor bruto (R$)" hint={qty != null && per != null ? 'Calculado: qtd × valor por cota' : undefined}>{(id) => <Input id={id} inputMode="decimal" value={f.gross_amount || (gross != null ? str(gross) : '')} onChange={(e) => set('gross_amount', e.target.value)} />}</Field>
          <Field label="Impostos retidos (R$)" hint={!taxTouched && rate > 0 ? `Estimado: ${(rate * 100).toLocaleString('pt-BR')}% (configurável)` : undefined}>{(id) => <Input id={id} inputMode="decimal" value={taxTouched ? f.withheld_tax : str(taxAuto)} onChange={(e) => { setTaxTouched(true); set('withheld_tax', e.target.value); }} />}</Field>
        </div>
        <Field label="Observações">{(id) => <Textarea id={id} value={f.notes} onChange={(e) => set('notes', e.target.value)} />}</Field>
        {net != null && <div className="flex justify-between rounded-xl bg-muted px-4 py-3 text-sm"><span className="text-muted">Valor líquido</span><strong className="tabular">{formatBRL(net)}</strong></div>}
      </form>
    </Dialog>
  );
}
