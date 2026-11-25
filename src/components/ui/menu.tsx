import type { ReactNode } from 'react';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { cn } from '@/lib/utils';

export function Menu({ trigger, items, align = 'end' }: {
  trigger: ReactNode; align?: 'start' | 'end';
  items: ({ label: ReactNode; onSelect: () => void; icon?: ReactNode; destructive?: boolean; disabled?: boolean } | 'separator')[];
}) {
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>{trigger}</DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content align={align} sideOffset={6} className="z-50 min-w-[190px] rounded-xl border border-app bg-elevated p-1 shadow-xl animate-fade-in">
          {items.map((it, i) => it === 'separator'
            ? <DropdownMenu.Separator key={i} className="my-1 h-px bg-[var(--border)]" />
            : (
              <DropdownMenu.Item key={i} disabled={it.disabled} onSelect={it.onSelect}
                className={cn('flex cursor-pointer items-center gap-2 rounded-lg px-3 py-2 text-sm outline-none data-[disabled]:opacity-50 data-[highlighted]:bg-muted', it.destructive ? 'text-loss' : 'text-fg')}>
                {it.icon}{it.label}
              </DropdownMenu.Item>
            ))}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
