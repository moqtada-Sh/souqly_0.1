// A striped awning in the store's colour: the souq's shop-front shade. `arch` clips it to a doorway top.
import { cn } from '@/lib/utils';

export function awningStyle(color: string): React.CSSProperties {
  return {
    backgroundImage: `repeating-linear-gradient(90deg, ${color} 0 14px, color-mix(in srgb, ${color} 18%, white) 14px 28px)`,
  };
}

export function Awning({ color, className }: { color: string; className?: string }) {
  return <div aria-hidden="true" className={cn('h-2.5 w-full', className)} style={awningStyle(color)} />;
}
