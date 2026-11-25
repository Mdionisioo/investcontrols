// Alocação atual × metas por classe (categoria ou grupo de categorias) e por ativo.
import type { AllocationTarget, AssetTarget } from './types.ts';

export interface HoldingValue {
  asset_id: string;
  ticker: string;
  name?: string;
  category_id: string | null;
  value: number | null;      // valor de mercado em BRL; null = sem cotação válida
}

export type BalanceStatus = 'below' | 'balanced' | 'above';

export interface ClassAllocation {
  target_id: string | null;  // null = categorias sem meta
  name: string;
  color?: string | null;
  value: number;
  pct: number;               // % do total considerado
  target_pct: number;
  diff_pp: number;           // pct − target_pct
  tolerance_pct: number;
  needed_to_target: number;  // valor para atingir a meta (>= 0)
  excess_over_target: number;
  status: BalanceStatus;
  holdings: (HoldingValue & { pct_in_class: number; pct_of_total: number; target_pct_in_class: number | null })[];
}

export interface AllocationResult {
  total: number;
  classes: ClassAllocation[];
  unpriced: HoldingValue[];
  issues: string[];
}

export function statusFor(diffPP: number, tolerance: number): BalanceStatus {
  if (diffPP < -tolerance - 1e-9) return 'below';
  if (diffPP > tolerance + 1e-9) return 'above';
  return 'balanced';
}

export function validateTargets(targets: Pick<AllocationTarget, 'target_pct'>[]): { ok: boolean; total: number; message?: string } {
  const total = Math.round(targets.reduce((s, t) => s + Number(t.target_pct), 0) * 10000) / 10000;
  if (Math.abs(total - 100) > 0.01) {
    return { ok: false, total, message: `As metas por categoria somam ${total.toLocaleString('pt-BR')}% — devem totalizar 100%.` };
  }
  return { ok: true, total };
}

export function validateAssetTargets(
  classes: { name: string; asset_targets: number[] }[],
): { name: string; total: number }[] {
  return classes
    .filter((c) => c.asset_targets.length > 0)
    .map((c) => ({ name: c.name, total: Math.round(c.asset_targets.reduce((s, v) => s + v, 0) * 10000) / 10000 }))
    .filter((c) => Math.abs(c.total - 100) > 0.01);
}

export function computeAllocation(
  holdings: HoldingValue[], targets: AllocationTarget[], assetTargets: AssetTarget[],
): AllocationResult {
  const issues: string[] = [];
  const priced = holdings.filter((h) => h.value != null && Number.isFinite(h.value));
  const unpriced = holdings.filter((h) => h.value == null || !Number.isFinite(h.value));
  const total = priced.reduce((s, h) => s + (h.value as number), 0);
  const catToTarget = new Map<string, AllocationTarget>();
  for (const t of targets) for (const c of t.category_ids) catToTarget.set(c, t);
  const assetTargetMap = new Map(assetTargets.map((a) => [a.asset_id, Number(a.target_pct)]));

  const groups = new Map<string, { target: AllocationTarget | null; holdings: HoldingValue[] }>();
  for (const t of [...targets].sort((a, b) => a.sort_order - b.sort_order)) groups.set(t.id, { target: t, holdings: [] });
  const UNMAPPED = '__unmapped__';
  for (const h of priced) {
    const t = h.category_id ? catToTarget.get(h.category_id) : undefined;
    const key = t ? t.id : UNMAPPED;
    if (!groups.has(key)) groups.set(key, { target: null, holdings: [] });
    groups.get(key)!.holdings.push(h);
  }

  const classes: ClassAllocation[] = [];
  for (const [key, g] of groups) {
    const value = g.holdings.reduce((s, h) => s + (h.value as number), 0);
    if (key === UNMAPPED && value === 0) continue;
    const pct = total > 0 ? (value / total) * 100 : 0;
    const target_pct = g.target ? Number(g.target.target_pct) : 0;
    const tolerance = g.target ? Number(g.target.tolerance_pct) : 0;
    const diff = pct - target_pct;
    const idealValue = (total * target_pct) / 100;
    if (key === UNMAPPED) issues.push('Há ativos em categorias sem meta de alocação. Vincule as categorias a uma meta.');
    classes.push({
      target_id: g.target?.id ?? null,
      name: g.target?.name ?? 'Sem meta definida',
      color: g.target?.color,
      value,
      pct,
      target_pct,
      diff_pp: diff,
      tolerance_pct: tolerance,
      needed_to_target: Math.max(0, idealValue - value),
      excess_over_target: Math.max(0, value - idealValue),
      status: g.target ? statusFor(diff, tolerance) : 'above',
      holdings: g.holdings
        .map((h) => ({
          ...h,
          pct_in_class: value > 0 ? ((h.value as number) / value) * 100 : 0,
          pct_of_total: total > 0 ? ((h.value as number) / total) * 100 : 0,
          target_pct_in_class: assetTargetMap.has(h.asset_id) ? assetTargetMap.get(h.asset_id)! : null,
        }))
        .sort((a, b) => (b.value as number) - (a.value as number)),
    });
  }
  if (unpriced.length) issues.push(`${unpriced.length} ativo(s) sem cotação válida não entram no cálculo.`);
  const v = validateTargets(targets);
  if (!v.ok && v.message) issues.push(v.message);
  return { total, classes, unpriced, issues };
}
