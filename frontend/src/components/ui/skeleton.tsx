import { cn } from '@/lib/utils';

/** Sized like the content it stands for (no layout shift). The shimmer runs toward the reading direction. */
export function Skeleton({ className }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={cn(
        'skeleton-shimmer relative overflow-hidden rounded-control bg-muted',
        "after:absolute after:inset-0 after:-translate-x-full after:animate-[shimmer_1.6s_infinite] after:bg-gradient-to-r after:from-transparent after:via-foreground/5 after:to-transparent after:content-['']",
        className,
      )}
    />
  );
}
