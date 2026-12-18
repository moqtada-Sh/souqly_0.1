// Directional icons (chevrons, arrows, back) mirror in RTL; everything else stays as drawn.
import type { LucideIcon, LucideProps } from 'lucide-react';
import { cn } from '@/lib/utils';

export function DirIcon({ icon: Icon, className, ...props }: { icon: LucideIcon } & LucideProps) {
  return <Icon className={cn('rtl:-scale-x-100', className)} aria-hidden="true" {...props} />;
}
