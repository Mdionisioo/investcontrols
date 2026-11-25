import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ChartLine, Info } from 'lucide-react';
import { usePortfolioModel } from '@/data/model';
import { useIndicators, useSnapshots } from '@/data/queries';
import { performanceFromSnapshots, PERIOD_OPTIONS, periodStart, type Period } from '@/data/analytics';
import { supabase } from '@/lib/supabase';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { Alert, EmptyState, Segmented, Skeleton } from '@/components/ui/misc';
import { Input } from '@/components/ui/input';
import { Money, PageHeader, Pct, StatTile } from '@/components/common';
import { BarsChart, TimeChart } from '@/components/charts/Charts';
import { formatDate, formatNumber } from '@/lib/format';
import { annualize, decomposeGrowth, timeWeightedReturn, xirr } from '@domain/performance.ts';
import { externalFlows } from '@domain/cashflows.ts';
import { addMonths, diffDays, monthKey, todayISO } from '@domain/dates.ts';

function useIndexHistory(from: string) {
  return useQuery({
    queryKey: ['index-history', from],
    queryFn: async () => {
      const { data: idx } = await supabase.from('assets').select('id, ticker').eq('kind', 'index');
      const out: Record<string, { date: string; close: number }[]> = {};
      for (const a of idx ?? []) {
        const { data } = await supabase.from('price_history').select('date, close').eq('asset_id', a.id).gte('date', from).order('date').limit(5000);
        out[a.ticker] = (data ?? []).map((r) => ({ date: r.date as string, close: Number(r.close) }));
      }
      return out;
    },
    staleTime: 30 * 60_000,
  });
}

