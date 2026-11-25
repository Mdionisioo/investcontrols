import { Bell, CheckCheck, Trash2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useDeleteNotification, useMarkNotifications, useNotifications } from '@/data/queries';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge, EmptyState, Skeleton } from '@/components/ui/misc';
import { PageHeader } from '@/components/common';
import { formatDateTime } from '@/lib/format';
import { cn } from '@/lib/utils';

const KIND: Record<string, { label: string; tone: 'info' | 'gain' | 'warn' | 'loss' | 'brand' | 'neutral' }> = {
  dividend_announced: { label: 'Provento anunciado', tone: 'info' }, dividend_upcoming: { label: 'Pagamento próximo', tone: 'info' },
  dividend_pending_confirmation: { label: 'Confirmar recebimento', tone: 'warn' }, fixed_income_maturity: { label: 'Vencimento', tone: 'warn' },
  monthly_contribution_goal: { label: 'Meta de aporte', tone: 'gain' }, investment_reminder: { label: 'Lembrete', tone: 'brand' },
  price_below_target: { label: 'Preço', tone: 'gain' }, asset_concentration: { label: 'Concentração', tone: 'warn' },
  allocation_off_target: { label: 'Alocação', tone: 'warn' }, financial_goal_reached: { label: 'Meta atingida', tone: 'gain' },
  quote_sync_failure: { label: 'Falha de atualização', tone: 'loss' },
};

export default function Notifications() {
  const list = useNotifications();
  const mark = useMarkNotifications();
  const del = useDeleteNotification();
  if (list.isLoading) return <Skeleton className="h-80" />;
  const rows = list.data ?? [];
  const unread = rows.filter((n) => !n.read_at).length;
  return (
    <div>
      <PageHeader title="Notificações" subtitle={unread ? `${unread} não lida(s)` : 'Tudo em dia'}
        actions={<><Button size="sm" variant="outline" asChild><Link to="/configuracoes?tab=notificacoes">Preferências</Link></Button>{unread > 0 && <Button size="sm" onClick={() => mark.mutate('all')}><CheckCheck className="h-4 w-4" />Marcar como lidas</Button>}</>} />
      {rows.length === 0 ? <Card><EmptyState icon={<Bell className="h-5 w-5" />} title="Nenhuma notificação" description="Alertas de proventos, vencimentos, metas e preços aparecem aqui (e como push, se habilitado)." /></Card> : (
        <Card className="divide-y divide-[var(--border)]">
          {rows.map((n) => (
            <div key={n.id} className={cn('flex items-start gap-3 px-4 py-3', !n.read_at && 'bg-brand-500/[0.04]')} onClick={() => !n.read_at && mark.mutate([n.id])}>
              <span className={cn('mt-1.5 h-2 w-2 shrink-0 rounded-full', n.read_at ? 'bg-transparent' : 'bg-brand-500')} />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5"><span className="text-sm font-semibold">{n.title}</span><Badge tone={KIND[n.kind]?.tone ?? 'neutral'}>{KIND[n.kind]?.label ?? n.kind}</Badge></div>
                <p className="text-sm text-muted">{n.body}</p>
                <p className="mt-0.5 text-[11px] text-muted">{formatDateTime(n.created_at)}</p>
              </div>
              <button className="rounded-lg p-1.5 text-muted hover:bg-muted" aria-label="Excluir notificação" onClick={(e) => { e.stopPropagation(); del.mutate(n.id); }}><Trash2 className="h-4 w-4" /></button>
            </div>
          ))}
        </Card>
      )}
    </div>
  );
}
