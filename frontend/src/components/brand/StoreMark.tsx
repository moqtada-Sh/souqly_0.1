// Store monogram in a rounded square, in the store's colour (storeColor(slug)). Deterministic.
import { cn } from '@/lib/utils';
import { storeColor } from './storeColor';

const STOP = new Set(['and', 'ltd', 'llc', 'inc', 'plc', 'group', 'the', 'of', '&']);

export function monogram(name: string): string {
  const words = name.split(/[\s-]+/).filter((w) => w && /^[\p{L}\p{N}]/u.test(w) && !STOP.has(w.toLowerCase()));
  const letters = words.slice(0, 2).map((w) => [...w][0]!.toUpperCase());
  return letters.join('') || '?';
}

export function StoreMark({ name, slug, size = 'md', className }: { name: string; slug: string; size?: 'sm' | 'md' | 'lg'; className?: string }) {
  const box = { sm: 'size-8 text-[13px] rounded-[9px]', md: 'size-11 text-base rounded-[12px]', lg: 'size-16 text-2xl rounded-[16px]' }[size];
  return (
    <span
      role="img"
      aria-label={name}
      className={cn('font-display inline-grid shrink-0 place-items-center font-bold text-white select-none', box, className)}
      style={{ backgroundColor: storeColor(slug) }}
    >
      <span aria-hidden="true">{monogram(name)}</span>
    </span>
  );
}
