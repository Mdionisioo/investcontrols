import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Activity, Check, KeyRound, Plus, RefreshCw, Shield, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import QRCode from 'qrcode';
import { supabase } from '@/lib/supabase';
import { callFunction } from '@/lib/functions';
import { useAuth } from '@/state/AuthProvider';
import { usePrefs } from '@/state/PrefsProvider';
import {
  useAuditLogs, useBrokers, useCategories, useDeleteBroker, useDeleteCategory, useDeletePortfolio, useLatestIndicators, usePortfolios,
  useProfile, useSaveBroker, useSaveCategory, useSavePortfolio, useSettings, useSyncStatus, useUpdateSettings, PORTFOLIO_KEYS,
} from '@/data/queries';
import { usePortfolioModel } from '@/data/model';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Field, Input, Select } from '@/components/ui/input';
import { Alert, Badge, Segmented, Switch, Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/misc';
import { useConfirm } from '@/components/ui/dialog';
import { PageHeader } from '@/components/common';
import { createBackup } from '@/features/export/backup';
import { downloadBlob } from '@/lib/utils';
import { formatBRL, formatDate, formatDateTime, formatNumber, formatRelative, parseBRNumber } from '@/lib/format';
import { errorMessage } from '@/lib/errors';
import { pushSupported, subscribePush, unsubscribePush } from '@/lib/pwa';
import { passwordProblems } from './auth/Signup';
import { todayISO } from '@domain/dates.ts';

function AccountTab() {
  const { user, signOut } = useAuth();
  const profile = useProfile();
  const qc = useQueryClient();
  const confirm = useConfirm();
  const [name, setName] = useState('');
  const [pw, setPw] = useState({ next: '', confirm: '' });
  const [factors, setFactors] = useState<{ id: string; status: string; friendly_name?: string }[]>([]);
  const [enroll, setEnroll] = useState<{ id: string; qr: string; secret: string } | null>(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  useEffect(() => { setName(profile.data?.display_name ?? ''); }, [profile.data]);
  const loadFactors = async () => { const { data } = await supabase.auth.mfa.listFactors(); setFactors((data?.all ?? []).filter((f) => f.factor_type === 'totp')); };
  useEffect(() => { void loadFactors(); }, []);

  const saveName = async () => { const { error } = await supabase.from('profiles').update({ display_name: name.trim() || null }).eq('id', user!.id); if (error) toast.error(errorMessage(error)); else { toast.success('Nome atualizado.'); qc.invalidateQueries({ queryKey: ['profile'] }); } };
  const changePassword = async () => {
    const p = passwordProblems(pw.next); if (p) return toast.error(p);
    if (pw.next !== pw.confirm) return toast.error('As senhas não conferem.');
    setBusy('pw');
    const { error } = await supabase.auth.updateUser({ password: pw.next });
    setBusy(null);
    if (error) toast.error(errorMessage(error)); else { toast.success('Senha alterada.'); setPw({ next: '', confirm: '' }); }
  };
  const startEnroll = async () => {
    setBusy('mfa');
    for (const f of factors.filter((x) => x.status !== 'verified')) await supabase.auth.mfa.unenroll({ factorId: f.id });
    const { data, error } = await supabase.auth.mfa.enroll({ factorType: 'totp', friendlyName: `InvestControl ${new Date().toLocaleDateString('pt-BR')}` });
    setBusy(null);
    if (error || !data) return toast.error(errorMessage(error));
    const qr = data.totp.qr_code?.startsWith('data:') ? data.totp.qr_code : await QRCode.toDataURL(data.totp.uri);
    setEnroll({ id: data.id, qr, secret: data.totp.secret });
  };
  const verifyEnroll = async () => {
    if (!enroll) return;
    const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: enroll.id, code });
    if (error) return toast.error(errorMessage(error));
    toast.success('Verificação em duas etapas ativada.'); setEnroll(null); setCode(''); void loadFactors();
  };
  const removeFactor = async (id: string) => {
    if (!(await confirm({ title: 'Desativar a verificação em duas etapas?', destructive: true, confirmLabel: 'Desativar' }))) return;
    const { error } = await supabase.auth.mfa.unenroll({ factorId: id });
    if (error) toast.error(errorMessage(error)); else { toast.success('Desativada.'); void loadFactors(); }
  };
  const exportData = async () => {
    setBusy('export');
    try {
      const b = await createBackup(user!.id);
      downloadBlob(new Blob([JSON.stringify({ ...b, account: { email: user?.email, created_at: user?.created_at } }, null, 1)], { type: 'application/json' }), `meus-dados-investcontrol-${todayISO()}.json`);
    } catch (e) { toast.error(errorMessage(e)); } finally { setBusy(null); }
  };
  const deleteAccount = async () => {
    if (!(await confirm({ title: 'Excluir a conta definitivamente?', description: 'Todos os seus dados (carteiras, movimentações, proventos, metas) serão apagados e não poderão ser recuperados. Faça um backup antes.', confirmLabel: 'Excluir conta', destructive: true, requireText: 'EXCLUIR' }))) return;
    setBusy('delete');
    try { await callFunction('delete-account', { method: 'POST', body: { confirm: 'EXCLUIR' } }); toast.success('Conta excluída.'); await signOut(); }
    catch (e) { toast.error(errorMessage(e)); } finally { setBusy(null); }
  };
  const verified = factors.filter((f) => f.status === 'verified');

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
      <Card><CardHeader title="Perfil" /><CardBody className="space-y-3">
        <Field label="E-mail">{(id) => <Input id={id} value={user?.email ?? ''} disabled />}</Field>
        <Field label="Nome">{(id) => <Input id={id} value={name} onChange={(e) => setName(e.target.value)} />}</Field>
        <Button size="sm" onClick={saveName}>Salvar</Button>
        <p className="text-xs text-muted">Conta criada em {formatDateTime(user?.created_at)} · e-mail {user?.email_confirmed_at ? 'verificado' : 'não verificado'} · login via {user?.app_metadata?.provider === 'google' ? 'Google' : 'e-mail e senha'}</p>
      </CardBody></Card>
      <Card><CardHeader title="Alterar senha" /><CardBody className="space-y-3">
        <Field label="Nova senha" hint="Mínimo de 8 caracteres, com letras e números.">{(id) => <Input id={id} type="password" autoComplete="new-password" value={pw.next} onChange={(e) => setPw((p) => ({ ...p, next: e.target.value }))} />}</Field>
        <Field label="Confirme a nova senha">{(id) => <Input id={id} type="password" autoComplete="new-password" value={pw.confirm} onChange={(e) => setPw((p) => ({ ...p, confirm: e.target.value }))} />}</Field>
        <Button size="sm" onClick={changePassword} loading={busy === 'pw'}><KeyRound className="h-4 w-4" />Alterar senha</Button>
      </CardBody></Card>
      <Card><CardHeader title="Verificação em duas etapas (TOTP)" subtitle="Use Google Authenticator, 1Password, Authy etc." /><CardBody className="space-y-3">
        {verified.length ? verified.map((f) => <div key={f.id} className="flex items-center justify-between text-sm"><span className="flex items-center gap-2"><Shield className="h-4 w-4 text-gain" />Ativa · {f.friendly_name}</span><Button size="sm" variant="ghost" onClick={() => removeFactor(f.id)}>Desativar</Button></div>)
          : enroll ? (
            <div className="space-y-3">
              <img src={enroll.qr} alt="QR code para o aplicativo autenticador" className="h-44 w-44 rounded-xl bg-white p-2" />
              <p className="break-all text-xs text-muted">Chave manual: <code>{enroll.secret}</code></p>
              <Field label="Código de 6 dígitos">{(id) => <Input id={id} inputMode="numeric" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />}</Field>
              <Button size="sm" onClick={verifyEnroll} disabled={code.length !== 6}><Check className="h-4 w-4" />Confirmar</Button>
            </div>
          ) : <Button size="sm" onClick={startEnroll} loading={busy === 'mfa'}><Shield className="h-4 w-4" />Ativar</Button>}
      </CardBody></Card>
      <Card><CardHeader title="Dados pessoais" /><CardBody className="space-y-3">
        <Button size="sm" variant="outline" onClick={exportData} loading={busy === 'export'}>Exportar meus dados (JSON)</Button>
        <div className="rounded-xl border border-red-500/30 p-3">
          <p className="text-sm font-semibold text-loss">Excluir conta</p>
          <p className="mb-2 text-xs text-muted">Remove permanentemente a conta e todos os dados financeiros.</p>
          <Button size="sm" variant="destructive" onClick={deleteAccount} loading={busy === 'delete'}><Trash2 className="h-4 w-4" />Excluir minha conta</Button>
        </div>
      </CardBody></Card>
    </div>
  );
}

