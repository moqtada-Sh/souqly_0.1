import { Skeleton } from '@/components/ui/skeleton';
import { MsBadge } from './Pager';

/** A stat tile: label, the server time of its block, and the value. */
export function Kpi({ label, value, format, ms }: { label: string; value: number | null; format: (n: number) => string; ms?: number }) {
  const v = value; // no count-up: the number is data, not an answer to an action (F5 motion pass)
  return (
    <div className="flex flex-col gap-3 rounded-store border bg-card p-5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm text-muted-foreground">{label}</span>
        <MsBadge ms={ms} />
      </div>
      {v === null ? <Skeleton className="h-9 w-32" /> : <span className="font-display text-[2rem] leading-none font-semibold tracking-tight" dir="ltr">{format(v)}</span>}
    </div>
  );
}
