import { useMemo, useState } from 'react';
import { Goal, MoreVertical, Pencil, Plus, Trash2, Trophy } from 'lucide-react';
import { toast } from 'sonner';
import { usePortfolioModel } from '@/data/model';
import { useDeleteGoal, useGoals, useSaveGoal } from '@/data/queries';
import type { GoalRow } from '@/data/types';
import { Card, CardBody } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Field, Input, Select } from '@/components/ui/input';
import { Badge, EmptyState, Progress } from '@/components/ui/misc';
import { Dialog, useConfirm } from '@/components/ui/dialog';
import { Menu } from '@/components/ui/menu';
import { Money, PageHeader } from '@/components/common';
import { formatBRL, formatDate, formatNumber, parseBRNumber } from '@/lib/format';
import { errorMessage } from '@/lib/errors';
import { monthsToTarget } from '@domain/simulator.ts';
import { totalsSummary } from '@domain/dividends.ts';
import { addMonths, todayISO } from '@domain/dates.ts';

const KINDS: Record<GoalRow['kind'], string> = {
  net_worth: 'Patrimônio total', invested: 'Valor investido', monthly_dividends: 'Dividendos mensais (média 12m)', emergency_reserve: 'Reserva de emergência', custom: 'Personalizada (valor manual)',
};
const PRESETS = [
  { name: 'Alcançar R$ 10.000 investidos', kind: 'invested', target: 10000 }, { name: 'Alcançar R$ 50.000 investidos', kind: 'invested', target: 50000 },
  { name: 'Alcançar R$ 100.000 investidos', kind: 'invested', target: 100000 }, { name: 'Receber R$ 100 mensais em dividendos', kind: 'monthly_dividends', target: 100 },
  { name: 'Receber R$ 500 mensais em dividendos', kind: 'monthly_dividends', target: 500 }, { name: 'Reserva de emergência', kind: 'emergency_reserve', target: 15000 },
] as const;

