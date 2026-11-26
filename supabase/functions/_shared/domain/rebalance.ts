// Sistema de aportes mensais: distribui um valor disponível entre classes e ativos
// conforme as metas, respeitando lotes, valores mínimos, taxas e o orçamento.
// Garantia: o total sugerido (incluindo taxas) nunca ultrapassa o disponível
// (todas as contas de orçamento são feitas em centavos inteiros).

export type Strategy = 'fixed' | 'smart' | 'manual';

export interface RebalanceAsset {
  asset_id: string;
  ticker: string;
  name?: string;
  price: number | null;           // cotação atual em BRL (null = sem cotação → não sugerido)
  current_value: number;
  target_pct: number | null;      // % dentro da classe (null = sem meta individual)
  min_lot: number;                // ex.: 1 (ações), 0.00000001 (cripto), 0.01 (Tesouro)
  min_investment: number;         // valor mínimo por ordem
  value_based?: boolean;          // renda fixa/aplicação por valor (sem quantidade)
  blocked?: boolean;              // bloqueado para novos aportes
  priority?: boolean;             // prioritário em caso de empate / sobras
}

export interface RebalanceClass {
  id: string;
  name: string;
  target_pct: number;             // 0–100
  current_value: number;
  assets: RebalanceAsset[];
}

export interface RebalanceInput {
  available: number;              // dinheiro disponível (aporte + saldos escolhidos)
  total_current: number;          // patrimônio atual considerado na alocação
  classes: RebalanceClass[];
  strategy: Strategy;
  manual_amounts?: Record<string, number>; // class_id -> valor (estratégia manual)
  fee_per_order?: number;         // taxa fixa por ordem (R$)
  fee_pct?: number;               // taxa percentual sobre o valor da ordem (%)
  allow_over_target?: boolean;    // permite aportar em classes/ativos acima da meta
}

export interface AssetSuggestion {
  asset_id: string;
  ticker: string;
  name?: string;
  price: number | null;
  quantity: number;               // 0 para value_based
  amount: number;                 // valor da compra (sem taxas)
  fees: number;
  total_cost: number;             // amount + fees
  value_based: boolean;
  deficit_before: number;         // distância até a meta antes do aporte (R$)
  note?: string;
}

export interface ClassSuggestion {
  class_id: string;
  name: string;
  target_pct: number;
  current_value: number;
  current_pct: number;
  ideal_value: number;
  deficit: number;
  allocated: number;              // valor destinado pela regra (antes do arredondamento a lotes)
  spent: number;                  // total efetivamente sugerido (com taxas)
  projected_value: number;
  projected_pct: number;
  assets: AssetSuggestion[];
  unassigned_amount: number;      // valor da classe sem ativo definido (sugestão por categoria)
  notes: string[];
}

export interface RebalanceResult {
  strategy: Strategy;
  available: number;
  projected_total: number;
  total_spent: number;
  total_fees: number;
  leftover: number;
  classes: ClassSuggestion[];
  farthest_assets: { ticker: string; class: string; gap_pp: number; deficit: number }[];
  explanation: string[];
  warnings: string[];
}

const c = (v: number) => Math.round(v * 100);           // reais -> centavos
const r = (cents: number) => cents / 100;                // centavos -> reais

function feeCents(amountCents: number, input: RebalanceInput): number {
  if (amountCents <= 0) return 0;
  const pct = Math.ceil((amountCents * (input.fee_pct ?? 0)) / 100);
  return c(input.fee_per_order ?? 0) + pct;
}

function lotDecimals(lot: number): number {
  const s = lot.toString();
  if (s.includes('e-')) return Number(s.split('e-')[1]);
  return s.includes('.') ? s.split('.')[1].length : 0;
}

function floorToLot(qty: number, lot: number): number {
  const d = lotDecimals(lot);
  const units = Math.floor(qty / lot + 1e-9);
  return Number((units * lot).toFixed(d));
}

/** Distribui `amount` proporcionalmente aos pesos (somente positivos). */
function proportional(amountCents: number, weights: number[]): number[] {
  const total = weights.reduce((s, w) => s + Math.max(0, w), 0);
  if (total <= 0) return weights.map(() => 0);
  const raw = weights.map((w) => (Math.max(0, w) / total) * amountCents);
  const floors = raw.map(Math.floor);
  let rest = amountCents - floors.reduce((s, v) => s + v, 0);
  const order = raw.map((v, i) => [v - Math.floor(v), i] as const).sort((a, b) => b[0] - a[0]);
  for (const [, i] of order) { if (rest <= 0) break; if (weights[i] > 0) { floors[i]++; rest--; } }
  return floors;
}