const PORTFOLIO_TEMPLATES = ['Carteira principal', 'Reserva de emergência', 'Carteira de dividendos', 'Carteira de longo prazo', 'Carteira de criptomoedas'];

function PortfoliosTab() {
  const portfolios = usePortfolios();
  const save = useSavePortfolio();
  const del = useDeletePortfolio();
  const settings = useSettings();
  const updateSettings = useUpdateSettings();
  const confirm = useConfirm();
  const { setPortfolioId } = usePrefs();
  const [newName, setNewName] = useState('');
  const create = async (name: string) => {
    if (!name.trim()) return;
    try {
      const p = await save.mutateAsync({ name: name.trim(), monthly_contribution: 0 });
      await supabase.rpc('create_default_targets', { p_portfolio: p.id });
      toast.success(`Carteira “${name}” criada com as metas padrão (editáveis em Aportes › Metas).`); setNewName('');
    } catch (e) { toast.error(errorMessage(e)); }
  };
  return (
    <div className="space-y-3">
      {(portfolios.data ?? []).map((p) => (
        <Card key={p.id}><CardBody className="grid items-end gap-3 sm:grid-cols-[1fr_160px_auto]">
          <Field label="Nome">{(id) => <Input id={id} defaultValue={p.name} onBlur={(e) => e.target.value.trim() && e.target.value !== p.name && save.mutate({ id: p.id, name: e.target.value.trim() })} />}</Field>
          <Field label="Aporte mensal (R$)">{(id) => <Input id={id} inputMode="decimal" defaultValue={String(p.monthly_contribution).replace('.', ',')} onBlur={(e) => { const v = parseBRNumber(e.target.value); if (v != null && v !== Number(p.monthly_contribution)) save.mutate({ id: p.id, monthly_contribution: v }); }} />}</Field>
          <div className="flex flex-wrap gap-2">
            {settings.data?.default_portfolio_id === p.id ? <Badge tone="brand">padrão</Badge> : <Button size="sm" variant="ghost" onClick={() => updateSettings.mutate({ default_portfolio_id: p.id })}>Tornar padrão</Button>}
            <Button size="sm" variant="ghost" onClick={() => setPortfolioId(p.id)}>Abrir</Button>
            <Button size="sm" variant="ghost" onClick={() => save.mutate({ id: p.id, archived: !p.archived })}>{p.archived ? 'Reativar' : 'Arquivar'}</Button>
            <Button size="sm" variant="ghost" aria-label="Excluir carteira" onClick={async () => {
              if ((portfolios.data ?? []).length <= 1) return toast.error('Mantenha ao menos uma carteira.');
              if (await confirm({ title: `Excluir “${p.name}”?`, description: 'Todas as movimentações, proventos, metas e históricos desta carteira serão apagados.', destructive: true, confirmLabel: 'Excluir', requireText: 'EXCLUIR' })) del.mutate(p.id);
            }}><Trash2 className="h-4 w-4" /></Button>
          </div>
        </CardBody></Card>
      ))}
      <Card><CardBody className="space-y-3">
        <div className="flex gap-2"><Input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Nome da nova carteira" aria-label="Nome da nova carteira" /><Button onClick={() => create(newName)}><Plus className="h-4 w-4" />Criar</Button></div>
        <div className="flex flex-wrap gap-2">{PORTFOLIO_TEMPLATES.filter((t) => !(portfolios.data ?? []).some((p) => p.name === t)).map((t) => <Button key={t} size="sm" variant="outline" onClick={() => create(t)}>{t}</Button>)}</div>
      </CardBody></Card>
    </div>
  );
}

