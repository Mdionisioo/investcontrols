import type { HTMLAttributes, ReactNode } from 'react';
import * as SwitchPrimitive from '@radix-ui/react-switch';
import * as TabsPrimitive from '@radix-ui/react-tabs';
import { Loader2 } from 'lucide-react';
import { cn } from '@/lib/utils';

export function Badge({ className, tone = 'neutral', ...props }: HTMLAttributes<HTMLSpanElement> & { tone?: 'neutral' | 'gain' | 'loss' | 'warn' | 'brand' | 'info' }) {
  const tones = {
    neutral: 'bg-muted text-muted',
    gain: 'bg-green-500/10 text-gain',
    loss: 'bg-red-500/10 text-loss',
    warn: 'bg-amber-500/15 text-warn',
    brand: 'bg-brand-500/12 text-brand-700 dark:text-brand-300',
    info: 'bg-sky-500/12 text-sky-700 dark:text-sky-300',
  } as const;
  return <span className={cn('inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold leading-4', tones[tone], className)} {...props} />;
}

export function Switch({ checked, onCheckedChange, id, disabled, label }: { checked: boolean; onCheckedChange: (v: boolean) => void; id?: string; disabled?: boolean; label?: string }) {
  return (
    <SwitchPrimitive.Root id={id} checked={checked} onCheckedChange={onCheckedChange} disabled={disabled} aria-label={label}
      className="relative h-6 w-11 shrink-0 rounded-full bg-navy-200 transition data-[state=checked]:bg-brand-500 disabled:opacity-50 dark:bg-navy-700">
      <SwitchPrimitive.Thumb className="block h-5 w-5 translate-x-0.5 rounded-full bg-white shadow transition data-[state=checked]:translate-x-[22px]" />
    </SwitchPrimitive.Root>
  );
}

export const Tabs = TabsPrimitive.Root;
export function TabsList({ className, ...props }: TabsPrimitive.TabsListProps) {
  return <TabsPrimitive.List className={cn('scrollbar-none flex gap-1 overflow-x-auto rounded-xl bg-muted p-1', className)} {...props} />;
}
export function TabsTrigger({ className, ...props }: TabsPrimitive.TabsTriggerProps) {
  return <TabsPrimitive.Trigger className={cn('shrink-0 rounded-lg px-3 py-1.5 text-xs font-semibold text-muted transition data-[state=active]:bg-elevated data-[state=active]:text-fg data-[state=active]:shadow-sm', className)} {...props} />;
}
export const TabsContent = TabsPrimitive.Content;

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn('animate-pulse rounded-lg bg-muted', className)} />;
}

export function Spinner({ className, label = 'Carregando' }: { className?: string; label?: string }) {
  return <Loader2 className={cn('h-5 w-5 animate-spin text-brand-500', className)} aria-label={label} />;
}

export function Progress({ value, className, tone = 'brand' }: { value: number; className?: string; tone?: 'brand' | 'warn' | 'loss' }) {
  const v = Math.max(0, Math.min(100, value));
  const color = tone === 'warn' ? 'bg-amber-500' : tone === 'loss' ? 'bg-red-500' : 'bg-brand-500';
  return (
    <div className={cn('h-2 w-full overflow-hidden rounded-full bg-muted', className)} role="progressbar" aria-valuenow={Math.round(v)} aria-valuemin={0} aria-valuemax={100}>
      <div className={cn('h-full rounded-full transition-[width] duration-500', color)} style={{ width: `${v}%` }} />
    </div>
  );
}

export function EmptyState({ icon, title, description, action, className }: { icon?: ReactNode; title: string; description?: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <div className={cn('flex flex-col items-center justify-center gap-2 px-6 py-10 text-center', className)}>
      {icon && <div className="mb-1 rounded-2xl bg-muted p-3 text-muted">{icon}</div>}
      <p className="text-sm font-semibold text-fg">{title}</p>
      {description && <p className="max-w-sm text-xs text-muted">{description}</p>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}

export function Alert({ tone = 'info', title, children, className, icon }: { tone?: 'info' | 'warn' | 'loss' | 'gain'; title?: ReactNode; children?: ReactNode; className?: string; icon?: ReactNode }) {
  const tones = {
    info: 'border-sky-500/25 bg-sky-500/8 text-sky-900 dark:text-sky-100',
    warn: 'border-amber-500/30 bg-amber-500/10 text-amber-900 dark:text-amber-100',
    loss: 'border-red-500/30 bg-red-500/8 text-red-900 dark:text-red-100',
    gain: 'border-green-500/30 bg-green-500/8 text-green-900 dark:text-green-100',
  } as const;
  return (
    <div className={cn('flex gap-3 rounded-2xl border px-4 py-3 text-sm', tones[tone], className)} role={tone === 'loss' ? 'alert' : 'status'}>
      {icon && <div className="mt-0.5 shrink-0">{icon}</div>}
      <div className="min-w-0">
        {title && <p className="font-semibold">{title}</p>}
        {children && <div className="text-[13px] opacity-90">{children}</div>}
      </div>
    </div>
  );
}

export function Segmented<T extends string>({ value, onChange, options, className, size = 'md' }: { value: T; onChange: (v: T) => void; options: { value: T; label: ReactNode }[]; className?: string; size?: 'sm' | 'md' }) {
  return (
    <div className={cn('scrollbar-none inline-flex max-w-full gap-1 overflow-x-auto rounded-xl bg-muted p-1', className)} role="radiogroup">
      {options.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={value === o.value} onClick={() => onChange(o.value)}
          className={cn('shrink-0 rounded-lg font-semibold transition', size === 'sm' ? 'px-2.5 py-1 text-[11px]' : 'px-3 py-1.5 text-xs',
            value === o.value ? 'bg-elevated text-fg shadow-sm' : 'text-muted hover:text-fg')}>
          {o.label}
        </button>
      ))}
    </div>
  );
}
