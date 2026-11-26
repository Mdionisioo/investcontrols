// Simulador de crescimento patrimonial (hipóteses explícitas; não é garantia de rentabilidade).

export interface SimulationInput {
  initial: number;
  monthly: number;
  annualRatePct: number;          // rentabilidade anual estimada (nominal)
  years: number;
  inflationPct: number;           // inflação anual estimada
  contributionGrowthPct: number;  // aumento anual dos aportes
  reinvest: boolean;              // reinvestir rendimentos
}

export interface SimulationPoint {
  month: number;
  year: number;
  invested: number;               // capital investido acumulado
  earnings: number;               // rendimentos estimados acumulados
  total: number;                  // patrimônio final (se não reinvestir: exclui rendimentos sacados)
  withdrawnEarnings: number;      // rendimentos não reinvestidos (sacados)
  real: number;                   // patrimônio corrigido pela inflação (valores de hoje)
}

export function simulate(input: SimulationInput): SimulationPoint[] {
  const monthlyRate = Math.pow(1 + input.annualRatePct / 100, 1 / 12) - 1;
  const monthlyInflation = Math.pow(1 + input.inflationPct / 100, 1 / 12) - 1;
  const months = Math.max(0, Math.round(input.years * 12));
  let balance = input.initial;
  let invested = input.initial;
  let withdrawn = 0;
  let contribution = input.monthly;
  const out: SimulationPoint[] = [{ month: 0, year: 0, invested, earnings: 0, total: balance, withdrawnEarnings: 0, real: balance }];
  for (let m = 1; m <= months; m++) {
    const income = balance * monthlyRate;
    if (input.reinvest) balance += income; else withdrawn += income;
    balance += contribution;
    invested += contribution;
    if (m % 12 === 0) contribution *= 1 + input.contributionGrowthPct / 100;
    const deflator = Math.pow(1 + monthlyInflation, m);
    const total = balance;
    out.push({
      month: m,
      year: m / 12,
      invested,
      earnings: total - invested + withdrawn,
      total,
      withdrawnEarnings: withdrawn,
      real: total / deflator,
    });
  }
  return out;
}

export const DEFAULT_SCENARIOS = [
  { key: 'conservative', label: 'Conservador', annualRatePct: 9 },
  { key: 'moderate', label: 'Intermediário', annualRatePct: 11 },
  { key: 'optimistic', label: 'Otimista', annualRatePct: 13 },
] as const;

/** Meses estimados para atingir um valor-alvo (null se não atingir em 100 anos). */
export function monthsToTarget(input: Omit<SimulationInput, 'years'>, target: number): number | null {
  if (input.initial >= target) return 0;
  const pts = simulate({ ...input, years: 100 });
  const hit = pts.find((p) => p.total >= target);
  return hit ? hit.month : null;
}