function CategoriesTab() {
  const cats = useCategories();
  const save = useSaveCategory();
  const del = useDeleteCategory();
  const confirm = useConfirm();
  const [name, setName] = useState('');
  return (
    <Card><CardBody className="space-y-2">
      {(cats.data ?? []).map((c) => (
        <div key={c.id} className="flex items-center gap-2">
          <input type="color" defaultValue={c.color ?? '#64748b'} onBlur={(e) => e.target.value !== c.color && save.mutate({ id: c.id, color: e.target.value })} className="h-9 w-9 shrink-0 rounded-lg border border-app bg-transparent" aria-label={`Cor de ${c.name}`} />
          <Input defaultValue={c.name} onBlur={(e) => e.target.value.trim() && e.target.value !== c.name && save.mutate({ id: c.id, name: e.target.value.trim() }, { onError: (er) => toast.error(errorMessage(er)) })} aria-label="Nome da categoria" />
          <Button size="icon" variant="ghost" aria-label="Excluir categoria" onClick={async () => { if (await confirm({ title: `Excluir a categoria “${c.name}”?`, description: 'Os ativos ficam sem categoria explícita (passam a usar a categoria padrão do tipo) e a categoria sai das metas.', destructive: true, confirmLabel: 'Excluir' })) del.mutate(c.id, { onError: (er) => toast.error(errorMessage(er)) }); }}><Trash2 className="h-4 w-4" /></Button>
        </div>
      ))}
      <div className="flex gap-2 pt-2"><Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Nova categoria" aria-label="Nova categoria" />
        <Button onClick={() => name.trim() && save.mutate({ name: name.trim(), color: '#64748b', sort_order: 200 }, { onSuccess: () => setName(''), onError: (er) => toast.error(errorMessage(er)) })}><Plus className="h-4 w-4" />Adicionar</Button></div>
    </CardBody></Card>
  );
}

