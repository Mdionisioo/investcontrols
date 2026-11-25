// Formulário de movimentações: compras, vendas, aportes, saques, transferências, reinvestimentos,
// bonificações, desdobramentos, grupamentos, amortizações, resgates e saldos iniciais.
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { toast } from 'sonner';
import { usePrefs } from '@/state/PrefsProvider';
import { useBrokers, useCategories, useSaveTransaction, useSaveUserAsset, useUserAssets } from '@/data/queries';
import type { Asset, Transaction } from '@/data/types';
import { defaultCategoryFor } from '@/data/model';
import { errorMessage } from '@/lib/errors';
import { formatBRL, formatQty, parseBRNumber } from '@/lib/format';
import { validateWithTransaction } from '@domain/positions.ts';
import { todayISO } from '@domain/dates.ts';
import { Dialog } from './ui/dialog';
import { Button } from './ui/button';
import { Field, Input, Select, Textarea } from './ui/input';
import { Alert } from './ui/misc';
import { AssetPicker } from './AssetPicker';

type UiType = Transaction['type'] | 'reinvest';

const TYPE_OPTIONS: { value: UiType; label: string; hint: string }[] = [
  { value: 'buy', label: 'Compra', hint: 'Compra de ações, FIIs, cripto, títulos etc.' },
  { value: 'sell', label: 'Venda', hint: 'Usa o preço médio para calcular o resultado realizado.' },
  { value: 'reinvest', label: 'Reinvestimento de dividendos', hint: 'Compra paga com o saldo de proventos (não conta como aporte).' },
  { value: 'deposit', label: 'Aporte em caixa', hint: 'Dinheiro novo depositado na corretora (saldo disponível).' },
  { value: 'withdrawal', label: 'Saque', hint: 'Retirada do saldo em caixa da carteira.' },
  { value: 'transfer', label: 'Transferência entre corretoras', hint: 'Move a custódia; não altera quantidade nem preço médio.' },
  { value: 'bonus', label: 'Bonificação', hint: 'Ações recebidas com custo atribuído pela empresa (pode ser zero).' },
  { value: 'split', label: 'Desdobramento', hint: 'Multiplica a quantidade (ex.: 1 para 2 → fator 2). Custo total inalterado.' },
  { value: 'reverse_split', label: 'Grupamento', hint: 'Divide a quantidade (ex.: 10 para 1 → fator 10). Custo total inalterado.' },
  { value: 'amortization', label: 'Amortização', hint: 'Devolução de capital: reduz o custo da posição.' },
  { value: 'redemption', label: 'Resgate', hint: 'Resgate de renda fixa/fundos (como uma venda).' },
  { value: 'opening_balance', label: 'Saldo inicial', hint: 'Posição já existente; o custo pode ser informado ou marcado como desconhecido.' },
  { value: 'dividend_withdrawal', label: 'Retirada de proventos', hint: 'Saque do saldo de dividendos disponíveis.' },
];

const needsAsset = (t: UiType) => !['deposit', 'withdrawal', 'dividend_withdrawal'].includes(t);
const needsQty = (t: UiType) => ['buy', 'sell', 'reinvest', 'transfer', 'bonus', 'opening_balance', 'redemption'].includes(t);
const needsPrice = (t: UiType) => ['buy', 'sell', 'reinvest', 'bonus', 'opening_balance', 'redemption'].includes(t);
const amountOnly = (t: UiType) => ['deposit', 'withdrawal', 'dividend_withdrawal', 'amortization'].includes(t);

export interface TransactionFormProps {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  transactions: Transaction[];
  assets: Map<string, Asset>;
  dividendBalance: number;
  cashBalance: number;
  editing?: Transaction | null;
  preset?: Partial<{ type: UiType; asset: Asset; quantity: number; unit_price: number; date: string }>;
  onSaved?: (tx: Transaction) => void;
}

