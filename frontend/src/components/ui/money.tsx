// Money everywhere: the ISO code first, smaller and in ink-2, then the amount ("ILS 3.86"), the same in both
// languages. Kept as one LTR unit so the code stays before the number inside Arabic text.
import { useLocale } from '@/hooks/useStores';
import { formatAmount } from '@/lib/format';
import { cn } from '@/lib/utils';

export function Money({ amount, currency, className, amountClassName }: { amount: string; currency: string; className?: string; amountClassName?: string }) {
  const lang = useLocale();
  return (
    <span dir="ltr" className={cn('num inline-flex items-baseline gap-[0.3em] whitespace-nowrap', className)}>
      <span className="text-[0.62em] font-semibold tracking-normal text-muted-foreground">{currency}</span>
      <span className={amountClassName}>{formatAmount(amount, lang)}</span>
    </span>
  );
}