function BrokersTab() {
  const brokers = useBrokers();
  const save = useSaveBroker();
  const del = useDeleteBroker();
  const confirm = useConfirm();
  const [name, setName] = useState('');
  return (
    <Card><CardBody className="space-y-2">
      {(brokers.data ?? []).length === 0 && <p className="text-sm text-muted">Nenhuma corretora cadastrada.</p>}
      {(brokers.data ?? []).map((b) => (
        <div key={b.id} className="flex items-center gap-2">
          <Input defaultValue={b.name} onBlur={(e) => e.target.value.trim() && e.target.value !== b.name && save.mutate({ id: b.id, name: e.target.value.trim() })} aria-label="Nome da corretora" />
          <Button size="icon" variant="ghost" aria-label="Excluir corretora" onClick={async () => { if (await confirm({ title: `Excluir “${b.name}”?`, description: 'As movimentações ficam sem corretora informada.', destructive: true, confirmLabel: 'Excluir' })) del.mutate(b.id); }}><Trash2 className="h-4 w-4" /></Button>
        </div>
      ))}
      <div className="flex gap-2 pt-2"><Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Ex.: XP, Rico, NuInvest, Binance" aria-label="Nova corretora" />
        <Button onClick={() => name.trim() && save.mutate({ name: name.trim() }, { onSuccess: () => setName(''), onError: (er) => toast.error(errorMessage(er)) })}><Plus className="h-4 w-4" />Adicionar</Button></div>
    </CardBody></Card>
  );
}

