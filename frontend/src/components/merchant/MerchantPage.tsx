import type { ReactNode } from 'react';
import { MsBadge } from './Pager';

/** Merchant/admin page frame: padding, a title row with the page's server time and optional actions. */
export function MerchantPage({ title, lede, ms, actions, children }: { title: string; lede?: ReactNode; ms?: number; actions?: ReactNode; children: ReactNode }) {
  return (
    <div className="mx-auto w-full max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      <header className="flex flex-wrap items-end justify-between gap-x-4 gap-y-3">
        <div className="min-w-0">
          <h1 className="text-h2">{title}</h1>
          {lede && <p className="mt-1.5 text-sm text-muted-foreground">{lede}</p>}
        </div>
        <div className="flex items-center gap-3">
          <MsBadge ms={ms} />
          {actions}
        </div>
      </header>
      {children}
    </div>
  );
}