export default function Performance() {
  const { model, data, loading, pid } = usePortfolioModel();
  const snapshots = useSnapshots(pid);
  const [period, setPeriod] = useState<Period>('all');
  const [custom, setCustom] = useState({ from: addMonths(todayISO(), -6), to: todayISO() });
  const firstSnap = snapshots.data?.[0]?.date ?? todayISO();
  const indicators = useIndicators(['CDI', 'SELIC', 'IPCA'], addMonths(firstSnap, -1));
  const indexHist = useIndexHistory(addMonths(firstSnap, -1));

  const flows = useMemo(() => externalFlows(data.transactions), [data.transactions]);
  const view = useMemo(() => {
    const all = (snapshots.data ?? []).map((s) => ({ date: s.date, value: Number(s.total_value) }));
    const start = periodStart(period, custom);
    const end = period === 'custom' ? custom.to : '9999-12-31';
    const pts = all.filter((p) => (!start || p.date >= start) && p.date <= end);
    if (pts.length < 2) return null;
    const twr = timeWeightedReturn(pts, flows);
    const from = pts[0].date, to = pts[pts.length - 1].date;
    const series = twr.series.map((s) => {
      const row: Record<string, number | string | null> = { date: s.date, carteira: s.cumulative * 100 };
      const ind = indicators.data ?? [];
      const acc = (serie: string) => ind.filter((r) => r.series === serie && r.date > from && r.date <= s.date).reduce((a, r) => a * (1 + Number(r.value) / 100), 1) - 1;
      row.cdi = acc('CDI') * 100;
      row.selic = acc('SELIC') * 100;
      const ipca = ind.filter((r) => r.series === 'IPCA' && monthKey(r.date) > monthKey(from) && monthKey(r.date) <= monthKey(s.date));
      row.ipca = ipca.length ? (ipca.reduce((a, r) => a * (1 + Number(r.value) / 100), 1) - 1) * 100 : null;
      for (const [tk, key] of [['IBOV', 'ibov'], ['IFIX', 'ifix']] as const) {
        const hs = indexHist.data?.[tk] ?? [];
        const base = [...hs].reverse().find((h) => h.date <= from) ?? hs.find((h) => h.date >= from);
        const cur = [...hs].reverse().find((h) => h.date <= s.date);
        row[key] = base && cur && cur.date >= base.date ? (cur.close / base.close - 1) * 100 : null;
      }
      return row;
    });
    const last = series[series.length - 1];
    const growth = decomposeGrowth(pts[0].value, pts[pts.length - 1].value, flows, from, to);
    return { pts, twr: twr.twr, series, last, from, to, growth, days: diffDays(from, to) };
  }, [snapshots.data, period, custom, flows, indicators.data, indexHist.data]);

  const xirrInfo = useMemo(() => {
    if (!model) return null;
    const final = model.patrimony;
    const unknown = model.balances.hasUnknownContribution;
    if (!unknown) {
      const cfs = externalFlows(data.transactions).map((f) => ({ date: f.date, amount: -f.amount }));
      if (!cfs.length) return null;
      return { rate: xirr([...cfs, { date: todayISO(), amount: final }]), since: cfs[0].date, basis: 'desde o primeiro aporte' };
    }
    const first = snapshots.data?.[0];
    if (!first || first.date >= todayISO()) return { rate: null, since: null, basis: 'Há custos de aquisição desconhecidos e ainda não há histórico patrimonial suficiente.' };
    const cfs = [{ date: first.date, amount: -Number(first.total_value) }, ...externalFlows(data.transactions).filter((f) => f.date > first.date).map((f) => ({ date: f.date, amount: -f.amount }))];
    return { rate: xirr([...cfs, { date: todayISO(), amount: final }]), since: first.date, basis: `desde o primeiro registro patrimonial (${formatDate(first.date)}), pois há custos de aquisição desconhecidos` };
  }, [model, data.transactions, snapshots.data]);

  const byCategory = useMemo(() => (model?.allocation.classes ?? []).map((c) => {
    const hs = c.holdings.map((h) => model!.byAsset.get(h.asset_id)!).filter((h) => h && h.cost_basis != null && h.market_value != null);
    const cost = hs.reduce((s, h) => s + (h.cost_basis ?? 0), 0);
    const pnl = hs.reduce((s, h) => s + (h.unrealized ?? 0), 0);
    return { month: c.name, ret: cost > 0 ? (pnl / cost) * 100 : null };
  }).filter((x) => x.ret != null), [model]);

  if (loading || !model) return <Skeleton className="h-96" />;
  const perf = performanceFromSnapshots(snapshots.data ?? [], data.transactions);
  const b = model.balances;

  return (
    <div className="space-y-4">
      <PageHeader title="Rentabilidade" subtitle="Valorização de mercado separada dos aportes; métodos TWR e XIRR." />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile label="Patrimônio atual" value={<Money value={model.patrimony} />} />
        <StatTile label="Aportes acumulados" value={<Money value={b.contributions} />} sub={b.hasUnknownContribution ? '+ saldos iniciais com custo desconhecido' : 'capital próprio'} />
        <StatTile label="Retiradas acumuladas" value={<Money value={b.withdrawals + b.dividendsWithdrawn} />} sub={<>proventos retirados: <Money value={b.dividendsWithdrawn} /></>} />
        <StatTile label="Resultado realizado" value={<Money value={model.realized} colored signed />} sub={model.realizedComplete ? 'vendas/resgates' : 'parcial'} />
        <StatTile label="Resultado não realizado" value={<Money value={model.unrealized} colored signed />} sub={model.unrealizedPartial ? 'somente posições com custo conhecido' : <Pct value={model.unrealizedPct} />} />
        <StatTile label="Rentabilidade acumulada (TWR)" value={perf.enough && perf.twr != null ? <Pct value={perf.twr * 100} /> : '—'} sub={perf.start ? `desde ${formatDate(perf.start)}` : 'histórico insuficiente'} />
        <StatTile label="No mês · no ano" value={<span className="text-base"><Pct value={perf.thisMonth != null ? perf.thisMonth * 100 : null} /> · <Pct value={perf.ytd != null ? perf.ytd * 100 : null} /></span>} sub="TWR" />
        <StatTile label="XIRR (a.a.)" value={xirrInfo?.rate != null ? <Pct value={xirrInfo.rate * 100} /> : '—'} sub={xirrInfo?.basis ?? 'sem fluxos'} />
      </div>
      {b.hasUnknownContribution && <Alert tone="info" icon={<Info className="h-4 w-4" />}>Há posições com custo de aquisição desconhecido: a rentabilidade histórica completa desde a compra não é calculada. O TWR usa apenas os registros diários do patrimônio a partir da data em que começaram.</Alert>}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-semibold">Comparação com indicadores</h2>
        <Segmented value={period} onChange={setPeriod} options={PERIOD_OPTIONS} size="sm" />
      </div>
      {period === 'custom' && (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <Input type="date" value={custom.from} onChange={(e) => setCustom((c) => ({ ...c, from: e.target.value }))} className="h-9 w-auto" aria-label="Início" /><span className="text-muted">até</span>
          <Input type="date" value={custom.to} onChange={(e) => setCustom((c) => ({ ...c, to: e.target.value }))} className="h-9 w-auto" aria-label="Fim" />
        </div>
      )}
      <Card>
        <CardHeader title="Rentabilidade acumulada no período" subtitle={view ? `${formatDate(view.from)} a ${formatDate(view.to)} · mesmos períodos para todos os indicadores` : undefined} />
        <CardBody>
          {view ? (<>
            <TimeChart data={view.series} kind="pct" area={false} series={[
              { key: 'carteira', name: 'Carteira (TWR)', color: '#10b981' }, { key: 'cdi', name: 'CDI', color: '#64759c', dashed: true },
              { key: 'selic', name: 'Selic', color: '#94a3c4', dashed: true }, { key: 'ipca', name: 'IPCA', color: '#f59e0b', dashed: true },
              { key: 'ibov', name: 'Ibovespa', color: '#0ea5e9' }, { key: 'ifix', name: 'IFIX', color: '#8b5cf6' },
            ]} height={260} />
            <div className="mt-3 grid grid-cols-3 gap-2 text-xs sm:grid-cols-6">
              {[['Carteira', 'carteira'], ['CDI', 'cdi'], ['Selic', 'selic'], ['IPCA', 'ipca'], ['Ibovespa', 'ibov'], ['IFIX', 'ifix']].map(([l, k]) => (
                <div key={k} className="rounded-xl bg-muted px-2 py-1.5"><p className="text-muted">{l}</p><Pct value={view.last[k] as number | null} /></div>
              ))}
            </div>
            {view.days > 365 && view.twr != null && <p className="mt-2 text-xs text-muted">Anualizado: <Pct value={(annualize(view.twr, view.days) ?? 0) * 100} /></p>}
            <p className="mt-2 text-[11px] text-muted">CDI/Selic: taxas diárias do BCB; IPCA: variação mensal do BCB (meses completos no período); Ibovespa e IFIX: fechamentos da brapi (requer token; o plano gratuito cobre 3 meses de histórico). Índices sem dados no período aparecem como “—”.</p>
          </>) : <EmptyState icon={<ChartLine className="h-5 w-5" />} title="Histórico insuficiente" description="A comparação usa os registros diários do patrimônio gravados pelo servidor. São necessários ao menos dois registros no período — nada é estimado." />}
        </CardBody>
      </Card>

      {view && (
        <Card>
          <CardHeader title="Crescimento no período" subtitle="Separação entre aportes líquidos e resultado de mercado" />
          <CardBody className="grid grid-cols-3 gap-3 text-sm">
            <div><p className="text-xs text-muted">Variação do patrimônio</p><Money value={view.growth.change} colored signed className="font-semibold" /></div>
            <div><p className="text-xs text-muted">Aportes líquidos</p><Money value={view.growth.netFlows} className="font-semibold" /></div>
            <div><p className="text-xs text-muted">Resultado de mercado</p><Money value={view.growth.market} colored signed className="font-semibold" /></div>
          </CardBody>
        </Card>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader title="Rentabilidade mensal (TWR)" />
          <CardBody>{perf.months.length ? <BarsChart data={perf.months.map((m) => ({ month: m.month, ret: m.return * 100 }))} kind="pct" series={[{ key: 'ret', name: 'Retorno' }]} /> : <EmptyState title="Sem meses completos" />}</CardBody>
        </Card>
        <Card>
          <CardHeader title="Desempenho por categoria" subtitle="Lucro não realizado ÷ custo (posições com custo conhecido)" />
          <CardBody>{byCategory.length ? <BarsChart data={byCategory} kind="pct" series={[{ key: 'ret', name: 'Retorno' }]} /> : <EmptyState title="Sem custos conhecidos" />}</CardBody>
        </Card>
      </div>

      <Card>
        <CardHeader title="Desempenho por ativo" />
        <CardBody className="overflow-x-auto pt-2">
          <table className="w-full min-w-[560px] text-sm">
            <thead className="text-left text-[11px] uppercase text-muted"><tr><th className="py-2">Ativo</th><th className="text-right">Custo</th><th className="text-right">Valor</th><th className="text-right">Não realizado</th><th className="text-right">Realizado</th><th className="text-right">Proventos</th></tr></thead>
            <tbody className="divide-y divide-[var(--border)]">
              {[...model.holdings].sort((a, c) => (c.unrealized_pct ?? -1e9) - (a.unrealized_pct ?? -1e9)).map((h) => (
                <tr key={h.asset.id}><td className="py-2 font-medium">{h.asset.ticker}</td>
                  <td className="text-right">{h.cost_basis != null ? <Money value={h.cost_basis} /> : <span className="text-xs text-muted">desconhecido</span>}</td>
                  <td className="text-right"><Money value={h.market_value} /></td>
                  <td className="text-right">{h.unrealized != null ? <><Money value={h.unrealized} colored signed /> <Pct value={h.unrealized_pct} className="text-xs" /></> : '—'}</td>
                  <td className="text-right"><Money value={h.position.realized_result} colored signed /></td>
                  <td className="text-right"><Money value={h.dividends_total} /></td></tr>
              ))}
            </tbody>
          </table>
          <p className="mt-2 text-[11px] text-muted">Rentabilidade “sobre o custo” não considera proventos; o TWR da carteira considera proventos recebidos como parte do patrimônio.</p>
        </CardBody>
      </Card>
      <p className="text-[11px] text-muted">Valores percentuais formatados com {formatNumber(2, 0)} casas decimais. Rentabilidade passada não garante resultados futuros.</p>
    </div>
  );
}