const NOTIF_TYPES: [string, string][] = [
  ['dividend_announced', 'Dividendos anunciados'], ['dividend_upcoming', 'Próximos pagamentos'], ['dividend_pending_confirmation', 'Dividendos pendentes de confirmação'],
  ['fixed_income_maturity', 'Vencimento de renda fixa'], ['monthly_contribution_goal', 'Meta mensal de aporte atingida'], ['investment_reminder', 'Lembrete de investimento'],
  ['price_below_target', 'Ativo abaixo do preço-alvo / alertas de preço'], ['asset_concentration', 'Ativo excessivamente concentrado'], ['allocation_off_target', 'Carteira fora da meta'],
  ['financial_goal_reached', 'Meta financeira atingida'], ['quote_sync_failure', 'Falha na atualização de cotações'],
];

function NotificationsTab() {
  const settings = useSettings();
  const update = useUpdateSettings();
  const prefs = (settings.data?.notification_prefs ?? {}) as Record<string, unknown>;
  const set = (k: string, v: unknown) => update.mutate({ notification_prefs: { ...prefs, [k]: v } });
  const support = pushSupported();
  const [busy, setBusy] = useState(false);
  const togglePush = async (on: boolean) => {
    setBusy(true);
    try {
      if (on) {
        const sub = await subscribePush();
        const { error } = await supabase.from('push_subscriptions').upsert({ endpoint: sub.endpoint, p256dh: sub.keys?.p256dh, auth: sub.keys?.auth, user_agent: navigator.userAgent }, { onConflict: 'endpoint' });
        if (error) throw error;
        set('push_enabled', true);
        toast.success('Notificações push ativadas neste dispositivo.');
      } else {
        const endpoint = await unsubscribePush();
        if (endpoint) await supabase.from('push_subscriptions').delete().eq('endpoint', endpoint);
        set('push_enabled', false);
      }
    } catch (e) { toast.error(errorMessage(e)); } finally { setBusy(false); }
  };
  const test = async () => {
    try { const r = await callFunction<{ push: { sent: number; reason?: string }; push_configured: boolean }>('notifications-dispatch', { method: 'POST', body: { test: true } });
      toast.success(r.push_configured ? `Notificação de teste criada; push enviado para ${r.push.sent} dispositivo(s).` : 'Notificação de teste criada no app (push não configurado no servidor).'); }
    catch (e) { toast.error(errorMessage(e)); }
  };
  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
      <Card><CardHeader title="Tipos de alerta" /><CardBody className="space-y-3">
        {NOTIF_TYPES.map(([k, label]) => <label key={k} className="flex items-center justify-between gap-3 text-sm"><span>{label}</span><Switch checked={prefs[k] !== false} onCheckedChange={(v) => set(k, v)} label={label} /></label>)}
      </CardBody></Card>
      <div className="space-y-4">
        <Card><CardHeader title="Notificações push" subtitle="Recebidas mesmo com o app fechado." /><CardBody className="space-y-3">
          {support.ok ? <label className="flex items-center justify-between gap-3 text-sm"><span>Ativar neste dispositivo</span><Switch checked={prefs.push_enabled === true} disabled={busy} onCheckedChange={togglePush} label="Push" /></label>
            : <Alert tone="info">{support.reason} As notificações continuam disponíveis dentro do app.</Alert>}
          <Button size="sm" variant="outline" onClick={test}>Enviar notificação de teste</Button>
          <p className="text-xs text-muted">Horário silencioso: 22h às 7h (Brasília).</p>
        </CardBody></Card>
        <Card><CardHeader title="Parâmetros" /><CardBody className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Dia do lembrete de aporte">{(id) => <Input id={id} type="number" min={1} max={28} defaultValue={String(prefs.reminder_day ?? 5)} onBlur={(e) => set('reminder_day', Math.min(28, Math.max(1, Number(e.target.value) || 5)))} />}</Field>
          <Field label="Limite de concentração por ativo (%)">{(id) => <Input id={id} type="number" min={5} max={100} defaultValue={String(prefs.concentration_threshold_pct ?? 25)} onBlur={(e) => set('concentration_threshold_pct', Math.min(100, Math.max(5, Number(e.target.value) || 25)))} />}</Field>
        </CardBody></Card>
      </div>
    </div>
  );
}