export function TransactionForm({ open, onOpenChange, transactions, assets, dividendBalance, cashBalance, editing, preset, onSaved }: TransactionFormProps) {
  const { portfolioId } = usePrefs();
  const brokers = useBrokers();
  const categories = useCategories();
  const userAssets = useUserAssets();
  const save = useSaveTransaction();
  const saveUA = useSaveUserAsset();

  const [type, setType] = useState<UiType>('buy');
  const [asset, setAsset] = useState<Asset | null>(null);
  const [date, setDate] = useState(todayISO());
  const [qty, setQty] = useState('');
  const [price, setPrice] = useState('');
  const [gross, setGross] = useState('');
  const [fees, setFees] = useState('');
  const [taxes, setTaxes] = useState('');
  const [factor, setFactor] = useState('');
  const [funding, setFunding] = useState<'new_money' | 'cash'>('new_money');
  const [costUnknown, setCostUnknown] = useState(false);
  const [broker, setBroker] = useState('');
  const [toBroker, setToBroker] = useState('');
  const [notes, setNotes] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    if (editing) {
      setType(editing.type === 'buy' && editing.funding_source === 'dividends' ? 'reinvest' : editing.type);
      setAsset(editing.asset_id ? assets.get(editing.asset_id) ?? null : null);
      setDate(editing.trade_date);
      setQty(editing.quantity != null ? String(editing.quantity).replace('.', ',') : '');
      setPrice(editing.unit_price != null ? String(editing.unit_price).replace('.', ',') : '');
      setGross(editing.gross_amount != null ? String(editing.gross_amount).replace('.', ',') : '');
      setFees(editing.fees ? String(editing.fees).replace('.', ',') : '');
      setTaxes(editing.taxes ? String(editing.taxes).replace('.', ',') : '');
      setFactor(editing.factor != null ? String(editing.factor).replace('.', ',') : '');
      setFunding(editing.funding_source === 'cash' ? 'cash' : 'new_money');
      setCostUnknown(editing.cost_unknown);
      setBroker(editing.broker_account_id ?? '');
      setToBroker(editing.to_broker_account_id ?? '');
      setNotes(editing.notes ?? '');
    } else {
      setType(preset?.type ?? 'buy'); setAsset(preset?.asset ?? null); setDate(preset?.date ?? todayISO());
      setQty(preset?.quantity != null ? String(preset.quantity).replace('.', ',') : '');
      setPrice(preset?.unit_price != null ? String(preset.unit_price).replace('.', ',') : '');
      setGross(''); setFees(''); setTaxes(''); setFactor(''); setFunding('new_money'); setCostUnknown(false); setNotes(''); setToBroker('');
    }
  }, [open, editing, preset, assets]);

  const existingUA = asset ? userAssets.data?.find((u) => u.asset_id === asset.id) : undefined;
  useEffect(() => {
    if (asset && categories.data) setCategoryId(existingUA?.category_id ?? defaultCategoryFor(asset, categories.data) ?? '');
  }, [asset, categories.data, existingUA?.category_id]);

  const nQty = parseBRNumber(qty);
  const nPrice = parseBRNumber(price);
  const nGross = parseBRNumber(gross) ?? (nQty != null && nPrice != null ? nQty * nPrice : null);
  const nFees = parseBRNumber(fees) ?? 0;
  const nTaxes = parseBRNumber(taxes) ?? 0;
  const isOut = ['sell', 'redemption', 'deposit', 'amortization'].includes(type);
  const net = nGross == null ? null : isOut ? nGross - nFees - nTaxes : ['withdrawal', 'dividend_withdrawal'].includes(type) ? nGross : nGross + nFees + nTaxes;

  const candidate = useMemo((): Transaction | null => {
    if (!portfolioId) return null;
    const realType = type === 'reinvest' ? 'buy' : type;
    return {
      id: editing?.id ?? 'novo',
      portfolio_id: portfolioId,
      asset_id: needsAsset(type) ? asset?.id ?? null : null,
      broker_account_id: broker || null,
      to_broker_account_id: type === 'transfer' ? toBroker || null : null,
      type: realType,
      trade_date: date,
      quantity: needsQty(type) ? nQty : null,
      unit_price: needsPrice(type) && !(type === 'opening_balance' && costUnknown) ? nPrice : null,
      gross_amount: type === 'opening_balance' && costUnknown ? null : (needsPrice(type) || amountOnly(type) ? nGross : null),
      fees: type === 'opening_balance' && costUnknown ? 0 : nFees,
      taxes: type === 'opening_balance' && costUnknown ? 0 : nTaxes,
      net_amount: type === 'opening_balance' && costUnknown ? null : net,
      funding_source: type === 'buy' ? funding : type === 'reinvest' ? 'dividends' : null,
      factor: type === 'split' || type === 'reverse_split' ? parseBRNumber(factor) : null,
      cost_unknown: type === 'opening_balance' && costUnknown,
      notes: notes.trim() || null,
      created_at: editing?.created_at ?? new Date().toISOString(),
    };
  }, [portfolioId, type, asset, broker, toBroker, date, nQty, nPrice, nGross, nFees, nTaxes, net, funding, factor, costUnknown, notes, editing]);

  const validate = (): string | null => {
    if (!candidate) return 'Selecione uma carteira.';
    if (!date) return 'Informe a data.';
    if (date > todayISO()) return 'A data não pode estar no futuro.';
    if (needsAsset(type) && !asset) return 'Selecione o ativo.';
    if (needsQty(type) && (!nQty || nQty <= 0)) return 'Informe uma quantidade maior que zero.';
    if (needsPrice(type) && !(type === 'opening_balance' && costUnknown) && type !== 'bonus' && (nGross == null || nGross <= 0)) return 'Informe o preço unitário ou o valor bruto.';
    if (amountOnly(type) && (nGross == null || nGross <= 0)) return 'Informe o valor.';
    if ((type === 'split' || type === 'reverse_split') && (!candidate.factor || candidate.factor <= 0)) return 'Informe o fator (ex.: 2 para desdobramento 1:2).';
    if (type === 'transfer' && (!broker || !toBroker || broker === toBroker)) return 'Informe corretoras de origem e destino diferentes.';
    if (net != null && net < 0) return 'Taxas e impostos superam o valor bruto.';
    if (needsAsset(type)) {
      const v = validateWithTransaction(transactions, candidate, editing?.id);
      if (!v.ok) return `Operação inválida: ${v.error}`;
    }
    if (type === 'reinvest' || type === 'dividend_withdrawal') {
      const previous = editing && (editing.funding_source === 'dividends' || editing.type === 'dividend_withdrawal') ? Number(editing.net_amount ?? 0) : 0;
      if ((net ?? 0) > dividendBalance + previous + 0.005) return `Saldo de dividendos insuficiente (disponível: ${formatBRL(dividendBalance + previous)}).`;
    }
    return null;
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const problem = validate();
    if (problem) { setError(problem); return; }
    setError(null);
    const { id: _id, created_at: _c, ...row } = candidate!;
    void _id; void _c;
    try {
      const saved = await save.mutateAsync({ ...(editing ? { id: editing.id } : {}), ...row } as Partial<Transaction>);
      if (asset && categoryId && categoryId !== existingUA?.category_id) {
        await saveUA.mutateAsync({ asset_id: asset.id, category_id: categoryId });
      }
      toast.success(editing ? 'Movimentação atualizada; posição recalculada.' : 'Movimentação registrada.');
      onSaved?.(saved as Transaction);
      onOpenChange(false);
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  const typeInfo = TYPE_OPTIONS.find((t) => t.value === type);
  const qtyDecimals = asset?.quantity_decimals ?? 8;

  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={editing ? 'Editar movimentação' : 'Nova movimentação'} description={typeInfo?.hint}
      footer={<>
        <Button variant="ghost" onClick={() => onOpenChange(false)}>Cancelar</Button>
        <Button type="submit" form="tx-form" loading={save.isPending}>{editing ? 'Salvar alterações' : 'Registrar'}</Button>
      </>}>
      <form id="tx-form" onSubmit={submit} className="space-y-4" noValidate>
        {error && <Alert tone="loss">{error}</Alert>}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Tipo de movimentação">{(id) => (
            <Select id={id} value={type} onChange={(e) => setType(e.target.value as UiType)} disabled={!!editing && editing.type !== 'buy'}>
              {TYPE_OPTIONS.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
            </Select>
          )}</Field>
          <Field label="Data">{(id) => <Input id={id} type="date" value={date} max={todayISO()} onChange={(e) => setDate(e.target.value)} />}</Field>
        </div>

        {needsAsset(type) && (
          <div>
            <p className="mb-1.5 text-xs font-medium text-muted">Ativo</p>
            <AssetPicker value={asset} onChange={setAsset} />
            {asset && categories.data && (
              <div className="mt-2">
                <Field label="Categoria do ativo" hint="Usada na alocação e nas metas.">{(id) => (
                  <Select id={id} value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
                    {categories.data.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </Select>
                )}</Field>
              </div>
            )}
          </div>
        )}

        {needsQty(type) && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Quantidade" hint={asset?.kind === 'crypto' ? 'Até 8 casas decimais.' : undefined}>{(id) => <Input id={id} inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value)} placeholder="0" />}</Field>
            {needsPrice(type) && !(type === 'opening_balance' && costUnknown) && (
              <Field label={type === 'bonus' ? 'Custo atribuído por ação (R$)' : 'Preço unitário (R$)'}>{(id) => <Input id={id} inputMode="decimal" value={price} onChange={(e) => { setPrice(e.target.value); setGross(''); }} placeholder="0,00" />}</Field>
            )}
          </div>
        )}

        {type === 'opening_balance' && (
          <label className="flex items-start gap-2 rounded-xl bg-muted p-3 text-sm">
            <input type="checkbox" checked={costUnknown} onChange={(e) => setCostUnknown(e.target.checked)} className="mt-1 accent-emerald-600" />
            <span><span className="font-medium">Custo de aquisição desconhecido</span><span className="block text-xs text-muted">A posição entra na carteira sem preço médio; lucro e rentabilidade dessa parte não serão calculados até você informar o custo.</span></span>
          </label>
        )}

        {(type === 'split' || type === 'reverse_split') && (
          <Field label="Fator" hint={type === 'split' ? 'Ex.: cada 1 ação vira 2 → fator 2.' : 'Ex.: cada 10 ações viram 1 → fator 10.'}>{(id) => <Input id={id} inputMode="decimal" value={factor} onChange={(e) => setFactor(e.target.value)} />}</Field>
        )}

        {(amountOnly(type) || (needsPrice(type) && !(type === 'opening_balance' && costUnknown))) && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Field label={amountOnly(type) ? 'Valor (R$)' : 'Valor bruto (R$)'} hint={!amountOnly(type) && nQty && nPrice ? 'Calculado: qtd × preço' : undefined}>{(id) => (
              <Input id={id} inputMode="decimal" value={gross || (amountOnly(type) || nGross == null ? gross : String(Math.round(nGross * 100) / 100).replace('.', ','))} onChange={(e) => setGross(e.target.value)} placeholder="0,00" />
            )}</Field>
            {!['withdrawal', 'dividend_withdrawal'].includes(type) && (<>
              <Field label="Taxas e corretagem">{(id) => <Input id={id} inputMode="decimal" value={fees} onChange={(e) => setFees(e.target.value)} placeholder="0,00" />}</Field>
              <Field label="Impostos">{(id) => <Input id={id} inputMode="decimal" value={taxes} onChange={(e) => setTaxes(e.target.value)} placeholder="0,00" />}</Field>
            </>)}
          </div>
        )}

        {type === 'buy' && (
          <Field label="Origem do dinheiro" hint="Dinheiro novo conta como aporte de capital próprio; o saldo em caixa já foi contado quando depositado.">{(id) => (
            <Select id={id} value={funding} onChange={(e) => setFunding(e.target.value as 'new_money' | 'cash')}>
              <option value="new_money">Novo aporte (capital próprio)</option>
              <option value="cash">Saldo em caixa da carteira ({formatBRL(cashBalance)})</option>
            </Select>
          )}</Field>
        )}
        {type === 'reinvest' && <Alert tone="info">Saldo de dividendos disponível: <strong>{formatBRL(dividendBalance)}</strong>. Esta compra será vinculada à carteira de dividendos e não conta como novo aporte.</Alert>}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label={type === 'transfer' ? 'Corretora de origem' : 'Corretora / instituição'}>{(id) => (
            <Select id={id} value={broker} onChange={(e) => setBroker(e.target.value)}>
              <option value="">Não informada</option>
              {(brokers.data ?? []).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </Select>
          )}</Field>
          {type === 'transfer' && (
            <Field label="Corretora de destino">{(id) => (
              <Select id={id} value={toBroker} onChange={(e) => setToBroker(e.target.value)}>
                <option value="">Selecione</option>
                {(brokers.data ?? []).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </Select>
            )}</Field>
          )}
        </div>
        {!brokers.data?.length && <p className="-mt-2 text-[11px] text-muted">Cadastre corretoras em Configurações › Corretoras.</p>}

        <Field label="Observações">{(id) => <Textarea id={id} value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={2000} />}</Field>

        {net != null && !(type === 'opening_balance' && costUnknown) && (
          <div className="flex items-center justify-between rounded-xl bg-muted px-4 py-3 text-sm">
            <span className="text-muted">{isOut ? 'Valor líquido recebido' : 'Valor líquido (custo total)'}</span>
            <span className="tabular font-bold">{formatBRL(net)}</span>
          </div>
        )}
        {needsQty(type) && nQty != null && nQty > 0 && asset && <p className="text-[11px] text-muted">Quantidade: {formatQty(nQty, qtyDecimals)} {asset.ticker}.</p>}
      </form>
    </Dialog>
  );
}
