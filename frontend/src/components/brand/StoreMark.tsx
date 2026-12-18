// Store monogram in a rounded square, coloured from hash(slug). Deterministic.
import { hash } from '@/lib/hash';
import { cn } from '@/lib/utils';

const STOP = new Set(['and', 'ltd', 'llc', 'inc', 'plc', 'group', 'the', 'of', '&']);

export function monogram(name: string): string {
  const words = name.split(/[\s-]+/).filter((w) => w && !STOP.has(w.toLowerCase()));
  const letters = words.slice(0, 2).map((w) => [...w][0]!.toUpperCase());
  return letters.join('') || '?';
}

export function StoreMark({ name, slug, size = 'md', className }: { name: string; slug: string; size?: 'sm' | 'md' | 'lg'; className?: string }) {
  const h = hash(slug);
  const hue = h % 360;
  const box = { sm: 'size-8 text-xs rounded-[9px]', md: 'size-11 text-sm rounded-[12px]', lg: 'size-16 text-xl rounded-[16px]' }[size];
  return (
    <span
      role="img"
      aria-label={name}
      className={cn('inline-grid shrink-0 place-items-center font-semibold text-white shadow-soft select-none', box, className)}
      style={{ background: `linear-gradient(135deg, hsl(${hue} 58% 46%), hsl(${(hue + 32) % 360} 60% 32%))` }}
    >
      <span aria-hidden="true">{monogram(name)}</span>
    </span>
  );
}