function PreferencesTab() {
  const settings = useSettings();
  const update = useUpdateSettings();
  const { theme, setTheme } = usePrefs();
  const s = settings.data;
  if (!s) return null;
  const pct = (v: number) => String(Math.round(v * 10000) / 100).replace('.', ',');
  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
      <Card><CardHeader title="Aparência e privacidade" /><CardBody className="space-y-4">
        <div><p className="mb-1.5 text-xs font-medium text-muted">Tema</p><Segmented value={theme} onChange={setTheme} options={[{ value: 'system', label: 'Automático' }, { value: 'light', label: 'Claro' }, { value: 'dark', label: 'Escuro' }]} /></div>
        <label className="flex items-center justify-between gap-3 text-sm"><span>Ocultar valores ao abrir o app</span><Switch checked={s.hide_values} onCheckedChange={(v) => update.mutate({ hide_values: v })} label="Ocultar valores" /></label>
        <label className="flex items-start justify-between gap-3 text-sm"><span>Cache offline neste dispositivo<span className="block text-xs text-muted">Guarda os últimos dados da carteira no aparelho para consulta sem internet. Apagado automaticamente ao sair.</span></span><Switch checked={s.offline_cache_enabled} onCheckedChange={(v) => update.mutate({ offline_cache_enabled: v })} label="Cache offline" /></label>
      </CardBody></Card>
      <Card><CardHeader title="Proventos e reinvestimento" /><CardBody className="space-y-3">
        <Field label="Política de reinvestimento ao confirmar recebimento">{(id) => <Select id={id} value={s.reinvestment_policy} onChange={(e) => update.mutate({ reinvestment_policy: e.target.value as 'keep' | 'reinvest' | 'ask' })}><option value="ask">Perguntar</option><option value="keep">Manter como saldo</option><option value="reinvest">Sugerir reinvestimento</option></Select>}</Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="IRRF sobre JCP (%)" hint="17,5% desde 01/2026 (LC 224/2025).">{(id) => <Input id={id} inputMode="decimal" defaultValue={pct(Number(s.jcp_withholding_rate))} onBlur={(e) => { const v = parseBRNumber(e.target.value); if (v != null) update.mutate({ jcp_withholding_rate: v / 100 }); }} />}</Field>
          <Field label="IRRF sobre dividendos (%)" hint="Retenção de 10% só acima de R$ 50 mil/mês por empresa (Lei 15.270/2025).">{(id) => <Input id={id} inputMode="decimal" defaultValue={pct(Number(s.dividend_withholding_rate))} onBlur={(e) => { const v = parseBRNumber(e.target.value); if (v != null) update.mutate({ dividend_withholding_rate: v / 100 }); }} />}</Field>
        </div>
      </CardBody></Card>
      <Card><CardHeader title="Frequência de atualização" subtitle="Preferência; o servidor respeita os limites gratuitos das APIs." /><CardBody className="grid grid-cols-2 gap-3">
        <Field label="Ações/FIIs (min, ≥ 30)">{(id) => <Input id={id} type="number" min={30} defaultValue={String(s.quote_refresh_minutes)} onBlur={(e) => update.mutate({ quote_refresh_minutes: Math.max(30, Number(e.target.value) || 30) })} />}</Field>
        <Field label="Criptomoedas (min, ≥ 5)">{(id) => <Input id={id} type="number" min={5} defaultValue={String(s.crypto_refresh_minutes)} onBlur={(e) => update.mutate({ crypto_refresh_minutes: Math.max(5, Number(e.target.value) || 5) })} />}</Field>
      </CardBody></Card>
    </div>
  );
}

