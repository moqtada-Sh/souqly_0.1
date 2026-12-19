import { cn } from '@/lib/utils';

/** Sized like the content it stands for (no layout shift). Static: motion is kept for the arcade and for answers to
 * what the user does (F5 motion pass), and a loading block is neither. */
export function Skeleton({ className }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={cn(
        'rounded-control bg-muted',
        className,
      )}
    />
  );
}
