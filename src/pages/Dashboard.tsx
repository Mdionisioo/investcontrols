import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, CalendarClock, CircleAlert, FileSpreadsheet, Info, PiggyBank, Plus, TrendingUp } from 'lucide-react';
import { usePortfolioModel } from '@/data/model';
import { useSnapshots } from '@/data/queries';
import { inPeriod, monthlyContributions, performanceFromSnapshots, PERIOD_OPTIONS, type Period } from '@/data/analytics';
import { usePrefs } from '@/state/PrefsProvider';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { Alert, Badge, EmptyState, Progress, Segmented, Skeleton } from '@/components/ui/misc';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { AssetLogo, Money, Pct, StatTile } from '@/components/common';
import { BarsChart, DonutChart, LegendList, TimeChart } from '@/components/charts/Charts';
import { formatBRL, formatDate, formatDateTime, formatRelative } from '@/lib/format';
import { groupByMonth, totalsSummary } from '@domain/dividends.ts';
import { addMonths, monthKey, todayISO } from '@domain/dates.ts';

function NoHistory({ since }: { since?: string | null }) {
  return (
    <EmptyState icon={<CalendarClock className="h-5 w-5" />} title="Histórico insuficiente"
      description={since ? `O registro diário do patrimônio começou em ${formatDate(since)}. O gráfico aparece a partir de dois registros — nenhum dado é estimado.` : 'O registro diário do patrimônio é feito automaticamente pelo servidor todas as noites. Ainda não há registros suficientes — nenhum histórico é inventado.'} />
  );
}