export default function Goals() {
  const goals = useGoals();
  const save = useSaveGoal();
  const del = useDeleteGoal();
  const confirm = useConfirm();
  const { model, data, portfolio } = usePortfolioModel();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<GoalRow | null>(null);
  const [f, setF] = useState({ name: '', kind: 'invested' as GoalRow['kind'], target: '', manual: '', date: '' });
  const divAvg = useMemo(() => totalsSummary(data.receipts, todayISO()).avgMonthly12, [data.receipts]);

  const current = (g: GoalRow): number | null => {
    if (!model) return null;
    switch (g.kind) {
      case 'net_worth': return model.patrimony;
      case 'invested': return model.investments;
      case 'monthly_dividends': return divAvg;
      case 'emergency_reserve': return g.manual_current ?? model.balances.cash; // reserva: valor manual ou caixa da carteira
      default: return g.manual_current;
    }
  };
  const openForm = (g?: GoalRow, preset?: (typeof PRESETS)[number]) => {
    setEditing(g ?? null);
    setF(g ? { name: g.name, kind: g.kind, target: String(g.target_amount).replace('.', ','), manual: g.manual_current != null ? String(g.manual_current).replace('.', ',') : '', date: g.target_date ?? '' }
      : { name: preset?.name ?? '', kind: (preset?.kind ?? 'invested') as GoalRow['kind'], target: preset ? String(preset.target) : '', manual: '', date: '' });
    setOpen(true);
  };
  const submit = async () => {
    const target = parseBRNumber(f.target);
    if (!f.name.trim() || !target || target <= 0) { toast.error('Informe nome e valor-alvo.'); return; }
    try {
      await save.mutateAsync({ ...(editing ? { id: editing.id } : {}), name: f.name.trim(), kind: f.kind, target_amount: target, manual_current: parseBRNumber(f.manual), target_date: f.date || null, portfolio_id: null });
      toast.success('Meta salva.'); setOpen(false);
    } catch (e) { toast.error(errorMessage(e)); }
  };

  return (
    <div>
      <PageHeader title="Metas financeiras" subtitle="Progresso calculado com os dados atuais da carteira." actions={<Button size="sm" onClick={() => openForm()}><Plus className="h-4 w-4" />Meta</Button>} />
      {!goals.data?.length ? (
        <Card><EmptyState icon={<Goal className="h-5 w-5" />} title="Nenhuma meta" description="Comece com um dos modelos:" action={<div className="flex flex-wrap justify-center gap-2">{PRESETS.map((p) => <Button key={p.name} size="sm" variant="outline" onClick={() => openForm(undefined, p)}>{p.name}</Button>)}</div>} /></Card>
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {goals.data.map((g) => {
            const cur = current(g);
            const pct = cur != null ? (cur / Number(g.target_amount)) * 100 : 0;
            const remaining = cur != null ? Math.max(0, Number(g.target_amount) - cur) : null;
            let projection: string | null = null;
            if (cur != null && remaining && remaining > 0 && (g.kind === 'invested' || g.kind === 'net_worth')) {
              const m = monthsToTarget({ initial: cur, monthly: Number(portfolio?.monthly_contribution ?? 0), annualRatePct: 10, inflationPct: 0, contributionGrowthPct: 0, reinvest: true }, Number(g.target_amount));
              projection = m != null ? `Estimativa: ${formatDate(addMonths(todayISO(), m))} (aportes de ${formatBRL(Number(portfolio?.monthly_contribution ?? 0))}/mês e hipótese de 10% a.a.)` : 'Não atingida no horizonte simulado com os aportes atuais.';
            }
            return (
              <Card key={g.id}>
                <CardBody className="space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div><p className="font-semibold">{g.name}</p><p className="text-xs text-muted">{KINDS[g.kind]}{g.target_date && ` · prazo ${formatDate(g.target_date)}`}</p></div>
                    <div className="flex items-center gap-1">{(g.achieved_at || pct >= 100) && <Badge tone="gain"><Trophy className="h-3 w-3" />Atingida</Badge>}
                      <Menu trigger={<button className="rounded-lg p-1.5 text-muted hover:bg-muted" aria-label="Ações"><MoreVertical className="h-4 w-4" /></button>} items={[
                        { label: 'Editar', icon: <Pencil className="h-4 w-4" />, onSelect: () => openForm(g) },
                        { label: 'Excluir', icon: <Trash2 className="h-4 w-4" />, destructive: true, onSelect: async () => { if (await confirm({ title: 'Excluir meta?', confirmLabel: 'Excluir', destructive: true })) del.mutate(g.id); } },
                      ]} /></div>
                  </div>
                  <div className="flex items-baseline justify-between"><Money value={cur} className="text-xl font-bold" /><span className="text-xs text-muted">de <Money value={Number(g.target_amount)} /></span></div>
                  <Progress value={pct} tone={pct >= 100 ? 'brand' : 'brand'} />
                  <p className="text-xs text-muted">{formatNumber(Math.min(pct, 999), 1)}% atingido{remaining != null && remaining > 0 && ` · faltam ${formatBRL(remaining)}`}</p>
                  {projection && <p className="text-[11px] text-muted">{projection}</p>}
                  {g.kind === 'monthly_dividends' && <p className="text-[11px] text-muted">Média mensal dos proventos líquidos recebidos nos últimos 12 meses.</p>}
                  {g.kind === 'emergency_reserve' && g.manual_current == null && <p className="text-[11px] text-muted">Usando o saldo em caixa da carteira. Informe um valor manual se a reserva estiver em outra conta.</p>}
                </CardBody>
              </Card>
            );
          })}
        </div>
      )}
      <Dialog open={open} onOpenChange={setOpen} title={editing ? 'Editar meta' : 'Nova meta'} footer={<><Button variant="ghost" onClick={() => setOpen(false)}>Cancelar</Button><Button onClick={submit} loading={save.isPending}>Salvar</Button></>}>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Nome" className="sm:col-span-2">{(id) => <Input id={id} value={f.name} onChange={(e) => setF((s) => ({ ...s, name: e.target.value }))} />}</Field>
          <Field label="Tipo">{(id) => <Select id={id} value={f.kind} onChange={(e) => setF((s) => ({ ...s, kind: e.target.value as GoalRow['kind'] }))}>{Object.entries(KINDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select>}</Field>
          <Field label="Valor-alvo (R$)">{(id) => <Input id={id} inputMode="decimal" value={f.target} onChange={(e) => setF((s) => ({ ...s, target: e.target.value }))} />}</Field>
          {(f.kind === 'custom' || f.kind === 'emergency_reserve') && <Field label="Valor atual (manual)">{(id) => <Input id={id} inputMode="decimal" value={f.manual} onChange={(e) => setF((s) => ({ ...s, manual: e.target.value }))} />}</Field>}
          <Field label="Prazo (opcional)">{(id) => <Input id={id} type="date" value={f.date} onChange={(e) => setF((s) => ({ ...s, date: e.target.value }))} />}</Field>
        </div>
      </Dialog>
    </div>
  );
}
