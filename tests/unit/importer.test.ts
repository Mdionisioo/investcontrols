// Teste do importador contra a planilha real do usuário (não versionada).
// Execute com: IMPORT_FIXTURE=/caminho/Controlador_de_investimentos.xlsx npx vitest run tests/unit/importer.test.ts
import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { readWorkbook } from '@/features/import/xlsxReader';
import { buildImportPlan } from '@/features/import/spreadsheetMapper';

const fixture = process.env.IMPORT_FIXTURE;
const run = fixture && existsSync(fixture) ? describe : describe.skip;

run('importação da planilha "Controlador de investimentos"', () => {
  // leitura só quando o grupo é executado (describe.skip ainda coleta o corpo)
  if (!fixture || !existsSync(fixture)) return;
  const buf = readFileSync(fixture);
  const wb = readWorkbook(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
  const plan = buildImportPlan(wb, '2026-11-25');
  const byKey = new Map(plan.assets.map((a) => [a.key, a]));

  it('lê as 8 abas e recupera tickers dos tipos de dados vinculados', () => {
    expect(plan.stats.sheets).toHaveLength(8);
    expect(plan.stats.linkedCells).toBeGreaterThan(80);
    expect(plan.issues.some((i) => i.code === 'linked_types')).toBe(true);
  });

  it('posições do Portfólio com quantidades exatas', () => {
    const expected: Record<string, number> = {
      'b3:PETR4': 12, 'b3:VULC3': 10, 'b3:EMBJ3': 1, 'b3:KNCR11': 4, 'b3:MXRF11': 37, 'b3:BBAS3': 10, 'b3:SNAG11': 15, 'b3:VGIA11': 23,
      'crypto:shiba-inu': 1122431.6, 'crypto:cardano': 8.33106921, 'crypto:solana': 0.03614163, 'crypto:chainlink': 0.20448043,
      'crypto:decentraland': 14.26074388, 'crypto:ethereum': 0.00077903, 'crypto:measurable-data-token': 69.37735423,
    };
    for (const [k, q] of Object.entries(expected)) expect(byKey.get(k)?.portfolioQty, k).toBeCloseTo(q, 8);
    expect(byKey.get('b3:SNAG11')?.kind).toBe('fiagro');
    expect(byKey.get('b3:VGIA11')?.kind).toBe('fiagro');
    expect(byKey.get('b3:KNCR11')?.kind).toBe('fii');
  });

  it('renda fixa só com valor informado (sem inventar contrato)', () => {
    expect(plan.fixedIncome.map((f) => [f.name, f.value])).toEqual([['CDI', 250], ['Tesouro IPCA+', 107], ['Tesouro Selic', 180.43]]);
    expect(plan.issues.filter((i) => i.code === 'incomplete_contract')).toHaveLength(3);
  });

  it('compras, reinvestimentos vinculados e saldos iniciais sem dupla contagem', () => {
    expect(plan.purchases).toHaveLength(3);
    expect(plan.reinvestments).toHaveLength(2);
    expect(plan.reinvestments.every((r) => r.matchedPurchase != null)).toBe(true);
    expect(plan.purchases.filter((p) => p.isReinvestment)).toHaveLength(2);
    expect(byKey.get('b3:SNAG11')?.openingQty).toBe(13);
    expect(byKey.get('b3:VGIA11')?.openingQty).toBe(21);
    expect(byKey.get('b3:MXRF11')?.openingQty).toBe(16);
    expect(byKey.get('b3:PETR4')?.openingQty).toBe(12);
    expect(plan.referenceDate).toBe('2025-09-16');
  });

  it('proventos: 59 linhas, 4 duplicados exatos e 1 possível duplicidade', () => {
    expect(plan.dividends).toHaveLength(59);
    expect(plan.dividends.filter((d) => d.duplicateOf != null).map((d) => d.sourceRow)).toEqual([53, 55, 56, 57]);
    expect(plan.dividends.filter((d) => d.possibleDuplicateOf != null).map((d) => d.sourceRow)).toEqual([54]);
    const total = plan.dividends.reduce((s, d) => s + d.total, 0);
    expect(total).toBeCloseTo(155.445, 2); // total da planilha (com duplicados)
    const unique = plan.dividends.filter((d) => d.duplicateOf == null).reduce((s, d) => s + d.total, 0);
    expect(unique).toBeCloseTo(155.445 - 3.7 - 1.8 - 1.16 - 4.4, 2);
  });

  it('metas por categoria, tolerâncias e metas individuais', () => {
    const t = Object.fromEntries(plan.targets.map((x) => [x.name, x]));
    expect(t['Ações'].targetPct).toBe(35);
    expect(t['FIIs e FIAGROs'].targetPct).toBe(40);
    expect(t['FIIs e FIAGROs'].categories).toEqual(['FIIs', 'FIAGROs']);
    expect(t['CDI'].tolerancePct).toBe(2);
    expect(t['Criptomoedas'].tolerancePct).toBe(1.25);
    expect(plan.targets.reduce((s, x) => s + x.targetPct, 0)).toBe(100);
    const at = Object.fromEntries(plan.assetTargets.map((x) => [x.assetKey, x.pct]));
    expect(at['b3:PETR4']).toBe(30); expect(at['b3:VULC3']).toBe(15); expect(at['b3:EMBJ3']).toBe(25); expect(at['b3:BBAS3']).toBe(30);
    expect(at['b3:KNCR11']).toBe(35); expect(at['b3:MXRF11']).toBe(30); expect(at['b3:SNAG11']).toBe(15); expect(at['b3:VGIA11']).toBe(20);
    expect(at['crypto:shiba-inu']).toBeNull();
    expect(plan.issues.some((i) => i.code === 'missing_asset_targets')).toBe(true);
  });

  it('watchlist e estimativas', () => {
    expect(plan.watchlist.filter((w) => w.provider === 'brapi')).toHaveLength(15);
    expect(plan.watchlist.filter((w) => w.provider === 'coingecko').map((w) => w.providerId)).toEqual(
      ['bitcoin', 'ethereum', 'solana', 'cardano', 'polygon-ecosystem-token', 'ripple', 'decentraland']);
    expect(plan.estimates).toHaveLength(7);
    expect(plan.estimates.find((e) => e.assetKey === 'b3:MXRF11')).toMatchObject({ perShare: 0.1, frequency: 'monthly', paymentDay: 14 });
  });

  it('cotações antigas sinalizadas como referência', () => {
    expect(plan.issues.some((i) => i.code === 'stale_price' && i.message.includes('PETR4'))).toBe(true);
  });
});
