import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Legend, Line, LineChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { usePrefs } from '@/state/PrefsProvider';
import { formatBRL, formatDate, monthLabel } from '@/lib/format';
import { ChartTooltip, CHART_COLORS } from './ChartTooltip';

const axisMoney = (hidden: boolean) => (v: number) => (hidden ? '•••' : formatBRL(v, { compact: true }).replace('R$', '').trim());
const shortDate = (d: string) => (d.length === 7 ? monthLabel(d) : formatDate(d).slice(0, 5));

export interface SeriesDef { key: string; name: string; color?: string; dashed?: boolean }

export function TimeChart({ data, series, height = 220, kind = 'money', xKey = 'date', area = true }: {
  data: Record<string, unknown>[]; series: SeriesDef[]; height?: number; kind?: 'money' | 'pct'; xKey?: string; area?: boolean;
}) {
  const { hideValues } = usePrefs();
  const fmtY = kind === 'pct' ? (v: number) => `${v.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%` : axisMoney(hideValues);
  const common = (
    <>
      <CartesianGrid vertical={false} strokeDasharray="3 3" />
      <XAxis dataKey={xKey} tickFormatter={shortDate} tickLine={false} axisLine={false} minTickGap={24} />
      <YAxis tickFormatter={fmtY} tickLine={false} axisLine={false} width={kind === 'pct' ? 44 : 56} />
      <Tooltip content={<ChartTooltip kind={kind} labelFormatter={(l) => (String(l).length === 7 ? monthLabel(String(l), false) : formatDate(String(l)))} />} />
      {series.length > 1 && <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 11 }} />}
    </>
  );
  return (
    <div style={{ height }} className="w-full">
      <ResponsiveContainer>
        {area ? (
          <AreaChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
            <defs>
              {series.map((s, i) => (
                <linearGradient key={s.key} id={`g-${s.key}`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={s.color ?? CHART_COLORS[i]} stopOpacity={0.35} />
                  <stop offset="100%" stopColor={s.color ?? CHART_COLORS[i]} stopOpacity={0} />
                </linearGradient>
              ))}
            </defs>
            {common}
            {series.map((s, i) => (
              <Area key={s.key} type="monotone" dataKey={s.key} name={s.name} stroke={s.color ?? CHART_COLORS[i]} strokeWidth={2}
                strokeDasharray={s.dashed ? '5 4' : undefined} fill={s.dashed ? 'transparent' : `url(#g-${s.key})`} connectNulls dot={false} isAnimationActive={false} />
            ))}
          </AreaChart>
        ) : (
          <LineChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
            {common}
            {series.map((s, i) => (
              <Line key={s.key} type="monotone" dataKey={s.key} name={s.name} stroke={s.color ?? CHART_COLORS[i]} strokeWidth={2} strokeDasharray={s.dashed ? '5 4' : undefined} dot={false} connectNulls isAnimationActive={false} />
            ))}
          </LineChart>
        )}
      </ResponsiveContainer>
    </div>
  );
}

export function BarsChart({ data, series, height = 220, xKey = 'month', stacked, kind = 'money' }: {
  data: Record<string, unknown>[]; series: SeriesDef[]; height?: number; xKey?: string; stacked?: boolean; kind?: 'money' | 'pct';
}) {
  const { hideValues } = usePrefs();
  return (
    <div style={{ height }} className="w-full">
      <ResponsiveContainer>
        <BarChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
          <CartesianGrid vertical={false} strokeDasharray="3 3" />
          <XAxis dataKey={xKey} tickFormatter={(v) => (String(v).length === 7 ? monthLabel(String(v)) : String(v))} tickLine={false} axisLine={false} minTickGap={8} />
          <YAxis tickFormatter={kind === 'pct' ? (v: number) => `${v.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%` : axisMoney(hideValues)} tickLine={false} axisLine={false} width={kind === 'pct' ? 44 : 56} />
          <Tooltip cursor={{ fill: 'var(--bg-muted)' }} content={<ChartTooltip kind={kind} labelFormatter={(l) => (String(l).length === 7 ? monthLabel(String(l), false) : String(l))} />} />
          {series.length > 1 && <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 11 }} />}
          {series.map((s, i) => (
            <Bar key={s.key} dataKey={s.key} name={s.name} fill={s.color ?? CHART_COLORS[i]} radius={stacked ? 0 : [6, 6, 0, 0]} stackId={stacked ? 'a' : undefined} isAnimationActive={false}>
              {kind === 'pct' && data.map((d, j) => <Cell key={j} fill={Number(d[s.key]) >= 0 ? 'var(--gain)' : 'var(--loss)'} />)}
            </Bar>
          ))}
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function DonutChart({ data, height = 220, centerLabel, centerValue }: {
  data: { name: string; value: number; color?: string | null }[]; height?: number; centerLabel?: string; centerValue?: string;
}) {
  return (
    <div style={{ height }} className="relative w-full">
      <ResponsiveContainer>
        <PieChart>
          <Pie data={data} dataKey="value" nameKey="name" innerRadius="62%" outerRadius="92%" paddingAngle={2} stroke="none" isAnimationActive={false}>
            {data.map((d, i) => <Cell key={d.name} fill={d.color ?? CHART_COLORS[i % CHART_COLORS.length]} />)}
          </Pie>
          <Tooltip content={<ChartTooltip />} />
        </PieChart>
      </ResponsiveContainer>
      {centerValue && (
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
          <span className="text-[11px] text-muted">{centerLabel}</span>
          <span className="tabular text-base font-bold text-fg">{centerValue}</span>
        </div>
      )}
    </div>
  );
}

export function LegendList({ items }: { items: { name: string; value: number; pct: number; color?: string | null }[] }) {
  const { hideValues } = usePrefs();
  return (
    <ul className="space-y-1.5">
      {items.map((it, i) => (
        <li key={it.name} className="flex items-center justify-between gap-3 text-xs">
          <span className="flex min-w-0 items-center gap-2"><span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: it.color ?? CHART_COLORS[i % CHART_COLORS.length] }} /><span className="truncate text-fg">{it.name}</span></span>
          <span className="tabular shrink-0 text-muted">{formatBRL(it.value, { hidden: hideValues, compact: true })} · <strong className="text-fg">{it.pct.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%</strong></span>
        </li>
      ))}
    </ul>
  );
}