export default function Dashboard() {
  const { model, loading, error, data, portfolio, pid } = usePortfolioModel();
  const snapshots = useSnapshots(pid);
  const { hideValues } = usePrefs();
  const [period, setPeriod] = useState<Period>('all');
  const [custom, setCustom] = useState({ from: addMonths(todayISO(), -3), to: todayISO() });

  const perf = useMemo(() => performanceFromSnapshots(snapshots.data ?? [], data.transactions), [snapshots.data, data.transactions]);
  const contrib = useMemo(() => monthlyContributions(data.transactions), [data.transactions]);
  const divMonthly = useMemo(() => groupByMonth(data.receipts), [data.receipts]);
  const div = useMemo(() => totalsSummary(data.receipts, todayISO()), [data.receipts]);

  if (loading || !model) {
    return (
      <div className="space-y-4">
        {error ? <Alert tone="loss" title="Erro ao carregar a carteira">{String((error as Error).message)}</Alert> : null}
        <Skeleton className="h-40 w-full" /><div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{[...Array(4)].map((_, i) => <Skeleton key={i} className="h-24" />)}</div>
      </div>
    );
  }

  const empty = model.holdings.length === 0 && data.transactions.length === 0;
  if (empty) {
    return (
      <Card className="mt-4">
        <EmptyState icon={<PiggyBank className="h-6 w-6" />} title="Sua carteira está vazia"
          description="Importe a sua planilha “Controlador de investimentos” ou registre a primeira movimentação."
          action={<div className="flex flex-wrap justify-center gap-2">
            <Button asChild><Link to="/importar-exportar"><FileSpreadsheet className="h-4 w-4" />Importar planilha</Link></Button>
            <Button asChild variant="outline"><Link to="/movimentacoes?nova=1"><Plus className="h-4 w-4" />Nova movimentação</Link></Button>
          </div>} />
      </Card>
    );
  }

  const b = model.balances;
  const monthKeyNow = monthKey(todayISO());
  const monthContrib = contrib.find((c) => c.month === monthKeyNow)?.net ?? 0;
  const goal = Number(portfolio?.monthly_contribution ?? 0);
  const snaps = inPeriod((snapshots.data ?? []).map((s) => ({ ...s, date: s.date })), period, custom);
  const evolution = snaps.map((s) => ({ date: s.date, total: Number(s.total_value), invested: s.net_contributions != null ? Number(s.net_contributions) : null }));
  const hasInvestedLine = evolution.some((e) => e.invested != null);
  const perfSeries = inPeriod(perf.series, period, custom).map((p) => ({ date: p.date, twr: p.cumulative * 100 }));
  const allocationData = model.allocation.classes.filter((c) => c.value > 0).map((c) => ({ name: c.name, value: c.value, pct: c.pct, color: c.color }));
  const contribPeriod = inPeriod(contrib.map((c) => ({ ...c, date: `${c.month}-28` })), period === '7d' || period === '30d' ? '3m' : period, custom);
  const divPeriod = inPeriod(divMonthly.map((d) => ({ ...d, date: `${d.month}-28` })), period === '7d' || period === '30d' ? '1y' : period, custom);
  const byClassPerf = model.allocation.classes.map((c) => {
    const hs = c.holdings.map((h) => model.byAsset.get(h.asset_id)!).filter(Boolean);
    const withCost = hs.filter((h) => h.cost_basis != null && h.market_value != null);
    const cost = withCost.reduce((s, h) => s + (h.cost_basis ?? 0), 0);
    const pnl = withCost.reduce((s, h) => s + (h.unrealized ?? 0), 0);
    return { name: c.name, ret: cost > 0 ? (pnl / cost) * 100 : null, partial: withCost.length < hs.length };
  }).filter((x) => x.ret != null);

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* Patrimônio */}
      <Card className="overflow-hidden">
        <div className="relative bg-gradient-to-br from-navy-900 via-navy-800 to-brand-900 p-5 text-white sm:p-6">
          <div className="pointer-events-none absolute -right-16 -top-16 h-56 w-56 rounded-full bg-brand-400/20 blur-3xl" aria-hidden />
          <p className="text-xs font-medium uppercase tracking-wider text-white/60">Patrimônio total</p>
          <p className="tabular mt-1 text-3xl font-bold tracking-tight sm:text-4xl">{formatBRL(model.patrimony, { hidden: hideValues })}</p>
          <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
            <span className="text-white/70">Hoje (mercado): <span className={model.dayChange >= 0 ? 'text-emerald-300' : 'text-red-300'}>{formatBRL(model.dayChange, { hidden: hideValues, signed: true })}{model.dayChangePct != null && ` (${model.dayChangePct >= 0 ? '+' : ''}${model.dayChangePct.toFixed(2).replace('.', ',')}%)`}</span></span>
            <span className="text-white/50 text-xs" title={model.lastQuote ? formatDateTime(model.lastQuote) : ''}>Cotações: {model.lastQuote ? `${formatDateTime(model.lastQuote)} (${formatRelative(model.lastQuote)})` : 'ainda não atualizadas'}</span>
          </div>
          <div className="mt-4 grid grid-cols-3 gap-3 border-t border-white/10 pt-4 text-xs">
            <div><p className="text-white/55">Investimentos</p><p className="tabular mt-0.5 text-sm font-semibold">{formatBRL(model.investments, { hidden: hideValues, compact: true })}</p></div>
            <div><p className="text-white/55">Saldo p/ investir</p><p className="tabular mt-0.5 text-sm font-semibold">{formatBRL(b.cash, { hidden: hideValues, compact: true })}</p></div>
            <div><p className="text-white/55">Dividendos disp.</p><p className="tabular mt-0.5 text-sm font-semibold">{formatBRL(b.dividendBalance, { hidden: hideValues, compact: true })}</p></div>
          </div>
        </div>
      </Card>

      {(model.unpriced.length > 0 || model.unknownCostHoldings.length > 0) && (
        <Alert tone="warn" icon={<CircleAlert className="h-4 w-4" />} title="Alguns valores estão incompletos">
          {model.unpriced.length > 0 && <p>{model.unpriced.length} ativo(s) sem cotação válida ({model.unpriced.map((h) => h.asset.ticker).join(', ')}) não entram no patrimônio.</p>}
          {model.unknownCostHoldings.length > 0 && <p>{model.unknownCostHoldings.length} posição(ões) com custo de aquisição desconhecido (saldo inicial importado): lucro e rentabilidade dessas posições não são calculados. <Link to="/movimentacoes?tipo=opening_balance" className="font-semibold underline">Informar custos</Link></p>}
        </Alert>
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile label="Capital próprio" value={b.hasUnknownContribution ? <span className="text-base">Parcial</span> : <Money value={b.netContributions} />}
          sub={b.hasUnknownContribution ? <>Conhecido: <Money value={b.netContributions} /></> : 'aportes − saques'} />
        <StatTile label="Lucro não realizado" value={<Money value={model.unrealized} colored signed />} sub={<>{model.unrealizedPct != null ? <Pct value={model.unrealizedPct} /> : '—'}{model.unrealizedPartial && ' · parcial'}</>} />
        <StatTile label="Lucro realizado" value={<Money value={model.realized} colored signed />} sub={model.realizedComplete ? 'vendas e resgates' : 'parcial (custos desconhecidos)'} />
        <StatTile label="Rentabilidade (TWR)" value={perf.enough && perf.twr != null ? <Pct value={perf.twr * 100} /> : <span className="text-base text-muted">—</span>}
          sub={perf.enough ? <>Mês <Pct value={perf.thisMonth != null ? perf.thisMonth * 100 : null} /> · Ano <Pct value={perf.ytd != null ? perf.ytd * 100 : null} /></> : 'histórico insuficiente'} />
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        {/* Meta mensal */}
        <Card>
          <CardHeader title="Meta mensal de aporte" subtitle={new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric' }).format(new Date())}
            action={<Link to="/aportes" className="text-xs font-semibold text-brand-600 dark:text-brand-400">Simular</Link>} />
          <CardBody className="space-y-2">
            <div className="flex items-baseline justify-between"><Money value={monthContrib} className="text-xl font-bold" /><span className="text-xs text-muted">de <Money value={goal} /></span></div>
            <Progress value={goal > 0 ? (monthContrib / goal) * 100 : 0} />
            <p className="text-xs text-muted">{goal > 0 && monthContrib >= goal ? 'Meta do mês atingida.' : `Faltam ${formatBRL(Math.max(0, goal - monthContrib), { hidden: hideValues })}.`} Reinvestimentos de dividendos não contam como aporte.</p>
          </CardBody>
        </Card>

        {/* Dividendos */}
        <Card>
          <CardHeader title="Dividendos" action={<Link to="/dividendos" className="text-xs font-semibold text-brand-600 dark:text-brand-400">Ver tudo</Link>} />
          <CardBody className="grid grid-cols-2 gap-3 text-sm">
            <div><p className="text-xs text-muted">No mês</p><Money value={div.month} className="font-semibold" /></div>
            <div><p className="text-xs text-muted">No ano</p><Money value={div.year} className="font-semibold" /></div>
            <div><p className="text-xs text-muted">Desde o início</p><Money value={div.total} className="font-semibold" /></div>
            <div><p className="text-xs text-muted">Reinvestidos</p><Money value={b.dividendsReinvested} className="font-semibold" /></div>
          </CardBody>
        </Card>

        {/* Próximos proventos */}
        <Card>
          <CardHeader title="Próximos proventos" subtitle="Anunciados (não inclui estimativas)" />
          <CardBody className="pt-2">
            {div.upcoming.length === 0 ? <p className="py-3 text-xs text-muted">Nenhum provento anunciado. A integração automática depende do plano da API (veja Configurações › Integrações); o cadastro manual está sempre disponível.</p> : (
              <ul className="divide-y divide-[var(--border)]">
                {div.upcoming.slice(0, 4).map((r) => {
                  const a = data.assets.get(r.asset_id);
                  return (
                    <li key={r.id} className="flex items-center justify-between gap-2 py-2 text-sm">
                      <span className="flex items-center gap-2">{a && <AssetLogo asset={a} size={28} />}<span><span className="font-semibold">{a?.ticker}</span><span className="block text-[11px] text-muted">{formatDate(r.payment_date)}</span></span></span>
                      <Money value={Number(r.net_amount)} className="font-semibold" />
                    </li>
                  );
                })}
              </ul>
            )}
          </CardBody>
        </Card>
      </div>

      {/* Filtro de período para os gráficos */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-semibold text-fg">Evolução</h2>
        <Segmented value={period} onChange={setPeriod} options={PERIOD_OPTIONS} size="sm" />
      </div>
      {period === 'custom' && (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <Input type="date" value={custom.from} max={custom.to} onChange={(e) => setCustom((c) => ({ ...c, from: e.target.value }))} className="h-9 w-auto" aria-label="Início do período" />
          <span className="text-muted">até</span>
          <Input type="date" value={custom.to} min={custom.from} onChange={(e) => setCustom((c) => ({ ...c, to: e.target.value }))} className="h-9 w-auto" aria-label="Fim do período" />
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader title="Evolução patrimonial" subtitle={hasInvestedLine ? 'Patrimônio × capital próprio investido' : 'Registros diários do patrimônio'} />
          <CardBody>{evolution.length >= 2 ? (
            <TimeChart data={evolution} series={[{ key: 'total', name: 'Patrimônio', color: '#10b981' }, ...(hasInvestedLine ? [{ key: 'invested', name: 'Capital investido', color: '#64759c', dashed: true }] : [])]} />
          ) : <NoHistory since={snapshots.data?.[0]?.date} />}
            {!hasInvestedLine && evolution.length >= 2 && <p className="mt-2 flex items-center gap-1 text-[11px] text-muted"><Info className="h-3 w-3" />Capital investido não exibido: há posições com custo desconhecido.</p>}
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Distribuição da carteira" subtitle="Por classe de alocação" action={<Link to="/aportes?tab=alocacao" className="text-xs font-semibold text-brand-600 dark:text-brand-400">Metas</Link>} />
          <CardBody className="grid items-center gap-4 sm:grid-cols-2">
            {allocationData.length ? (<>
              <DonutChart data={allocationData} height={190} centerLabel="Investido" centerValue={formatBRL(model.allocation.total, { hidden: hideValues, compact: true })} />
              <LegendList items={allocationData} />
            </>) : <EmptyState title="Sem valores avaliados" description="Aguardando cotações." />}
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Rentabilidade histórica" subtitle="Retorno ponderado pelo tempo (TWR), descontando aportes e saques" />
          <CardBody>{perfSeries.length >= 2 ? <TimeChart data={perfSeries} kind="pct" series={[{ key: 'twr', name: 'Carteira', color: '#10b981' }]} /> : <NoHistory since={perf.start} />}</CardBody>
        </Card>

        <Card>
          <CardHeader title="Evolução dos aportes" subtitle="Capital próprio por mês (reinvestimentos à parte)" />
          <CardBody>{contribPeriod.length ? (
            <BarsChart data={contribPeriod} series={[{ key: 'contributions', name: 'Aportes', color: '#10b981' }, { key: 'reinvested', name: 'Reinvestido', color: '#0ea5e9' }, { key: 'withdrawals', name: 'Saques', color: '#f87171' }]} />
          ) : <EmptyState title="Sem aportes registrados" description="Compras com dinheiro novo e aportes em caixa aparecem aqui." />}</CardBody>
        </Card>

        <Card>
          <CardHeader title="Evolução dos dividendos" subtitle="Proventos líquidos recebidos por mês" />
          <CardBody>{divPeriod.length ? <BarsChart data={divPeriod} series={[{ key: 'net', name: 'Recebido', color: '#10b981' }]} /> : <EmptyState title="Sem proventos recebidos" />}</CardBody>
        </Card>

        <Card>
          <CardHeader title="Desempenho por categoria" subtitle="Lucro não realizado sobre o custo (posições com custo conhecido)" />
          <CardBody>{byClassPerf.length ? (
            <BarsChart data={byClassPerf.map((x) => ({ month: x.name, ret: x.ret }))} kind="pct" series={[{ key: 'ret', name: 'Retorno' }]} />
          ) : <EmptyState icon={<TrendingUp className="h-5 w-5" />} title="Sem custo conhecido" description="Informe os custos de aquisição dos saldos iniciais para ver o desempenho." />}</CardBody>
        </Card>
      </div>

      <Card>
        <CardHeader title="Maiores posições" action={<Link to="/carteira" className="inline-flex items-center gap-1 text-xs font-semibold text-brand-600 dark:text-brand-400">Carteira <ArrowRight className="h-3 w-3" /></Link>} />
        <CardBody className="pt-2">
          <ul className="divide-y divide-[var(--border)]">
            {[...model.holdings].sort((a, c) => (c.market_value ?? 0) - (a.market_value ?? 0)).slice(0, 6).map((h) => (
              <li key={h.asset.id}>
                <Link to={`/carteira/${h.asset.id}`} className="flex items-center justify-between gap-3 py-2.5">
                  <span className="flex min-w-0 items-center gap-3"><AssetLogo asset={h.asset} /><span className="min-w-0"><span className="block truncate text-sm font-semibold">{h.asset.ticker}</span><span className="block truncate text-[11px] text-muted">{h.weight_total != null ? `${h.weight_total.toFixed(1).replace('.', ',')}% da carteira` : 'sem cotação'}</span></span></span>
                  <span className="text-right"><Money value={h.market_value} className="block text-sm font-semibold" />{h.day_change_pct != null ? <Pct value={h.day_change_pct} className="text-[11px]" /> : <Badge>{h.value_source === 'manual' ? 'valor manual' : h.value_source === 'curve' ? 'curva' : '—'}</Badge>}</span>
                </Link>
              </li>
            ))}
          </ul>
        </CardBody>
      </Card>
    </div>
  );
}