const PROVIDERS: Record<string, { name: string; what: string }> = {
  brapi: { name: 'brapi.dev', what: 'Ações, FIIs, FIAGROs, ETFs, BDRs, Ibovespa e IFIX' },
  coingecko: { name: 'CoinGecko', what: 'Criptomoedas (BRL)' },
  bcb: { name: 'Banco Central (SGS)', what: 'CDI, Selic, IPCA, dólar e euro (PTAX)' },
  tesouro: { name: 'Tesouro Transparente', what: 'Preços e taxas do Tesouro Direto' },
  finnhub: { name: 'Finnhub', what: 'Ações/ETFs internacionais' },
};

function IntegrationsTab() {
  const sync = useSyncStatus();
  const latest = useLatestIndicators();
  const audit = useAuditLogs();
  const qc = useQueryClient();
  const { pid } = usePortfolioModel();
  const [busy, setBusy] = useState(false);
  const month = todayISO().slice(0, 7) + '-01';
  const reconcile = async () => {
    setBusy(true);
    const { data, error } = await supabase.rpc('reconcile_positions', { p_portfolio: pid });
    setBusy(false);
    if (error) return toast.error(errorMessage(error));
    await Promise.all(PORTFOLIO_KEYS.map((k) => qc.invalidateQueries({ queryKey: k })));
    toast.success(`Posições recalculadas a partir das movimentações (${(data ?? []).length} ativos).`);
  };
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {Object.entries(PROVIDERS).map(([k, p]) => {
          const st = sync.data?.providers.find((x) => x.provider === k);
          const usage = sync.data?.usage.find((u) => u.provider === k && u.period_start === month)?.requests ?? 0;
          const caps = (st?.capabilities ?? {}) as Record<string, unknown>;
          const backoff = st?.backoff_until && new Date(st.backoff_until) > new Date();
          return (
            <Card key={k}><CardBody className="space-y-1.5 text-sm">
              <div className="flex items-center justify-between"><span className="font-semibold">{p.name}</span>
                <Badge tone={!st ? 'neutral' : st.consecutive_failures === 0 ? 'gain' : backoff ? 'warn' : 'loss'}>{!st ? 'sem execuções' : st.consecutive_failures === 0 ? 'operando' : backoff ? 'em espera' : 'com falhas'}</Badge></div>
              <p className="text-xs text-muted">{p.what}</p>
              <p className="text-xs">Último sucesso: {st?.last_success_at ? `${formatDateTime(st.last_success_at)} (${formatRelative(st.last_success_at)})` : '—'}</p>
              {st?.last_error && st.consecutive_failures > 0 && <p className="text-xs text-loss">Erro: {st.last_error}</p>}
              <p className="text-xs text-muted">Requisições no mês: {usage.toLocaleString('pt-BR')}{k === 'brapi' ? ' de 15.000 (plano gratuito)' : k === 'coingecko' ? ' de 10.000 (chave Demo)' : ''}</p>
              {k === 'brapi' && caps.token_configured === false && <Alert tone="warn">Token BRAPI_TOKEN não configurado: apenas PETR4, VALE3, ITUB4 e MGLU3 são atualizados. Veja docs/CONFIGURACAO.md.</Alert>}
              {k === 'brapi' && caps.dividends === false && <p className="text-xs text-warn">Proventos automáticos indisponíveis no plano atual — use o cadastro manual.</p>}
              {k === 'tesouro' && typeof caps.latest_base_date === 'string' && <p className="text-xs text-muted">Data-base mais recente publicada: {formatDate(caps.latest_base_date)}</p>}
            </CardBody></Card>
          );
        })}
      </div>
      <Card><CardHeader title="Indicadores mais recentes" /><CardBody className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-3">
        {[['CDI (a.a.)', 'CDI_ANUAL', '%'], ['Meta Selic', 'SELIC_META', '%'], ['IPCA 12 meses', 'IPCA_12M', '%'], ['Dólar PTAX', 'USD_BRL', 'R$'], ['Euro PTAX', 'EUR_BRL', 'R$']].map(([l, k, u]) => {
          const v = latest.data?.[k];
          return <div key={k} className="rounded-xl bg-muted px-3 py-2"><p className="text-xs text-muted">{l}</p><p className="font-semibold">{v ? (u === 'R$' ? formatBRL(v.value) : `${formatNumber(v.value)}%`) : '—'}</p>{v?.date && <p className="text-[10px] text-muted">{formatDate(v.date)}</p>}</div>;
        })}
      </CardBody></Card>
      <Card><CardHeader title="Execuções recentes" action={<Button size="sm" variant="ghost" onClick={() => sync.refetch()}><RefreshCw className="h-4 w-4" /></Button>} />
        <CardBody className="max-h-80 space-y-1 overflow-y-auto pt-2 text-xs">
          {(sync.data?.logs ?? []).map((l) => (
            <div key={l.id} className="flex items-start justify-between gap-2 border-b border-app py-1.5">
              <span className="min-w-0"><span className="font-medium">{l.job}</span> <span className="text-muted">{formatDateTime(l.started_at)}</span>{l.message && <span className="block truncate text-muted">{l.message}</span>}</span>
              <span className="shrink-0 text-right"><Badge tone={l.status === 'success' ? 'gain' : l.status === 'skipped' ? 'neutral' : l.status === 'partial' ? 'warn' : 'loss'}>{l.status}</Badge><span className="block text-muted">{l.items_ok}/{l.items_total} · {l.requests_made} req.</span></span>
            </div>
          ))}
          {!sync.data?.logs.length && <p className="text-muted">Nenhuma execução registrada ainda (verifique se o agendamento foi configurado — docs/CONFIGURACAO.md).</p>}
        </CardBody></Card>
      <Card><CardHeader title="Reconciliação e auditoria" /><CardBody className="space-y-3">
        <Button size="sm" variant="outline" onClick={reconcile} loading={busy}><Activity className="h-4 w-4" />Recalcular posições a partir das movimentações</Button>
        <div className="max-h-60 space-y-1 overflow-y-auto text-xs">
          {(audit.data ?? []).slice(0, 50).map((a) => <p key={a.id} className="text-muted"><span className="text-fg">{formatDateTime(a.created_at)}</span> · {({ insert: 'criou', update: 'alterou', delete: 'excluiu' } as Record<string, string>)[a.action] ?? a.action} · {a.table_name}</p>)}
        </div>
      </CardBody></Card>
    </div>
  );
}