export function suggestContributions(input: RebalanceInput): RebalanceResult {
  const warnings: string[] = [];
  const explanation: string[] = [];
  const availableCents = Math.max(0, Math.floor(input.available * 100 + 1e-6));
  const projectedTotal = input.total_current + r(availableCents);
  const targetSum = input.classes.reduce((s, k) => s + k.target_pct, 0);
  if (Math.abs(targetSum - 100) > 0.01) warnings.push(`As metas somam ${targetSum.toFixed(2)}% (deveriam somar 100%).`);

  // ---- 1. Valor destinado a cada classe -------------------------------------------------
  const ideal = input.classes.map((k) => (projectedTotal * k.target_pct) / 100);
  const deficits = input.classes.map((k, i) => Math.max(0, ideal[i] - k.current_value));
  let classCents: number[];

  if (input.strategy === 'fixed') {
    classCents = proportional(availableCents, input.classes.map((k) => k.target_pct));
    explanation.push('Distribuição fixa: o aporte é dividido exatamente pelas metas percentuais de cada categoria, sem considerar a carteira atual.');
  } else if (input.strategy === 'manual') {
    const manual = input.classes.map((k) => Math.max(0, Math.floor((input.manual_amounts?.[k.id] ?? 0) * 100 + 1e-6)));
    const manualSum = manual.reduce((s, v) => s + v, 0);
    if (manualSum > availableCents) {
      warnings.push('Os valores manuais excedem o disponível; foram reduzidos proporcionalmente.');
      classCents = proportional(availableCents, manual);
    } else classCents = manual;
    explanation.push('Distribuição manual: os valores por categoria foram definidos por você; dentro de cada categoria, o sistema prioriza os ativos mais distantes da meta individual.');
  } else {
    const deficitSum = deficits.reduce((s, v) => s + v, 0);
    explanation.push(
      `Patrimônio projetado = patrimônio atual (${fmt(input.total_current)}) + novo aporte (${fmt(r(availableCents))}) = ${fmt(projectedTotal)}.`,
      'Valor ideal da categoria = patrimônio projetado × meta; déficit = máximo entre zero e (valor ideal − saldo atual).',
      'O aporte é distribuído proporcionalmente aos déficits positivos; categorias acima da meta não recebem novos aportes.',
    );
    if (deficitSum <= 0.005) {
      if (input.allow_over_target) {
        classCents = proportional(availableCents, input.classes.map((k) => k.target_pct));
        explanation.push('Nenhuma categoria está abaixo da meta; como você autorizou, o aporte foi distribuído pelas metas.');
      } else {
        classCents = input.classes.map(() => 0);
        warnings.push('Nenhuma categoria está abaixo da meta. O valor permanece disponível para aportes futuros (ou autorize aportes acima da meta).');
      }
    } else {
      classCents = proportional(availableCents, deficits);
    }
  }

  // ---- 2. Dentro de cada classe: ativos --------------------------------------------------
  let spentCents = 0;
  let feesCents = 0;
  const classResults: ClassSuggestion[] = input.classes.map((k, i) => ({
    class_id: k.id,
    name: k.name,
    target_pct: k.target_pct,
    current_value: k.current_value,
    current_pct: input.total_current > 0 ? (k.current_value / input.total_current) * 100 : 0,
    ideal_value: ideal[i],
    deficit: deficits[i],
    allocated: r(classCents[i]),
    spent: 0,
    projected_value: k.current_value,
    projected_pct: 0,
    assets: [],
    unassigned_amount: 0,
    notes: [],
  }));

  // estado por ativo para a redistribuição de sobras
  type AState = { cls: number; a: RebalanceAsset; qty: number; amountCents: number; feeCents: number; deficit: number; note?: string };
  const states: AState[] = [];
  let poolCents = 0; // sobras de arredondamento

  input.classes.forEach((k, i) => {
    const budget = classCents[i];
    const res = classResults[i];
    const buyable = k.assets.filter((a) => !a.blocked && (a.value_based || (a.price != null && a.price > 0)));
    for (const a of k.assets) {
      if (a.blocked) res.notes.push(`${a.ticker} está bloqueado para novos aportes.`);
      else if (!a.value_based && (a.price == null || a.price <= 0)) res.notes.push(`${a.ticker} sem cotação válida — não incluído na sugestão.`);
    }
    if (budget <= 0) return;
    if (buyable.length === 0) {
      res.unassigned_amount = r(budget);
      spentCents += budget;
      res.notes.push(k.assets.length === 0
        ? 'Nenhum ativo cadastrado nesta categoria: o valor é sugerido para a categoria; escolha o ativo ao registrar a compra.'
        : 'Nenhum ativo elegível (bloqueado ou sem cotação): o valor é sugerido para a categoria.');
      return;
    }
    const classProjected = k.current_value + r(budget);
    const withTargets = buyable.filter((a) => a.target_pct != null);
    let weights: number[];
    if (input.strategy === 'fixed' && withTargets.length) {
      weights = buyable.map((a) => a.target_pct ?? 0);
    } else if (withTargets.length) {
      const defs = buyable.map((a) => Math.max(0, (classProjected * (a.target_pct ?? 0)) / 100 - a.current_value));
      weights = defs.some((d) => d > 0) ? defs : (input.allow_over_target ? buyable.map((a) => a.target_pct ?? 0) : defs);
      if (!defs.some((d) => d > 0) && !input.allow_over_target) res.notes.push('Todos os ativos estão acima da meta individual.');
    } else {
      weights = buyable.map(() => 1);
      res.notes.push('Sem metas individuais nesta categoria: valor dividido igualmente entre os ativos.');
    }
    const parts = proportional(budget, weights);
    buyable.forEach((a, j) => {
      const deficit = a.target_pct != null ? Math.max(0, (classProjected * a.target_pct) / 100 - a.current_value) : 0;
      const st: AState = { cls: i, a, qty: 0, amountCents: 0, feeCents: 0, deficit };
      states.push(st);
      let part = parts[j];
      if (part <= 0) return;
      if (a.value_based) {
        const fee = feeCents(part, input);
        const amount = part - fee;
        if (r(amount) + 1e-9 < a.min_investment || amount <= 0) {
          st.note = `Valor abaixo do mínimo de aplicação (${fmt(a.min_investment)}).`;
          poolCents += part;
          return;
        }
        st.amountCents = amount; st.feeCents = fee;
        return;
      }
      // compra por quantidade
      const price = a.price as number;
      const fixedFee = c(input.fee_per_order ?? 0);
      const pctFee = (input.fee_pct ?? 0) / 100;
      let qty = floorToLot(Math.max(0, part - fixedFee) / 100 / (price * (1 + pctFee)), a.min_lot);
      for (let k = 0; k < 60 && qty > 0; k++) {
        const amount = Math.ceil(qty * price * 100 - 1e-6);
        const fee = feeCents(amount, input);
        const over = amount + fee - part;
        if (over <= 0) break;
        const lotsOver = Math.max(1, Math.ceil(over / (price * a.min_lot * 100)));
        qty = floorToLot(qty - lotsOver * a.min_lot, a.min_lot);
      }
      const amount = qty > 0 ? Math.ceil(qty * price * 100 - 1e-6) : 0;
      if (qty <= 0 || r(amount) + 1e-9 < a.min_investment) {
        st.note = qty <= 0
          ? `Valor destinado (${fmt(r(part))}) insuficiente para o lote mínimo (${fmt(price * a.min_lot)}).`
          : `Abaixo do valor mínimo por ordem (${fmt(a.min_investment)}).`;
        poolCents += part;
        return;
      }
      const fee = feeCents(amount, input);
      st.qty = qty; st.amountCents = amount; st.feeCents = fee;
      poolCents += part - amount - fee;
    });
  });

  // ---- 3. Sobras: compra lotes adicionais nos ativos mais distantes da meta --------------
  const boughtValue = (s: AState) => r(s.amountCents);
  const costFor = (s: AState, qty: number) => {
    const amount = Math.ceil(qty * (s.a.price as number) * 100 - 1e-6);
    return { amount, fee: feeCents(amount, input) };
  };
  for (let guard = 0; guard < 2000 && poolCents > 0; guard++) {
    const candidates = states
      .filter((s) => !s.a.value_based && s.a.price && !s.a.blocked)
      .map((s) => {
        const classGap = classResults[s.cls].deficit - r(classSpent(s.cls));
        const remainingGap = s.a.target_pct == null ? classGap : s.deficit - boughtValue(s);
        const next = costFor(s, s.qty + s.a.min_lot);
        const extra = next.amount + next.fee - s.amountCents - s.feeCents;
        const minOk = r(next.amount) + 1e-9 >= s.a.min_investment;
        return { s, extra, minOk, remainingGap, classGap };
      })
      .filter((x) => x.extra <= poolCents && x.minOk)
      .filter((x) => input.allow_over_target || input.strategy === 'fixed'
        || ((x.s.a.target_pct == null || x.remainingGap > 0) && x.classGap > 0))
      .sort((x, y) => (Number(!!y.s.a.priority) - Number(!!x.s.a.priority)) || (y.remainingGap - x.remainingGap) || (x.extra - y.extra));
    const best = candidates[0];
    if (!best) break;
    const st = best.s;
    const price = st.a.price as number;
    // quantos lotes adicionar de uma vez (lotes fracionários, ex.: cripto)
    const lotValueCents = st.a.min_lot * price * 100;
    let lots = 1;
    if (lotValueCents < 100) {
      const gapCents = input.allow_over_target || input.strategy === 'fixed'
        ? poolCents : Math.max(0, Math.min(poolCents, Math.floor(best.remainingGap * 100)));
      lots = Math.max(1, Math.floor(gapCents / Math.max(lotValueCents, 1e-9)));
    }
    let chosen: { qty: number; amount: number; fee: number } | null = null;
    while (lots >= 1) {
      const qty = floorToLot(st.qty + lots * st.a.min_lot + st.a.min_lot * 1e-6, st.a.min_lot);
      const { amount, fee } = costFor(st, qty);
      if (amount + fee - st.amountCents - st.feeCents <= poolCents) { chosen = { qty, amount, fee }; break; }
      lots = Math.floor(lots / 2);
    }
    if (!chosen) break;
    poolCents -= chosen.amount + chosen.fee - st.amountCents - st.feeCents;
    st.qty = chosen.qty;
    st.amountCents = chosen.amount;
    st.feeCents = chosen.fee;
    st.note = undefined;
  }

  function classSpent(i: number): number {
    return states.filter((s) => s.cls === i).reduce((t, s) => t + s.amountCents + s.feeCents, 0);
  }

  for (const s of states) {
    const res = classResults[s.cls];
    if (s.amountCents > 0 || s.note) {
      res.assets.push({
        asset_id: s.a.asset_id,
        ticker: s.a.ticker,
        name: s.a.name,
        price: s.a.price,
        quantity: s.a.value_based ? 0 : s.qty,
        amount: r(s.amountCents),
        fees: r(s.feeCents),
        total_cost: r(s.amountCents + s.feeCents),
        value_based: !!s.a.value_based,
        deficit_before: s.deficit,
        note: s.amountCents > 0 ? undefined : s.note,
      });
    }
    spentCents += s.amountCents + s.feeCents;
    feesCents += s.feeCents;
  }

  // segurança: nunca ultrapassar o disponível
  if (spentCents > availableCents) {
    throw new Error(`Falha de consistência: sugerido ${r(spentCents)} > disponível ${r(availableCents)}`);
  }

  const totalSpent = r(spentCents);
  const newTotal = input.total_current + totalSpent - r(feesCents);
  for (const res of classResults) {
    const assetSpent = res.assets.reduce((t, a) => t + a.amount, 0);
    res.spent = round2(res.assets.reduce((t, a) => t + a.total_cost, 0) + res.unassigned_amount);
    res.projected_value = res.current_value + assetSpent + res.unassigned_amount;
    res.projected_pct = newTotal > 0 ? (res.projected_value / newTotal) * 100 : 0;
    res.assets.sort((a, b) => b.total_cost - a.total_cost);
  }

  const farthest = input.classes.flatMap((k) => {
    const classValue = k.current_value;
    return k.assets
      .filter((a) => a.target_pct != null)
      .map((a) => ({
        ticker: a.ticker,
        class: k.name,
        gap_pp: (a.target_pct as number) - (classValue > 0 ? (a.current_value / classValue) * 100 : 0),
        deficit: Math.max(0, (classValue * (a.target_pct as number)) / 100 - a.current_value),
      }));
  }).sort((a, b) => b.gap_pp - a.gap_pp).slice(0, 10);

  explanation.push(
    'As quantidades são arredondadas para baixo até o lote mínimo de cada ativo; sobras são usadas em lotes adicionais dos ativos mais distantes da meta, sem ultrapassar o valor disponível.',
    'Sugestões não alteram a carteira: registre a compra efetivamente realizada em Movimentações.',
  );

  return {
    strategy: input.strategy,
    available: r(availableCents),
    projected_total: projectedTotal,
    total_spent: totalSpent,
    total_fees: r(feesCents),
    leftover: r(availableCents - spentCents),
    classes: classResults,
    farthest_assets: farthest,
    explanation,
    warnings,
  };
}

function round2(v: number) { return Math.round(v * 100) / 100; }
function fmt(v: number) {
  return v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}
