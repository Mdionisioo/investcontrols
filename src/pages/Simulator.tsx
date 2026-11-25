import { useMemo, useState } from 'react';
import { usePortfolioModel } from '@/data/model';
import { useLatestIndicators } from '@/data/queries';
import { usePrefs } from '@/state/PrefsProvider';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { Field, Input } from '@/components/ui/input';
import { Alert, Segmented, Switch } from '@/components/ui/misc';
import { PageHeader } from '@/components/common';
import { TimeChart } from '@/components/charts/Charts';
import { formatBRL, formatNumber, parseBRNumber } from '@/lib/format';
import { DEFAULT_SCENARIOS, simulate } from '@domain/simulator.ts';

const HORIZONS = [1, 3, 5, 10, 15, 20];

export default function Simulator() {
  const { model, portfolio } = usePortfolioModel();
  const latest = useLatestIndicators();
  const { hideValues } = usePrefs();
  const [initial, setInitial] = useState<string | null>(null);
  const [monthly, setMonthly] = useState<string | null>(null);
  const [scenario, setScenario] = useState<'conservative' | 'moderate' | 'optimistic' | 'custom'>('moderate');
  const [rates, setRates] = useState<Record<string, string>>(Object.fromEntries(DEFAULT_SCENARIOS.map((s) => [s.key, String(s.annualRatePct).replace('.', ',')])));
  const [custom, setCustom] = useState('10');
  const [years, setYears] = useState('10');
  const [inflation, setInflation] = useState<string | null>(null);
  const [growth, setGrowth] = useState('0');
  const [reinvest, setReinvest] = useState(true);

  const initialV = parseBRNumber(initial ?? String(Math.round((model?.patrimony ?? 0) * 100) / 100).replace('.', ',')) ?? 0;
  const monthlyV = parseBRNumber(monthly ?? String(portfolio?.monthly_contribution ?? 300).replace('.', ',')) ?? 0;
  const infV = parseBRNumber(inflation ?? (latest.data?.IPCA_12M ? formatNumber(latest.data.IPCA_12M.value) : '4,5')) ?? 0;
  const rate = scenario === 'custom' ? parseBRNumber(custom) ?? 0 : parseBRNumber(rates[scenario]) ?? 0;
  const yearsV = Math.min(60, Math.max(1, parseBRNumber(years) ?? 10));
  const base = { initial: initialV, monthly: monthlyV, inflationPct: infV, contributionGrowthPct: parseBRNumber(growth) ?? 0, reinvest };
  const points = useMemo(() => simulate({ ...base, annualRatePct: rate, years: yearsV }), [initialV, monthlyV, infV, growth, reinvest, rate, yearsV]); // eslint-disable-line react-hooks/exhaustive-deps
  const yearly = points.filter((p) => p.month % 12 === 0).map((p) => ({ date: `Ano ${p.year}`, invested: p.invested, earnings: p.earnings, total: p.total, real: p.real }));
  const table = useMemo(() => DEFAULT_SCENARIOS.map((s) => {
    const r = parseBRNumber(rates[s.key]) ?? s.annualRatePct;
    const pts = simulate({ ...base, annualRatePct: r, years: Math.max(...HORIZONS, yearsV) });
    return { ...s, rate: r, at: [...HORIZONS, yearsV].map((h) => pts[h * 12]) };
  }), [rates, initialV, monthlyV, infV, growth, reinvest, yearsV]); // eslint-disable-line react-hooks/exhaustive-deps
  const last = points[points.length - 1];

  return (
    <div className="space-y-4">
      <PageHeader title="Simulador de patrimônio" subtitle="Projeções baseadas em hipóteses editáveis — não são garantia de rentabilidade." />
      <Card><CardBody className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Field label="Patrimônio inicial (R$)" hint="Padrão: patrimônio atual">{(id) => <Input id={id} inputMode="decimal" value={initial ?? String(Math.round((model?.patrimony ?? 0) * 100) / 100).replace('.', ',')} onChange={(e) => setInitial(e.target.value)} />}</Field>
        <Field label="Aporte mensal (R$)">{(id) => <Input id={id} inputMode="decimal" value={monthly ?? String(portfolio?.monthly_contribution ?? 300).replace('.', ',')} onChange={(e) => setMonthly(e.target.value)} />}</Field>
        <Field label="Prazo (anos)">{(id) => <Input id={id} inputMode="numeric" value={years} onChange={(e) => setYears(e.target.value)} />}</Field>
        <Field label="Inflação estimada (% a.a.)" hint={latest.data?.IPCA_12M ? `IPCA 12m (BCB): ${formatNumber(latest.data.IPCA_12M.value)}%` : undefined}>{(id) => <Input id={id} inputMode="decimal" value={inflation ?? (latest.data?.IPCA_12M ? formatNumber(latest.data.IPCA_12M.value) : '4,5')} onChange={(e) => setInflation(e.target.value)} />}</Field>
        <Field label="Aumento anual dos aportes (%)">{(id) => <Input id={id} inputMode="decimal" value={growth} onChange={(e) => setGrowth(e.target.value)} />}</Field>
        <label className="flex items-center justify-between gap-3 self-end rounded-xl bg-muted px-3 py-2.5 text-sm sm:col-span-2 lg:col-span-1"><span>Reinvestir rendimentos</span><Switch checked={reinvest} onCheckedChange={setReinvest} label="Reinvestir" /></label>
      </CardBody></Card>

      <Card>
        <CardHeader title="Cenários (hipóteses)" subtitle={latest.data?.CDI_ANUAL ? `Referência: CDI atual ${formatNumber(latest.data.CDI_ANUAL.value)}% a.a. (BCB)` : undefined} />
        <CardBody className="space-y-3 pt-2">
          <Segmented value={scenario} onChange={setScenario} options={[...DEFAULT_SCENARIOS.map((s) => ({ value: s.key, label: s.label })), { value: 'custom' as const, label: 'Personalizado' }]} />
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
            {DEFAULT_SCENARIOS.map((s) => <Field key={s.key} label={`${s.label} (% a.a.)`}>{(id) => <Input id={id} inputMode="decimal" value={rates[s.key]} onChange={(e) => setRates((r) => ({ ...r, [s.key]: e.target.value }))} />}</Field>)}
            <Field label="Personalizado (% a.a.)">{(id) => <Input id={id} inputMode="decimal" value={custom} onChange={(e) => setCustom(e.target.value)} />}</Field>
          </div>
        </CardBody>
      </Card>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[['Capital investido', last.invested], ['Rendimentos estimados', last.earnings], ['Patrimônio final', last.total], ['Corrigido pela inflação', last.real]].map(([k, v]) => (
          <div key={k as string} className="rounded-2xl border border-app bg-elevated p-3"><p className="text-xs text-muted">{k} em {yearsV} anos</p><p className="tabular text-lg font-bold">{formatBRL(v as number, { hidden: hideValues })}</p></div>
        ))}
      </div>
      <Card><CardHeader title="Projeção" subtitle={`Taxa de ${formatNumber(rate)}% a.a. (hipótese)`} />
        <CardBody><TimeChart data={yearly} xKey="date" height={260} area={false} series={[{ key: 'invested', name: 'Capital investido', color: '#64759c' }, { key: 'earnings', name: 'Rendimentos', color: '#0ea5e9' }, { key: 'total', name: 'Patrimônio final', color: '#10b981' }, { key: 'real', name: 'Corrigido pela inflação', color: '#f59e0b', dashed: true }]} /></CardBody>
      </Card>
      <Card className="overflow-x-auto">
        <table className="w-full min-w-[640px] text-sm">
          <thead className="text-left text-[11px] uppercase text-muted"><tr className="border-b border-app"><th className="px-4 py-2">Cenário</th>{[...HORIZONS, yearsV].map((h, i) => <th key={i} className="px-2 text-right">{i === HORIZONS.length ? `${h} anos (personalizado)` : `${h} ano${h > 1 ? 's' : ''}`}</th>)}</tr></thead>
          <tbody className="divide-y divide-[var(--border)]">{table.map((s) => (
            <tr key={s.key}><td className="px-4 py-2 font-medium">{s.label} <span className="text-xs text-muted">({formatNumber(s.rate)}%)</span></td>{s.at.map((p, i) => <td key={i} className="tabular px-2 text-right">{formatBRL(p?.total ?? null, { hidden: hideValues, compact: true })}<span className="block text-[10px] text-muted">real {formatBRL(p?.real ?? null, { hidden: hideValues, compact: true })}</span></td>)}</tr>
          ))}</tbody>
        </table>
      </Card>
      <Alert tone="info">Capitalização mensal composta: taxa mensal = (1 + taxa anual)^(1/12) − 1; aportes no fim de cada mês; o valor “corrigido pela inflação” está em reais de hoje. Impostos e taxas não são considerados. As taxas dos cenários são hipóteses editáveis e não constituem promessa de retorno.</Alert>
    </div>
  );
}
