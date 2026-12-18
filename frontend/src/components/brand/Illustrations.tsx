// Four small empty-state illustrations in the brand palette (teal, saffron, warm neutrals). Decorative.
import { cn } from '@/lib/utils';

const base = 'h-auto w-40 shrink-0';
const P = 'hsl(var(--primary))';
const A = 'hsl(var(--accent))';
const M = 'hsl(var(--muted))';
const B = 'hsl(var(--border))';
const F = 'hsl(var(--muted-foreground))';

function Ground() {
  return <ellipse cx="80" cy="128" rx="58" ry="7" fill={M} />;
}

export function EmptyCartArt({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 160 140" className={cn(base, className)} aria-hidden="true">
      <Ground />
      <path d="M30 40h14l12 58h58l12-44H50" fill="none" stroke={P} strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="62" cy="114" r="7" fill={P} />
      <circle cx="108" cy="114" r="7" fill={P} />
      <path d="M92 20l3 7 7 3-7 3-3 7-3-7-7-3 7-3z" fill={A} />
      <circle cx="122" cy="30" r="3" fill={A} opacity="0.6" />
    </svg>
  );
}

export function NoResultsArt({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 160 140" className={cn(base, className)} aria-hidden="true">
      <Ground />
      <rect x="28" y="26" width="72" height="88" rx="10" fill={M} stroke={B} strokeWidth="2" />
      <path d="M42 48h44M42 62h34M42 76h40" stroke={F} strokeWidth="4" strokeLinecap="round" opacity="0.5" />
      <circle cx="104" cy="78" r="22" fill="hsl(var(--card))" stroke={P} strokeWidth="6" />
      <path d="M120 94l16 16" stroke={P} strokeWidth="8" strokeLinecap="round" />
      <path d="M97 78h14" stroke={A} strokeWidth="5" strokeLinecap="round" />
    </svg>
  );
}

export function NoOrdersArt({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 160 140" className={cn(base, className)} aria-hidden="true">
      <Ground />
      <path d="M40 54l40-20 40 20v52l-40 20-40-20z" fill={M} stroke={B} strokeWidth="2" strokeLinejoin="round" />
      <path d="M40 54l40 20 40-20M80 74v52" fill="none" stroke={B} strokeWidth="2" />
      <path d="M60 44l40 20" stroke={A} strokeWidth="6" strokeLinecap="round" />
      <path d="M52 92l12 6" stroke={P} strokeWidth="4" strokeLinecap="round" />
    </svg>
  );
}

export function ErrorArt({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 160 140" className={cn(base, className)} aria-hidden="true">
      <Ground />
      <path d="M80 20l52 92H28z" fill={M} stroke={B} strokeWidth="2" strokeLinejoin="round" />
      <path d="M80 54v30" stroke={A} strokeWidth="8" strokeLinecap="round" />
      <circle cx="80" cy="98" r="5" fill={A} />
      <path d="M126 30l3 7 7 3-7 3-3 7-3-7-7-3 7-3z" fill={P} opacity="0.8" />
    </svg>
  );
}
