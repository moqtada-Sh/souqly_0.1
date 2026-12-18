// Empty state: a small illustration, one line of title, one line of help, and an optional action.
import type { ReactNode } from 'react';
import { NoResultsArt } from '@/components/brand/Illustrations';

export function EmptyState({ title, body, action, art }: { title: string; body?: string; action?: ReactNode; art?: ReactNode }) {
  return (
    <div className="flex flex-col items-center px-6 py-16 text-center" role="status">
      {art ?? <NoResultsArt className="w-36" />}
      <h2 className="mt-5 font-display text-2xl font-semibold">{title}</h2>
      {body && <p className="mt-2 max-w-[46ch] text-muted-foreground">{body}</p>}
      {action && <div className="mt-6">{action}</div>}
    </div>
  );
}