export default function Settings() {
  const [params] = useSearchParams();
  return (
    <div>
      <PageHeader title="Configurações" />
      <Tabs defaultValue={params.get('tab') ?? 'conta'}>
        <TabsList className="mb-4">
          <TabsTrigger value="conta">Conta e segurança</TabsTrigger><TabsTrigger value="carteiras">Carteiras</TabsTrigger><TabsTrigger value="categorias">Categorias</TabsTrigger>
          <TabsTrigger value="corretoras">Corretoras</TabsTrigger><TabsTrigger value="notificacoes">Notificações</TabsTrigger><TabsTrigger value="preferencias">Preferências</TabsTrigger><TabsTrigger value="integracoes">Integrações</TabsTrigger>
        </TabsList>
        <TabsContent value="conta"><AccountTab /></TabsContent>
        <TabsContent value="carteiras"><PortfoliosTab /></TabsContent>
        <TabsContent value="categorias"><CategoriesTab /></TabsContent>
        <TabsContent value="corretoras"><BrokersTab /></TabsContent>
        <TabsContent value="notificacoes"><NotificationsTab /></TabsContent>
        <TabsContent value="preferencias"><PreferencesTab /></TabsContent>
        <TabsContent value="integracoes"><IntegrationsTab /></TabsContent>
      </Tabs>
    </div>
  );
}
