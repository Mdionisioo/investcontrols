import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ArrowLeftRight, MoreVertical, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { usePortfolioModel } from '@/data/model';
import { useBrokers, useDeleteTransaction } from '@/data/queries';
import type { Transaction } from '@/data/types';
import { usePrefs } from '@/state/PrefsProvider';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/input';
import { Badge, EmptyState, Skeleton } from '@/components/ui/misc';
import { Menu } from '@/components/ui/menu';
import { useConfirm } from '@/components/ui/dialog';
import { AssetLogo, Money, PageHeader, TX_LABEL } from '@/components/common';
import { TransactionForm } from '@/components/TransactionForm';
import { formatDate, formatPrice, formatQty, monthLabel } from '@/lib/format';
import { errorMessage } from '@/lib/errors';
import { computePosition } from '@domain/positions.ts';

const TONE: Record<string, 'gain' | 'loss' | 'brand' | 'info' | 'neutral' | 'warn'> = {
  buy: 'brand', sell: 'loss', deposit: 'gain', withdrawal: 'loss', opening_balance: 'info', redemption: 'loss', dividend_withdrawal: 'warn',
};

export default function Transactions() {
  const { model, loading, data } = usePortfolioModel();
  const brokers = useBrokers();
  const del = useDeleteTransaction();
  const confirm = useConfirm();
  const { hideValues } = usePrefs();
  const [params, setParams] = useSearchParams();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Transaction | null>(null);
  const [q, setQ] = useState('');
  const [type, setType] = useState(params.get('tipo') ?? 'all');
  const [year, setYear] = useState('all');

  useEffect(() => {
    if (params.get('nova') === '1') { setEditing(null); setOpen(true); params.delete('nova'); setParams(params, { replace: true }); }
  }, [params, setParams]);

  const brokerName = useMemo(() => new Map((brokers.data ?? []).map((b) => [b.id, b.name])), [brokers.data]);
  const years = useMemo(() => [...new Set(data.transactions.map((t) => t.trade_date.slice(0, 4)))].sort().reverse(), [data.transactions]);
  const filtered = useMemo(() => {
    const t = q.trim().toLowerCase();
    return data.transactions.filter((tx) => {
      const a = tx.asset_id ? data.assets.get(tx.asset_id) : null;
      if (type !== 'all' && (type === 'reinvest' ? !(tx.type === 'buy' && tx.funding_source === 'dividends') : tx.type !== type)) return false;
      if (year !== 'all' && !tx.trade_date.startsWith(year)) return false;
      if (t && !(a?.ticker.toLowerCase().includes(t) || a?.name.toLowerCase().includes(t) || tx.notes?.toLowerCase().includes(t))) return false;
      return true;
    });
  }, [data.transactions, data.assets, q, type, year]);
  const grouped = useMemo(() => {
    const m = new Map<string, Transaction[]>();
    for (const tx of filtered) { const k = tx.trade_date.slice(0, 7); m.set(k, [...(m.get(k) ?? []), tx]); }
    return [...m.entries()];
  }, [filtered]);

  const remove = async (tx: Transaction) => {
    // valida antes: excluir uma compra pode tornar uma venda posterior inválida
    if (tx.asset_id) {
      try { computePosition(tx.asset_id, data.transactions.filter((t) => t.id !== tx.id)); }
      catch (e) { toast.error(`Não é possível excluir: ${(e as Error).message} Ajuste primeiro as vendas posteriores.`); return; }
    }
    const a = tx.asset_id ? data.assets.get(tx.asset_id) : null;
    const ok = await confirm({ title: 'Excluir movimentação?', description: `${TX_LABEL[tx.type]}${a ? ` de ${a.ticker}` : ''} em ${formatDate(tx.trade_date)}. A posição será recalculada a partir das demais movimentações.`, confirmLabel: 'Excluir', destructive: true });
    if (!ok) return;
    try { await del.mutateAsync(tx.id); toast.success('Movimentação excluída; posição recalculada.'); } catch (e) { toast.error(errorMessage(e)); }
  };

  if (loading || !model) return <div className="space-y-3"><Skeleton className="h-10" /><Skeleton className="h-72" /></div>;

  return (
    <div>
      <PageHeader title="Movimentações" subtitle="As movimentações são a fonte dos saldos: posições e preço médio são recalculados automaticamente."
        actions={<Button size="sm" onClick={() => { setEditing(null); setOpen(true); }}><Plus className="h-4 w-4" />Nova</Button>} />

      <div className="mb-3 flex flex-wrap gap-2">
        <div className="relative min-w-[160px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar ativo ou observação" className="pl-9" aria-label="Buscar" />
        </div>
        <Select value={type} onChange={(e) => setType(e.target.value)} className="w-auto" aria-label="Tipo">
          <option value="all">Todos os tipos</option>
          <option value="reinvest">Reinvestimento de dividendos</option>
          {Object.entries(TX_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </Select>
        <Select value={year} onChange={(e) => setYear(e.target.value)} className="w-auto" aria-label="Ano">
          <option value="all">Todos os anos</option>{years.map((y) => <option key={y} value={y}>{y}</option>)}
        </Select>
      </div>

      {grouped.length === 0 ? (
        <Card><EmptyState icon={<ArrowLeftRight className="h-5 w-5" />} title="Nenhuma movimentação" description="Registre compras, vendas, aportes e eventos corporativos." action={<Button onClick={() => { setEditing(null); setOpen(true); }}><Plus className="h-4 w-4" />Nova movimentação</Button>} /></Card>
      ) : grouped.map(([month, list]) => (
        <div key={month} className="mb-4">
          <p className="mb-1.5 px-1 text-xs font-semibold uppercase tracking-wide text-muted">{monthLabel(month, false)}</p>
          <Card className="divide-y divide-[var(--border)]">
            {list.map((tx) => {
              const a = tx.asset_id ? data.assets.get(tx.asset_id) : null;
              const label = tx.type === 'buy' && tx.funding_source === 'dividends' ? 'Reinvestimento' : TX_LABEL[tx.type];
              return (
                <div key={tx.id} className="flex items-center gap-3 px-3.5 py-3">
                  {a ? <AssetLogo asset={a} size={34} /> : <span className="flex h-[34px] w-[34px] items-center justify-center rounded-xl bg-muted text-muted"><ArrowLeftRight className="h-4 w-4" /></span>}
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-sm font-semibold">{a?.ticker ?? 'Caixa'}</span>
                      <Badge tone={tx.funding_source === 'dividends' ? 'info' : TONE[tx.type] ?? 'neutral'}>{label}</Badge>
                      {tx.cost_unknown && <Badge tone="warn">custo desconhecido</Badge>}
                      {tx.import_id && <Badge>importado</Badge>}
                    </div>
                    <p className="truncate text-[11px] text-muted">
                      {formatDate(tx.trade_date)}
                      {tx.quantity != null && ` · ${formatQty(Number(tx.quantity), 8, hideValues)}`}
                      {tx.unit_price != null && ` × ${formatPrice(Number(tx.unit_price), 'BRL', hideValues)}`}
                      {tx.factor != null && ` · fator ${String(tx.factor).replace('.', ',')}`}
                      {Number(tx.fees) > 0 && ` · taxas ${formatPrice(Number(tx.fees), 'BRL', hideValues)}`}
                      {tx.broker_account_id && ` · ${brokerName.get(tx.broker_account_id) ?? ''}`}
                      {tx.to_broker_account_id && ` → ${brokerName.get(tx.to_broker_account_id) ?? ''}`}
                      {tx.notes && ` · ${tx.notes}`}
                    </p>
                  </div>
                  <div className="text-right">{tx.net_amount != null && Number(tx.net_amount) !== 0 ? <Money value={Number(tx.net_amount)} className="text-sm font-semibold" /> : <span className="text-xs text-muted">—</span>}</div>
                  <Menu trigger={<button className="rounded-lg p-1.5 text-muted hover:bg-muted" aria-label="Ações"><MoreVertical className="h-4 w-4" /></button>}
                    items={[
                      { label: 'Editar', icon: <Pencil className="h-4 w-4" />, onSelect: () => { setEditing(tx); setOpen(true); } },
                      { label: 'Excluir', icon: <Trash2 className="h-4 w-4" />, destructive: true, onSelect: () => void remove(tx) },
                    ]} />
                </div>
              );
            })}
          </Card>
        </div>
      ))}

      <TransactionForm open={open} onOpenChange={setOpen} editing={editing} transactions={data.transactions} assets={data.assets}
        dividendBalance={model.balances.dividendBalance} cashBalance={model.balances.cash} />
    </div>
  );
}
