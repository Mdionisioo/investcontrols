import { Link } from 'react-router-dom';
import { ChevronRight, LogOut } from 'lucide-react';
import { MORE_NAV } from '@/components/layout/nav';
import { useAuth } from '@/state/AuthProvider';
import { Card } from '@/components/ui/card';

export default function More() {
  const { signOut, user } = useAuth();
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold">Mais</h1>
      <Card className="divide-y divide-[var(--border)]">
        {MORE_NAV.map((n) => (
          <Link key={n.to} to={n.to} className="flex items-center gap-3 px-4 py-3.5 active:bg-muted">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-brand-500/12 text-brand-700 dark:text-brand-300"><n.icon className="h-[18px] w-[18px]" /></span>
            <span className="min-w-0 flex-1"><span className="block text-sm font-semibold">{n.label}</span><span className="block truncate text-xs text-muted">{n.desc}</span></span>
            <ChevronRight className="h-4 w-4 text-muted" />
          </Link>
        ))}
      </Card>
      <Card>
        <button onClick={() => void signOut()} className="flex w-full items-center gap-3 px-4 py-3.5 text-left text-loss"><LogOut className="h-5 w-5" /><span className="text-sm font-semibold">Sair</span><span className="ml-auto truncate text-xs text-muted">{user?.email}</span></button>
      </Card>
      <p className="text-center text-[11px] text-muted">InvestControl · ferramenta de controle pessoal; não é recomendação de investimento.</p>
    </div>
  );
}
