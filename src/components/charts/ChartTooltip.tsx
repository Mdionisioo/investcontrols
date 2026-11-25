import { usePrefs } from '@/state/PrefsProvider';
import { formatBRL, formatPct } from '@/lib/format';

interface Item { name?: string | number; value?: number | string; color?: string; dataKey?: string | number; payload?: Record<string, unknown> }

export function ChartTooltip({ active, payload, label, kind = 'money', labelFormatter }: {
  active?: boolean; payload?: Item[]; label?: string | number; kind?: 'money' | 'pct'; labelFormatter?: (l: string | number) => string;
}) {
  const { hideValues } = usePrefs();
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-xl border border-app bg-elevated px-3 py-2 text-xs shadow-xl">
      {label != null && <p className="mb-1 font-semibold text-fg">{labelFormatter ? labelFormatter(label) : label}</p>}
      {payload.map((p, i) => (
        <div key={i} className="flex items-center justify-between gap-4">
          <span className="flex items-center gap-1.5 text-muted"><span className="h-2 w-2 rounded-full" style={{ background: p.color }} />{p.name}</span>
          <span className="tabular font-semibold text-fg">
            {typeof p.value === 'number' ? (kind === 'pct' ? formatPct(p.value) : formatBRL(p.value, { hidden: hideValues })) : p.value}
          </span>
        </div>
      ))}
    </div>
  );
}

export const CHART_COLORS = ['#10b981', '#0ea5e9', '#8b5cf6', '#f59e0b', '#ec4899', '#14b8a6', '#6366f1', '#84cc16', '#f97316', '#64748b', '#22c55e', '#a855f7'];
