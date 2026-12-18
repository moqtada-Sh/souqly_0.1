import { useTranslation } from 'react-i18next';
import { useLocale } from '@/hooks/useStores';
import { formatNumber } from '@/lib/format';
import { timings } from '@/lib/timing';
import { cn } from '@/lib/utils';

/** One POST /checkout with the current idempotency key, as the demo box shows it. */
export interface Attempt {
  status: number;
  code?: string;
  db?: number;
  total?: number;
  requestId?: string;
}

/** The newest checkout request in the HUD timings (Server-Timing of the answer), as an attempt. */
export function lastAttempt(status: number, code?: string): Attempt {
  const e = timings.get().find((x) => x.method === 'POST' && x.path.startsWith('/checkout'));
  return { status, code, db: e?.db, total: e?.total, requestId: e?.requestId };
}

const OUTCOME: Record<number, string> = { 201: 'created', 200: 'replayed', 402: 'declined', 409: 'conflict' };

/** Demo mode: every attempt with this key, what the transaction did, and its server time. */
export function AttemptLog({ attempts }: { attempts: Attempt[] }) {
  const { t } = useTranslation();
  const lang = useLocale();
  if (attempts.length === 0) return null;
  const ms = (v?: number) => (v === undefined ? '–' : `${formatNumber(Math.round(v * 10) / 10, lang)} ms`);
  return (
    <div className="text-sm">
      <p className="mb-1.5 text-muted-foreground">{t('checkout.demo.attempts')}</p>
      <ol className="flex flex-col gap-1.5" data-attempts={attempts.length}>
        {attempts.map((a, i) => (
          <li key={i} className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5" data-status={a.status}>
            <span className={cn('num rounded-[6px] px-1.5 py-0.5 font-mono text-xs', a.status < 300 ? 'bg-success/14 text-success' : 'bg-destructive/12 text-destructive')} dir="ltr">
              {a.status}
              {a.code ? ` ${a.code}` : ''}
            </span>
            <span>{t(`checkout.demo.outcome.${OUTCOME[a.status] ?? 'other'}`)}</span>
            <span className="num font-mono text-xs text-muted-foreground" dir="ltr">
              db {ms(a.db)} · total {ms(a.total)}
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}
