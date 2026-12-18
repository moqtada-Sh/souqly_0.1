// Side sheet (Radix Dialog). `side="end"` opens from the inline end: right in LTR, left in RTL.
import * as D from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/utils';

export const Sheet = D.Root;
export const SheetTrigger = D.Trigger;
export const SheetClose = D.Close;

export function SheetContent({
  side = 'end',
  title,
  description,
  children,
  className,
}: {
  side?: 'start' | 'end';
  title: string;
  description?: string;
  children: ReactNode;
  className?: string;
}) {
  const { t } = useTranslation();
  return (
    <D.Portal>
      <D.Overlay className="fixed inset-0 z-50 bg-black/40 backdrop-blur-[2px] data-[state=open]:animate-[fade-in_200ms_ease-out] data-[state=closed]:animate-[fade-out_150ms_ease-in]" />
      <D.Content
        className={cn(
          'fixed inset-y-0 z-50 flex w-[min(24rem,88vw)] flex-col bg-background shadow-lifted outline-none',
          side === 'end'
            ? 'end-0 border-s data-[state=open]:animate-[sheet-in-end_220ms_ease-out] data-[state=closed]:animate-[sheet-out-end_160ms_ease-in]'
            : 'start-0 border-e data-[state=open]:animate-[sheet-in-start_220ms_ease-out] data-[state=closed]:animate-[sheet-out-start_160ms_ease-in]',
          className,
        )}
      >
        <div className="flex items-center justify-between gap-3 border-b px-5 py-4">
          <D.Title className="text-base font-semibold">{title}</D.Title>
          <D.Close className="grid size-8 place-items-center rounded-control text-muted-foreground hover:bg-muted" aria-label={t('nav.closeMenu')}>
            <X className="size-4" />
          </D.Close>
        </div>
        {description ? <D.Description className="sr-only">{description}</D.Description> : <D.Description className="sr-only">{title}</D.Description>}
        <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
      </D.Content>
    </D.Portal>
  );
}
