import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from './button';

/** Diálogo responsivo: folha inferior no celular, modal centralizado no computador. */
export function Dialog({ open, onOpenChange, title, description, children, footer, wide }: {
  open: boolean; onOpenChange: (v: boolean) => void; title: ReactNode; description?: ReactNode; children: ReactNode; footer?: ReactNode; wide?: boolean;
}) {
  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-navy-950/60 backdrop-blur-[2px] animate-fade-in" />
        <DialogPrimitive.Content
          className={cn(
            'fixed z-50 flex max-h-[92dvh] w-full flex-col border border-app bg-elevated shadow-2xl animate-slide-up focus:outline-none',
            'inset-x-0 bottom-0 rounded-t-[1.5rem] pb-safe sm:inset-auto sm:left-1/2 sm:top-1/2 sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-[1.5rem] sm:pb-0',
            wide ? 'sm:max-w-3xl' : 'sm:max-w-lg',
          )}>
          <div className="mx-auto mt-2 h-1.5 w-10 rounded-full bg-muted sm:hidden" aria-hidden />
          <div className="flex items-start justify-between gap-4 px-5 pb-2 pt-4">
            <div className="min-w-0">
              <DialogPrimitive.Title className="text-base font-semibold text-fg">{title}</DialogPrimitive.Title>
              {description ? <DialogPrimitive.Description className="mt-1 text-xs text-muted">{description}</DialogPrimitive.Description>
                : <DialogPrimitive.Description className="sr-only">{typeof title === 'string' ? title : 'Diálogo'}</DialogPrimitive.Description>}
            </div>
            <DialogPrimitive.Close className="rounded-lg p-1.5 text-muted hover:bg-muted" aria-label="Fechar"><X className="h-5 w-5" /></DialogPrimitive.Close>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-4">{children}</div>
          {footer && <div className="flex flex-wrap justify-end gap-2 border-t border-app px-5 py-3">{footer}</div>}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

// ---- Confirmação de ações destrutivas -------------------------------------------------
interface ConfirmOptions { title: string; description?: ReactNode; confirmLabel?: string; destructive?: boolean; requireText?: string }
const ConfirmCtx = createContext<(o: ConfirmOptions) => Promise<boolean>>(async () => false);

export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [opts, setOpts] = useState<ConfirmOptions | null>(null);
  const [typed, setTyped] = useState('');
  const resolver = useRef<(v: boolean) => void>(() => {});
  const confirm = useCallback((o: ConfirmOptions) => {
    setOpts(o);
    setTyped('');
    return new Promise<boolean>((resolve) => { resolver.current = resolve; });
  }, []);
  const close = (v: boolean) => { resolver.current(v); setOpts(null); };
  const blocked = !!opts?.requireText && typed.trim() !== opts.requireText;
  return (
    <ConfirmCtx.Provider value={confirm}>
      {children}
      <Dialog open={!!opts} onOpenChange={(v) => !v && close(false)} title={opts?.title ?? ''} description={opts?.description}
        footer={<>
          <Button variant="ghost" onClick={() => close(false)}>Cancelar</Button>
          <Button variant={opts?.destructive ? 'destructive' : 'default'} disabled={blocked} onClick={() => close(true)}>{opts?.confirmLabel ?? 'Confirmar'}</Button>
        </>}>
        {opts?.requireText ? (
          <div className="space-y-2">
            <p className="text-sm text-muted">Digite <strong className="text-fg">{opts.requireText}</strong> para confirmar.</p>
            <input autoFocus value={typed} onChange={(e) => setTyped(e.target.value)} className="h-11 w-full rounded-xl border border-app bg-elevated px-3 text-fg" aria-label="Confirmação" />
          </div>
        ) : <div className="h-1" />}
      </Dialog>
    </ConfirmCtx.Provider>
  );
}

export const useConfirm = () => useContext(ConfirmCtx);
