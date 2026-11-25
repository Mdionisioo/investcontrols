import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2, Download, FileJson, FileSpreadsheet, FileUp, Info, RotateCcw, Upload, XCircle } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/state/AuthProvider';
import { usePortfolioModel } from '@/data/model';
import { useBrokers, useImportHistory } from '@/data/queries';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Field, Input, Select } from '@/components/ui/input';
import { Alert, Badge, Progress, Switch, Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/misc';
import { useConfirm } from '@/components/ui/dialog';
import { PageHeader } from '@/components/common';
import { readWorkbook } from '@/features/import/xlsxReader';
import { buildImportPlan, type ImportPlan, type Issue } from '@/features/import/spreadsheetMapper';
import { executeImport, revertImport, type ImportResult } from '@/features/import/importExecutor';
import { createBackup, restoreBackup, validateBackup, type Backup, type RestorePreview } from '@/features/export/backup';
import { exportCSV, exportXLSX } from '@/features/export/exporters';
import { allocationSheet, holdingsSheet, receiptsSheet, transactionsSheet } from '@/features/export/sheets';
import { downloadBlob, sha256Hex } from '@/lib/utils';
import { formatBRL, formatDate, formatDateTime, formatQty } from '@/lib/format';
import { errorMessage } from '@/lib/errors';
import { PORTFOLIO_KEYS } from '@/data/queries';
import { todayISO } from '@domain/dates.ts';

const SEV: Record<Issue['severity'], { icon: typeof Info; tone: 'loss' | 'warn' | 'info'; label: string }> = {
  error: { icon: XCircle, tone: 'loss', label: 'Erro' },
  warning: { icon: AlertTriangle, tone: 'warn', label: 'Atenção' },
  info: { icon: Info, tone: 'info', label: 'Info' },
};

function ImportWizard() {
  const qc = useQueryClient();
  const { user } = useAuth();
  const { pid, data, portfolio } = usePortfolioModel();
  const brokers = useBrokers();
  const history = useImportHistory();
  const [file, setFile] = useState<{ name: string; hash: string } | null>(null);
  const [plan, setPlan] = useState<ImportPlan | null>(null);
  const [parsing, setParsing] = useState(false);
  const [refDate, setRefDate] = useState('');
  const [includeDup, setIncludeDup] = useState<Set<number>>(new Set());
  const [opts, setOpts] = useState({ replaceTargets: true, importAssetTargets: true, importWatchlist: true, importEstimates: true, importFixedIncome: true });
  const [brokerId, setBrokerId] = useState('');
  const [running, setRunning] = useState<{ step: string; pct: number } | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);

  const onFile = async (f: File | undefined) => {
    if (!f) return;
    if (f.size > 20 * 1024 * 1024) { toast.error('Arquivo muito grande (máximo 20 MB).'); return; }
    setParsing(true); setPlan(null); setResult(null);
    try {
      const buf = await f.arrayBuffer();
      const hash = await sha256Hex(buf);
      const wb = readWorkbook(buf);
      const p = buildImportPlan(wb);
      setPlan(p); setFile({ name: f.name, hash }); setRefDate(p.referenceDate); setIncludeDup(new Set());
    } catch (e) {
      toast.error(errorMessage(e));
    } finally { setParsing(false); }
  };

  const previous = history.data?.find((h) => h.file_hash === file?.hash && h.status === 'completed');
  const counts = useMemo(() => plan ? {
    errors: plan.issues.filter((i) => i.severity === 'error').length,
    warnings: plan.issues.filter((i) => i.severity === 'warning').length,
    dividends: plan.dividends.filter((d) => d.duplicateOf == null && (d.possibleDuplicateOf == null || includeDup.has(d.idx))).length,
  } : null, [plan, includeDup]);
  const earliestPurchase = plan ? [...plan.purchases.map((p) => p.date), ...plan.reinvestments.map((r) => r.date)].sort()[0] : undefined;
  const refInvalid = !!refDate && !!earliestPurchase && refDate > earliestPurchase;

  const run = async () => {
    if (!plan || !file || !pid || !user) return;
    setRunning({ step: 'Iniciando', pct: 0 });
    try {
      const r = await executeImport(plan, { referenceDate: refDate, includePossibleDuplicates: [...includeDup], brokerId: brokerId || null, ...opts },
        { portfolioId: pid, userId: user.id, categories: data.categories, fileName: file.name, fileHash: file.hash },
        (step, pct) => setRunning({ step, pct }));
      setResult(r);
      await Promise.all([...PORTFOLIO_KEYS, ['targets'], ['asset-targets'], ['projections'], ['watchlist'], ['import-history'], ['fixed-income']].map((k) => qc.invalidateQueries({ queryKey: k })));
      if (r.errors.length) toast.warning(`Importação concluída com ${r.errors.length} aviso(s).`); else toast.success('Importação concluída.');
    } catch (e) {
      toast.error(errorMessage(e));
    } finally { setRunning(null); }
  };

  if (result) {
    const mismatch = result.positionsCheck.filter((p) => Math.abs(p.expected - p.actual) > 1e-8);
    return (
      <Card>
        <CardHeader title="Importação concluída" subtitle={file?.name} />
        <CardBody className="space-y-3">
          <div className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-5">
            {[['Ativos da carteira', result.assets], ['Movimentações', result.transactions], ['Proventos', result.receipts], ['Renda fixa', result.fixedIncome], ['Watchlist', result.watchlist]].map(([k, v]) => (
              <div key={k} className="rounded-xl bg-muted p-3"><p className="text-xs text-muted">{k}</p><p className="text-lg font-bold">{v}</p></div>
            ))}
          </div>
          {mismatch.length === 0 ? <Alert tone="gain" icon={<CheckCircle2 className="h-4 w-4" />}>Conferência: as quantidades na carteira conferem com a planilha para todos os {result.positionsCheck.length} ativos.</Alert>
            : <Alert tone="warn" title="Diferenças de quantidade">{mismatch.map((m) => `${m.ticker}: esperado ${m.expected}, na carteira ${m.actual}`).join(' · ')}</Alert>}
          {result.errors.length > 0 && <Alert tone="warn" title="Avisos">{result.errors.slice(0, 10).map((e, i) => <p key={i}>{e}</p>)}</Alert>}
          <p className="text-xs text-muted">Registros já existentes (mesmo arquivo importado antes) foram ignorados automaticamente. Próximos passos: complete os dados de renda fixa e, se souber, informe o custo dos saldos iniciais.</p>
          <div className="flex flex-wrap gap-2">
            <Button asChild><Link to="/">Ir para o início</Link></Button>
            <Button asChild variant="outline"><Link to="/renda-fixa">Completar renda fixa</Link></Button>
            <Button variant="ghost" onClick={() => { setResult(null); setPlan(null); setFile(null); }}>Importar outro arquivo</Button>
          </div>
        </CardBody>
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader title="Importar planilha" subtitle={`Destino: ${portfolio?.name ?? 'carteira atual'}. Nada é gravado antes da sua confirmação.`} />
        <CardBody>
          <label className="flex cursor-pointer flex-col items-center gap-2 rounded-2xl border-2 border-dashed border-app p-8 text-center hover:bg-muted">
            <FileUp className="h-8 w-8 text-brand-500" />
            <span className="text-sm font-semibold">{parsing ? 'Lendo arquivo…' : file ? file.name : 'Selecione o arquivo “Controlador de investimentos.xlsx”'}</span>
            <span className="text-xs text-muted">O arquivo é lido no seu dispositivo; somente os dados confirmados são enviados.</span>
            <input type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" className="sr-only" onChange={(e) => onFile(e.target.files?.[0])} disabled={parsing} />
          </label>
        </CardBody>
      </Card>

      {plan && counts && (<>
        {previous && <Alert tone="warn" title="Este arquivo já foi importado">Importado em {formatDateTime(previous.created_at)}. Registros iguais serão ignorados (sem duplicidade), mas revise antes de continuar.</Alert>}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-2xl border border-app bg-elevated p-3"><p className="text-xs text-muted">Ativos</p><p className="text-lg font-bold">{plan.assets.filter((a) => a.inPortfolio).length} + {plan.fixedIncome.length} RF</p></div>
          <div className="rounded-2xl border border-app bg-elevated p-3"><p className="text-xs text-muted">Compras / reinvest.</p><p className="text-lg font-bold">{plan.purchases.length} / {plan.reinvestments.length}</p></div>
          <div className="rounded-2xl border border-app bg-elevated p-3"><p className="text-xs text-muted">Proventos a importar</p><p className="text-lg font-bold">{counts.dividends} <span className="text-xs font-normal text-muted">de {plan.dividends.length}</span></p></div>
          <div className="rounded-2xl border border-app bg-elevated p-3"><p className="text-xs text-muted">Pendências</p><p className="text-lg font-bold"><span className="text-loss">{counts.errors}</span> · <span className="text-warn">{counts.warnings}</span></p></div>
        </div>

        <Tabs defaultValue="issues">
          <TabsList>
            <TabsTrigger value="issues">Verificações</TabsTrigger>
            <TabsTrigger value="assets">Posições</TabsTrigger>
            <TabsTrigger value="buys">Compras</TabsTrigger>
            <TabsTrigger value="divs">Proventos</TabsTrigger>
            <TabsTrigger value="targets">Metas</TabsTrigger>
            <TabsTrigger value="other">Renda fixa e watchlist</TabsTrigger>
          </TabsList>

          <TabsContent value="issues" className="mt-3">
            <Card><CardBody className="space-y-2">
              {plan.issues.length === 0 && <p className="text-sm text-muted">Nenhum problema encontrado.</p>}
              {(['error', 'warning', 'info'] as const).flatMap((sev) => plan.issues.filter((i) => i.severity === sev)).map((i, k) => {
                const s = SEV[i.severity];
                return (
                  <div key={k} className="flex gap-2 text-sm">
                    <s.icon className={`mt-0.5 h-4 w-4 shrink-0 ${s.tone === 'loss' ? 'text-loss' : s.tone === 'warn' ? 'text-warn' : 'text-sky-500'}`} />
                    <p><span className="text-muted">{i.sheet ? `${i.sheet}${i.cell ? `!${i.cell}` : ''}: ` : ''}</span>{i.message}</p>
                  </div>
                );
              })}
            </CardBody></Card>
          </TabsContent>

          <TabsContent value="assets" className="mt-3">
            <Card className="overflow-x-auto">
              <table className="w-full min-w-[720px] text-sm">
                <thead className="text-left text-[11px] uppercase text-muted"><tr className="border-b border-app">
                  <th className="px-3 py-2">Ativo</th><th className="px-2">Categoria</th><th className="px-2 text-right">Qtd planilha</th><th className="px-2 text-right">Compras</th><th className="px-2 text-right">Saldo inicial</th><th className="px-2 text-right">Preço planilha (ref.)</th><th className="px-3">Fonte</th>
                </tr></thead>
                <tbody className="divide-y divide-[var(--border)]">
                  {plan.assets.filter((a) => a.inPortfolio || a.purchasedQty > 0).map((a) => (
                    <tr key={a.key}>
                      <td className="px-3 py-2"><span className="font-semibold">{a.ticker ?? a.name}</span>{a.linked && <Badge className="ml-1" tone="info">vinculado</Badge>}<span className="block text-[11px] text-muted">{a.name}</span></td>
                      <td className="px-2 text-xs">{a.categoryName}</td>
                      <td className="tabular px-2 text-right">{formatQty(a.portfolioQty)}</td>
                      <td className="tabular px-2 text-right">{formatQty(a.purchasedQty)}</td>
                      <td className="tabular px-2 text-right">{a.openingQty > 0 ? <>{formatQty(a.openingQty)} <span className="block text-[10px] text-muted">custo desconhecido</span></> : '—'}</td>
                      <td className="tabular px-2 text-right">{a.sheetPrice != null ? formatBRL(a.sheetPrice) : '—'}<span className="block text-[10px] text-muted">{a.sheetPriceTime ? formatDate(a.sheetPriceTime.slice(0, 10)) : ''}</span></td>
                      <td className="px-3 text-xs">{a.provider === 'brapi' ? 'B3 (brapi)' : a.provider === 'coingecko' ? `CoinGecko: ${a.providerId ?? '?'}` : 'manual'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
            <Card className="mt-3"><CardBody className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label="Data de referência dos saldos iniciais" hint={`Não é data de compra: indica desde quando a posição é considerada. Deve ser anterior à primeira compra registrada (${earliestPurchase ? formatDate(earliestPurchase) : '—'}).`} error={refInvalid ? 'A data deve ser anterior ou igual à primeira compra registrada.' : null}>
                {(id) => <Input id={id} type="date" value={refDate} max={todayISO()} onChange={(e) => setRefDate(e.target.value)} />}
              </Field>
              <Field label="Corretora (opcional)" hint="Aplicada às movimentações e proventos importados.">{(id) => (
                <Select id={id} value={brokerId} onChange={(e) => setBrokerId(e.target.value)}>
                  <option value="">Não informar</option>{(brokers.data ?? []).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                </Select>
              )}</Field>
            </CardBody></Card>
          </TabsContent>

          <TabsContent value="buys" className="mt-3">
            <Card><CardBody className="space-y-2 text-sm">
              {plan.purchases.map((p) => (
                <div key={p.idx} className="flex flex-wrap items-center justify-between gap-2">
                  <span>{plan.assets.find((a) => a.key === p.assetKey)?.ticker} · {formatDate(p.date)} · {formatQty(p.quantity)} × {formatBRL(p.price)}</span>
                  <span className="flex items-center gap-2">{p.isReinvestment ? <Badge tone="info">reinvestimento de dividendos</Badge> : <Badge tone="brand">novo aporte</Badge>}{p.duplicateOf != null && <Badge tone="warn">duplicada — ignorada</Badge>}<span className="tabular font-semibold">{formatBRL(p.total)}</span></span>
                </div>
              ))}
              {plan.reinvestments.filter((r) => r.matchedPurchase == null).map((r) => (
                <div key={`r${r.idx}`} className="flex justify-between"><span>{plan.assets.find((a) => a.key === r.assetKey)?.ticker} · {formatDate(r.date)} (reinvestimento sem compra correspondente)</span><span>{formatBRL(r.total)}</span></div>
              ))}
              {!plan.purchases.length && <p className="text-muted">Nenhuma compra registrada na planilha.</p>}
            </CardBody></Card>
          </TabsContent>

          <TabsContent value="divs" className="mt-3">
            <Card className="overflow-x-auto">
              <table className="w-full min-w-[620px] text-sm">
                <thead className="text-left text-[11px] uppercase text-muted"><tr className="border-b border-app"><th className="px-3 py-2">Linha</th><th className="px-2">Ativo</th><th className="px-2">Data</th><th className="px-2 text-right">Qtd × valor</th><th className="px-2 text-right">Total</th><th className="px-3">Situação</th></tr></thead>
                <tbody className="divide-y divide-[var(--border)]">
                  {plan.dividends.map((d) => {
                    const dup = d.duplicateOf != null;
                    const possible = d.possibleDuplicateOf != null;
                    return (
                      <tr key={d.idx} className={dup ? 'opacity-50' : ''}>
                        <td className="px-3 py-1.5 text-xs text-muted">{d.sourceRow}</td>
                        <td className="px-2 font-medium">{plan.assets.find((a) => a.key === d.assetKey)?.ticker}</td>
                        <td className="px-2">{formatDate(d.date)}</td>
                        <td className="tabular px-2 text-right">{formatQty(d.quantity)} × {d.perShare.toLocaleString('pt-BR', { maximumFractionDigits: 6 })}</td>
                        <td className="tabular px-2 text-right">{formatBRL(d.total)}</td>
                        <td className="px-3 text-xs">
                          {dup ? <Badge tone="warn">duplicado (linha {plan.dividends[d.duplicateOf!].sourceRow}) — ignorado</Badge>
                            : possible ? (
                              <label className="flex items-center gap-2"><Switch checked={includeDup.has(d.idx)} onCheckedChange={(v) => setIncludeDup((s) => { const n = new Set(s); if (v) n.add(d.idx); else n.delete(d.idx); return n; })} label="Importar mesmo assim" />
                                <span>{includeDup.has(d.idx) ? 'importar' : `possível duplicidade (linha ${plan.dividends[d.possibleDuplicateOf!].sourceRow}) — ignorar`}</span></label>
                            ) : <span className="text-gain">importar</span>}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </Card>
            <p className="mt-2 text-xs text-muted">Total a importar: {formatBRL(plan.dividends.filter((d) => d.duplicateOf == null && (d.possibleDuplicateOf == null || includeDup.has(d.idx))).reduce((s, d) => s + d.total, 0))} · reinvestido: {formatBRL(plan.reinvestments.reduce((s, r) => s + r.total, 0))}</p>
          </TabsContent>

          <TabsContent value="targets" className="mt-3">
            <Card><CardBody className="space-y-3 text-sm">
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {plan.targets.map((t) => <div key={t.name} className="flex justify-between rounded-xl bg-muted px-3 py-2"><span>{t.name}<span className="block text-[11px] text-muted">{t.categories.join(' + ') || 'sem categoria'}</span></span><span className="text-right font-semibold">{t.targetPct}%<span className="block text-[11px] font-normal text-muted">tolerância {t.tolerancePct} p.p.</span></span></div>)}
              </div>
              <div className="grid grid-cols-1 gap-1 sm:grid-cols-3">
                {plan.assetTargets.map((a) => <p key={a.assetKey} className="text-xs"><span className="font-medium">{plan.assets.find((x) => x.key === a.assetKey)?.ticker}</span> · {a.group}: {a.pct != null ? `${a.pct}%` : <span className="text-warn">sem meta</span>}</p>)}
              </div>
              <label className="flex items-center justify-between gap-3"><span>Substituir as metas por categoria da carteira pelas da planilha</span><Switch checked={opts.replaceTargets} onCheckedChange={(v) => setOpts((o) => ({ ...o, replaceTargets: v }))} label="Substituir metas" /></label>
              <label className="flex items-center justify-between gap-3"><span>Importar metas individuais dos ativos</span><Switch checked={opts.importAssetTargets} onCheckedChange={(v) => setOpts((o) => ({ ...o, importAssetTargets: v }))} label="Metas individuais" /></label>
            </CardBody></Card>
          </TabsContent>

          <TabsContent value="other" className="mt-3">
            <Card><CardBody className="space-y-3 text-sm">
              <label className="flex items-center justify-between gap-3"><span>Renda fixa ({plan.fixedIncome.map((f) => `${f.name}: ${formatBRL(f.value)}`).join(' · ') || 'nenhuma'}) como valor informado manualmente</span><Switch checked={opts.importFixedIncome} onCheckedChange={(v) => setOpts((o) => ({ ...o, importFixedIncome: v }))} label="Renda fixa" /></label>
              <label className="flex items-center justify-between gap-3"><span>Watchlist ({plan.watchlist.length} ativos da aba Recomendações)</span><Switch checked={opts.importWatchlist} onCheckedChange={(v) => setOpts((o) => ({ ...o, importWatchlist: v }))} label="Watchlist" /></label>
              <label className="flex items-center justify-between gap-3"><span>Estimativas pessoais de proventos ({plan.estimates.length}) — sempre exibidas como estimativas</span><Switch checked={opts.importEstimates} onCheckedChange={(v) => setOpts((o) => ({ ...o, importEstimates: v }))} label="Estimativas" /></label>
            </CardBody></Card>
          </TabsContent>
        </Tabs>

        {counts.errors > 0 && <Alert tone="loss" title="Há erros na planilha">Linhas com erro não serão importadas. Revise a aba “Verificações”.</Alert>}
        {running ? (
          <Card><CardBody className="space-y-2"><p className="text-sm font-medium">{running.step}…</p><Progress value={running.pct} /></CardBody></Card>
        ) : (
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="ghost" onClick={() => { setPlan(null); setFile(null); }}>Cancelar</Button>
            <Button onClick={run} disabled={refInvalid || !refDate}><Upload className="h-4 w-4" />Confirmar importação</Button>
          </div>
        )}
      </>)}

      <ImportHistoryCard />
    </div>
  );
}

function ImportHistoryCard() {
  const qc = useQueryClient();
  const history = useImportHistory();
  const confirm = useConfirm();
  if (!history.data?.length) return null;
  const revert = async (id: string, name: string | null) => {
    if (!(await confirm({ title: 'Desfazer importação?', description: `Remove as movimentações e proventos criados pela importação de “${name ?? 'arquivo'}”. Posições serão recalculadas.`, confirmLabel: 'Desfazer', destructive: true }))) return;
    try {
      await revertImport(id);
      await Promise.all([...PORTFOLIO_KEYS, ['import-history']].map((k) => qc.invalidateQueries({ queryKey: k })));
      toast.success('Importação desfeita.');
    } catch (e) { toast.error(errorMessage(e)); }
  };
  return (
    <Card>
      <CardHeader title="Histórico de importações" />
      <CardBody className="space-y-2 pt-2">
        {history.data.map((h) => (
          <div key={h.id} className="flex items-center justify-between gap-2 text-sm">
            <span className="min-w-0"><span className="block truncate font-medium">{h.file_name ?? h.kind}</span><span className="text-[11px] text-muted">{formatDateTime(h.created_at)} · {h.kind === 'xlsx' ? 'Planilha' : 'Backup'}</span></span>
            <span className="flex items-center gap-2"><Badge tone={h.status === 'completed' ? 'gain' : h.status === 'reverted' ? 'neutral' : 'loss'}>{h.status === 'completed' ? 'concluída' : h.status === 'reverted' ? 'desfeita' : 'falhou'}</Badge>
              {h.kind === 'xlsx' && h.status === 'completed' && <Button size="sm" variant="ghost" onClick={() => revert(h.id, h.file_name)}><RotateCcw className="h-4 w-4" />Desfazer</Button>}</span>
          </div>
        ))}
      </CardBody>
    </Card>
  );
}

function ExportPanel() {
  const { model, data, portfolio } = usePortfolioModel();
  const { user } = useAuth();
  const [busy, setBusy] = useState<string | null>(null);
  const catName = (id: string | null) => data.categories.find((c) => c.id === id)?.name ?? '';
  const stamp = todayISO();
  const wrap = async (key: string, fn: () => Promise<void> | void) => {
    setBusy(key);
    try { await fn(); } catch (e) { toast.error(errorMessage(e)); } finally { setBusy(null); }
  };
  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
      <Card>
        <CardHeader title="Exportar dados" subtitle={`Carteira: ${portfolio?.name ?? ''}`} />
        <CardBody className="space-y-2">
          <Button className="w-full justify-start" variant="outline" loading={busy === 'xlsx'} disabled={!model} onClick={() => wrap('xlsx', () => exportXLSX([
            holdingsSheet(model!, catName), transactionsSheet(data.transactions, data.assets), receiptsSheet(data.receipts, data.assets), allocationSheet(model!),
          ], `investcontrol-${stamp}.xlsx`))}><FileSpreadsheet className="h-4 w-4" />Excel (XLSX) — carteira, movimentações, proventos e alocação</Button>
          <Button className="w-full justify-start" variant="outline" disabled={!model} onClick={() => exportCSV(transactionsSheet(data.transactions, data.assets), `movimentacoes-${stamp}.csv`)}><Download className="h-4 w-4" />CSV — movimentações</Button>
          <Button className="w-full justify-start" variant="outline" disabled={!model} onClick={() => exportCSV(receiptsSheet(data.receipts, data.assets), `proventos-${stamp}.csv`)}><Download className="h-4 w-4" />CSV — proventos</Button>
          <Button className="w-full justify-start" variant="outline" disabled={!model} onClick={() => exportCSV(holdingsSheet(model!, catName), `carteira-${stamp}.csv`)}><Download className="h-4 w-4" />CSV — carteira</Button>
          <p className="text-xs text-muted">Relatórios em PDF ficam em <Link to="/relatorios" className="font-semibold text-brand-600 dark:text-brand-400">Relatórios</Link>.</p>
        </CardBody>
      </Card>
      <Card>
        <CardHeader title="Backup completo (JSON)" subtitle="Todos os seus dados pessoais, de todas as carteiras." />
        <CardBody className="space-y-2">
          <Button className="w-full justify-start" loading={busy === 'backup'} onClick={() => wrap('backup', async () => {
            const b = await createBackup(user!.id);
            downloadBlob(new Blob([JSON.stringify(b, null, 1)], { type: 'application/json' }), `investcontrol-backup-${stamp}.json`);
            toast.success('Backup gerado. Guarde-o em local seguro (contém dados financeiros pessoais).');
          })}><FileJson className="h-4 w-4" />Baixar backup</Button>
          <p className="text-xs text-muted">Inclui soma de verificação (SHA-256) para validar a integridade na restauração.</p>
        </CardBody>
      </Card>
    </div>
  );
}

function RestorePanel() {
  const qc = useQueryClient();
  const { user } = useAuth();
  const [backup, setBackup] = useState<Backup | null>(null);
  const [preview, setPreview] = useState<RestorePreview | null>(null);
  const [step, setStep] = useState<string | null>(null);
  const onFile = async (f?: File) => {
    if (!f) return;
    try {
      const json = JSON.parse(await f.text());
      setBackup(json); setPreview(await validateBackup(json));
    } catch { toast.error('Arquivo JSON inválido.'); }
  };
  const restore = async () => {
    if (!backup || !user) return;
    try {
      const r = await restoreBackup(backup, user.id, setStep);
      await qc.invalidateQueries();
      if (r.errors.length) toast.warning(`Restaurado com ${r.errors.length} aviso(s): ${r.errors.slice(0, 2).join(' · ')}`);
      else toast.success(`Restaurado: ${r.portfolios.join(', ')}`);
      setBackup(null); setPreview(null);
    } catch (e) { toast.error(errorMessage(e)); } finally { setStep(null); }
  };
  return (
    <Card>
      <CardHeader title="Restaurar backup" subtitle="O conteúdo é validado antes; as carteiras do backup são restauradas como novas carteiras (sem sobrescrever nem duplicar as atuais)." />
      <CardBody className="space-y-3">
        <input type="file" accept="application/json,.json" onChange={(e) => onFile(e.target.files?.[0])} className="block w-full text-sm file:mr-3 file:rounded-lg file:border-0 file:bg-muted file:px-3 file:py-2 file:text-sm file:font-semibold" />
        {preview && (
          <div className="space-y-2">
            {preview.errors.map((e, i) => <Alert key={i} tone="loss">{e}</Alert>)}
            {preview.warnings.map((e, i) => <Alert key={i} tone="warn">{e}</Alert>)}
            <p className="text-sm">Backup de {formatDateTime(backup?.created_at)} · {preview.portfolios.map((p) => `${p.name} (${p.transactions} mov.)`).join(', ')}</p>
            <p className="text-xs text-muted">{Object.entries(preview.counts).filter(([, v]) => v > 0).map(([k, v]) => `${k}: ${v}`).join(' · ')}</p>
            {step ? <p className="text-sm">{step}…</p> : <Button onClick={restore} disabled={!preview.ok}>Restaurar como novas carteiras</Button>}
          </div>
        )}
      </CardBody>
    </Card>
  );
}

export default function ImportExport() {
  return (
    <div>
      <PageHeader title="Importação e exportação" subtitle="Importe a planilha, exporte relatórios e faça backup dos seus dados." />
      <Tabs defaultValue="import">
        <TabsList className="mb-4"><TabsTrigger value="import">Importar planilha</TabsTrigger><TabsTrigger value="export">Exportar e backup</TabsTrigger><TabsTrigger value="restore">Restaurar</TabsTrigger></TabsList>
        <TabsContent value="import"><ImportWizard /></TabsContent>
        <TabsContent value="export"><ExportPanel /></TabsContent>
        <TabsContent value="restore"><RestorePanel /></TabsContent>
      </Tabs>
    </div>
  );
}
