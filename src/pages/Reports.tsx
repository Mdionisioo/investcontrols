import { useMemo, useState } from 'react';
import { FileBarChart, FileDown, FileSpreadsheet } from 'lucide-react';
import { toast } from 'sonner';
import { usePortfolioModel } from '@/data/model';
import { useGoals, useIndicators, useSnapshots } from '@/data/queries';
import { usePrefs } from '@/state/PrefsProvider';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Alert, Segmented, Skeleton } from '@/components/ui/misc';
import { Money, PageHeader, Pct, TX_LABEL } from '@/components/common';
import { exportPDF, exportXLSX } from '@/features/export/exporters';
import { allocationSheet, holdingsSheet, receiptsSheet, transactionsSheet } from '@/features/export/sheets';
import { formatBRL, formatDate, formatNumber, formatPct, formatQty } from '@/lib/format';
import { errorMessage } from '@/lib/errors';
import { timeWeightedReturn } from '@domain/performance.ts';
import { externalFlows } from '@domain/cashflows.ts';
import { effectiveDate } from '@domain/dividends.ts';
import { addDays, addMonths, monthKey, todayISO } from '@domain/dates.ts';

type Kind = 'month' | 'quarter' | 'semester' | 'year' | 'custom';

function range(kind: Kind, ref: string, custom: { from: string; to: string }): { from: string; to: string; label: string } {
  const [y, m] = ref.split('-').map(Number);
  if (kind === 'month') { const from = `${ref}-01`; return { from, to: addDays(addMonths(from, 1), -1), label: new Date(Date.UTC(y, m - 1, 15)).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric', timeZone: 'UTC' }) }; }
  if (kind === 'quarter') { const q = Math.floor((m - 1) / 3); const from = `${y}-${String(q * 3 + 1).padStart(2, '0')}-01`; return { from, to: addDays(addMonths(from, 3), -1), label: `${q + 1}º trimestre de ${y}` }; }
  if (kind === 'semester') { const s = m <= 6 ? 0 : 1; const from = `${y}-${s ? '07' : '01'}-01`; return { from, to: addDays(addMonths(from, 6), -1), label: `${s + 1}º semestre de ${y}` }; }
  if (kind === 'year') return { from: `${y}-01-01`, to: `${y}-12-31`, label: `Ano de ${y}` };
  return { from: custom.from, to: custom.to, label: `${formatDate(custom.from)} a ${formatDate(custom.to)}` };
}

export default function Reports() {
  const { model, data, loading, pid, portfolio } = usePortfolioModel();
  const snapshots = useSnapshots(pid);
  const goals = useGoals();
  const { hideValues } = usePrefs();
  const [kind, setKind] = useState<Kind>('month');
  const [ref, setRef] = useState(monthKey(todayISO()));
  const [custom, setCustom] = useState({ from: addMonths(todayISO(), -3), to: todayISO() });
  const r = range(kind, ref, custom);
  const end = r.to > todayISO() ? todayISO() : r.to;
  const indicators = useIndicators(['CDI', 'IPCA'], addMonths(r.from, -1));

  const rep = useMemo(() => {
    if (!model) return null;
    const txs = data.transactions.filter((t) => t.trade_date >= r.from && t.trade_date <= end);
    const flows = externalFlows(data.transactions).filter((f) => f.date >= r.from && f.date <= end);
    const contributions = flows.filter((f) => f.amount > 0).reduce((s, f) => s + f.amount, 0);
    const withdrawals = -flows.filter((f) => f.amount < 0).reduce((s, f) => s + f.amount, 0);
    const receipts = data.receipts.filter((x) => x.status === 'received' && (effectiveDate(x) ?? '') >= r.from && (effectiveDate(x) ?? '') <= end);
    const divTotal = receipts.reduce((s, x) => s + Number(x.net_amount), 0);
    const snaps = (snapshots.data ?? []).filter((s) => s.date >= addDays(r.from, -1) && s.date <= end);
    const twr = snaps.length >= 2 ? timeWeightedReturn(snaps.map((s) => ({ date: s.date, value: Number(s.total_value) })), externalFlows(data.transactions)).twr : null;
    const ind = indicators.data ?? [];
    const cdi = ind.filter((x) => x.series === 'CDI' && x.date >= r.from && x.date <= end);
    const ipca = ind.filter((x) => x.series === 'IPCA' && monthKey(x.date) >= monthKey(r.from) && monthKey(x.date) <= monthKey(end));
    const acc = (arr: { value: number }[]) => (arr.length ? (arr.reduce((a, x) => a * (1 + Number(x.value) / 100), 1) - 1) * 100 : null);
    const byAsset = new Map<string, number>();
    for (const x of receipts) byAsset.set(x.asset_id, (byAsset.get(x.asset_id) ?? 0) + Number(x.net_amount));
    return {
      txs, contributions, withdrawals, receipts, divTotal, twr, cdi: acc(cdi), ipca: acc(ipca),
      startValue: snaps[0] ? Number(snaps[0].total_value) : null, endValue: snaps.at(-1) ? Number(snaps.at(-1)!.total_value) : null,
      snapsCount: snaps.length, byAsset: [...byAsset.entries()].sort((a, b) => b[1] - a[1]),
      buys: txs.filter((t) => t.type === 'buy'), sells: txs.filter((t) => t.type === 'sell' || t.type === 'redemption'),
    };
  }, [model, data, r.from, end, snapshots.data, indicators.data]);

  if (loading || !model || !rep) return <Skeleton className="h-96" />;
  const ticker = (id: string | null) => (id ? data.assets.get(id)?.ticker ?? '?' : '—');
  const goalRows = (goals.data ?? []).map((g) => {
    const cur = g.kind === 'net_worth' ? model.patrimony : g.kind === 'invested' ? model.investments : g.manual_current;
    return { name: g.name, cur, target: Number(g.target_amount), pct: cur != null ? (cur / Number(g.target_amount)) * 100 : null };
  });

  const pdf = async () => {
    try {
      await exportPDF(`Relatório — ${r.label}`, portfolio?.name ?? '', [
        ['Período', `${formatDate(r.from)} a ${formatDate(end)}`],
        ['Patrimônio atual', formatBRL(model.patrimony)],
        ['Patrimônio no início / fim do período (registros)', `${formatBRL(rep.startValue)} / ${formatBRL(rep.endValue)}`],
        ['Aportes no período', formatBRL(rep.contributions)], ['Retiradas no período', formatBRL(rep.withdrawals)],
        ['Rentabilidade no período (TWR)', rep.twr != null ? formatPct(rep.twr * 100) : 'histórico insuficiente'],
        ['CDI no período', formatPct(rep.cdi)], ['IPCA no período (meses divulgados)', formatPct(rep.ipca)],
        ['Proventos recebidos', formatBRL(rep.divTotal)],
        ['Resultado não realizado (custo conhecido)', formatBRL(model.unrealized)], ['Resultado realizado (acumulado)', formatBRL(model.realized)],
      ], [
        { title: 'Distribuição da carteira', head: ['Classe', 'Valor', '% atual', '% meta', 'Status'], body: model.allocation.classes.map((c) => [c.name, formatBRL(c.value), formatNumber(c.pct), formatNumber(c.target_pct), { below: 'Abaixo', balanced: 'Equilibrada', above: 'Acima' }[c.status]]) },
        { title: 'Desempenho por ativo', head: ['Ativo', 'Qtd', 'Custo', 'Valor', 'Lucro', 'Rent.'], body: model.holdings.map((h) => [h.asset.ticker, formatQty(h.position.quantity), h.cost_basis != null ? formatBRL(h.cost_basis) : 'desconhecido', formatBRL(h.market_value), h.unrealized != null ? formatBRL(h.unrealized) : '—', formatPct(h.unrealized_pct)]) },
        { title: 'Compras e vendas no período', head: ['Data', 'Tipo', 'Ativo', 'Qtd', 'Valor líquido'], body: [...rep.buys, ...rep.sells].sort((a, b) => a.trade_date.localeCompare(b.trade_date)).map((t) => [formatDate(t.trade_date), t.funding_source === 'dividends' ? 'Reinvestimento' : TX_LABEL[t.type], ticker(t.asset_id), formatQty(Number(t.quantity)), formatBRL(Number(t.net_amount))]) },
        { title: 'Proventos no período', head: ['Ativo', 'Valor líquido'], body: rep.byAsset.map(([id, v]) => [ticker(id), formatBRL(v)]) },
        { title: 'Metas financeiras', head: ['Meta', 'Atual', 'Alvo', '%'], body: goalRows.map((g) => [g.name, formatBRL(g.cur), formatBRL(g.target), formatPct(g.pct)]) },
      ], `relatorio-${r.from}-${end}.pdf`);
    } catch (e) { toast.error(errorMessage(e)); }
  };
  const xlsx = async () => {
    try {
      const catName = (id: string | null) => data.categories.find((c) => c.id === id)?.name ?? '';
      await exportXLSX([holdingsSheet(model, catName), allocationSheet(model), transactionsSheet(rep.txs, data.assets), receiptsSheet(rep.receipts, data.assets)], `relatorio-${r.from}-${end}.xlsx`);
    } catch (e) { toast.error(errorMessage(e)); }
  };

  return (
    <div className="space-y-4">
      <PageHeader title="Relatórios" subtitle={r.label} actions={<><Button size="sm" variant="outline" onClick={xlsx}><FileSpreadsheet className="h-4 w-4" />Excel</Button><Button size="sm" onClick={pdf}><FileDown className="h-4 w-4" />PDF</Button></>} />
      <Card><CardBody className="flex flex-wrap items-center gap-3">
        <Segmented value={kind} onChange={setKind} options={[{ value: 'month', label: 'Mensal' }, { value: 'quarter', label: 'Trimestral' }, { value: 'semester', label: 'Semestral' }, { value: 'year', label: 'Anual' }, { value: 'custom', label: 'Personalizado' }]} />
        {kind !== 'custom' ? <Input type="month" value={ref} onChange={(e) => setRef(e.target.value)} className="h-9 w-auto" aria-label="Mês de referência" /> : (<>
          <Input type="date" value={custom.from} onChange={(e) => setCustom((c) => ({ ...c, from: e.target.value }))} className="h-9 w-auto" aria-label="Início" />
          <Input type="date" value={custom.to} onChange={(e) => setCustom((c) => ({ ...c, to: e.target.value }))} className="h-9 w-auto" aria-label="Fim" /></>)}
      </CardBody></Card>
      {rep.snapsCount < 2 && <Alert tone="info">Há {rep.snapsCount} registro(s) diário(s) do patrimônio neste período — a rentabilidade do período não é calculada sem histórico.</Alert>}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[['Aportes', <Money key="a" value={rep.contributions} />], ['Retiradas', <Money key="b" value={rep.withdrawals} />], ['Proventos recebidos', <Money key="c" value={rep.divTotal} />],
          ['Rentabilidade (TWR)', rep.twr != null ? <Pct key="d" value={rep.twr * 100} /> : '—'], ['CDI no período', <Pct key="e" value={rep.cdi} colored={false} />], ['IPCA no período', <Pct key="f" value={rep.ipca} colored={false} />],
          ['Patrimônio inicial', <Money key="g" value={rep.startValue} />], ['Patrimônio final', <Money key="h" value={rep.endValue} />]].map(([k, v]) => (
          <div key={k as string} className="rounded-2xl border border-app bg-elevated p-3"><p className="text-xs text-muted">{k}</p><div className="text-lg font-bold">{v}</div></div>
        ))}
      </div>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card><CardHeader title="Compras e vendas" subtitle={`${rep.buys.length} compra(s) · ${rep.sells.length} venda(s)/resgate(s)`} />
          <CardBody className="max-h-80 overflow-y-auto pt-2 text-sm">
            {[...rep.buys, ...rep.sells].sort((a, b) => b.trade_date.localeCompare(a.trade_date)).map((t) => <div key={t.id} className="flex justify-between border-b border-app py-1.5"><span>{formatDate(t.trade_date)} · {t.funding_source === 'dividends' ? 'Reinvestimento' : TX_LABEL[t.type]} · {ticker(t.asset_id)}</span><Money value={Number(t.net_amount)} /></div>)}
            {!rep.buys.length && !rep.sells.length && <p className="text-muted">Nenhuma operação no período.</p>}
          </CardBody></Card>
        <Card><CardHeader title="Proventos por ativo" />
          <CardBody className="max-h-80 overflow-y-auto pt-2 text-sm">
            {rep.byAsset.map(([id, v]) => <div key={id} className="flex justify-between border-b border-app py-1.5"><span>{ticker(id)}</span><Money value={v} /></div>)}
            {!rep.byAsset.length && <p className="text-muted">Nenhum provento recebido no período.</p>}
          </CardBody></Card>
        <Card><CardHeader title="Distribuição atual" /><CardBody className="space-y-1 pt-2 text-sm">
          {model.allocation.classes.map((c) => <div key={c.name} className="flex justify-between"><span>{c.name}</span><span className="tabular">{formatBRL(c.value, { hidden: hideValues })} · {formatNumber(c.pct)}% (meta {formatNumber(c.target_pct)}%)</span></div>)}
        </CardBody></Card>
        <Card><CardHeader title="Evolução das metas" /><CardBody className="space-y-1 pt-2 text-sm">
          {goalRows.map((g) => <div key={g.name} className="flex justify-between"><span>{g.name}</span><span className="tabular">{formatPct(g.pct)}</span></div>)}
          {!goalRows.length && <p className="text-muted">Nenhuma meta cadastrada.</p>}
        </CardBody></Card>
      </div>
      <p className="flex items-center gap-1.5 text-[11px] text-muted"><FileBarChart className="h-3.5 w-3.5" />Relatórios usam movimentações, proventos e registros diários do patrimônio; posições e alocação refletem o momento atual.</p>
    </div>
  );
}
