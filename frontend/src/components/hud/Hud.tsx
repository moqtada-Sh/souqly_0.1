// "DB Insight": the last 25 API requests with the server's own timing (Server-Timing db/app/total), a dot against
// the grading target, the request id, and a copy button. Shift + D or the footer switch; off by default, persisted.
// A small chip in the corner always shows the last request's total. Technical content, so the table is LTR.
import { Check, Copy, Gauge, Trash2, X } from 'lucide-react';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { useHud, useLocale } from '@/hooks/useStores';
import { formatMs } from '@/lib/format';
import { targetFor, timings, toneFor, type TimingEntry } from '@/lib/timing';
import { cn } from '@/lib/utils';
import { prefs } from '@/stores/prefs';

const DOT = { good: 'bg-success', warn: 'bg-accent', bad: 'bg-destructive' } as const;

function ms(v: number | undefined) {
  return v === undefined ? '–' : v < 10 ? v.toFixed(1) : Math.round(v).toString();
}

function rowText(e: TimingEntry) {
  return `${e.method} ${e.path} ${e.status} db=${ms(e.db)}ms app=${ms(e.app)}ms total=${ms(e.total)}ms client=${ms(e.clientMs)}ms target=${targetFor(e.path)}ms id=${e.requestId ?? '-'}`;
}

function Row({ e }: { e: TimingEntry }) {
  const { t } = useTranslation();
  const [done, setDone] = useState(false);
  const total = e.total ?? e.clientMs;
  const target = targetFor(e.path);
  const tone = toneFor(total, target);
  return (
    <tr className="border-b border-sidebar-border last:border-b-0" data-request-id={e.requestId}>
      <td className="py-1.5 ps-3 pe-2">
        <span className={cn('inline-block size-2 rounded-full', DOT[tone])} title={`${t(`hud.tone.${tone}`)} (${target} ms)`} />
        <span className="sr-only">{t(`hud.tone.${tone}`)}</span>
      </td>
      <td className="max-w-[16rem] truncate py-1.5 pe-2 text-white" title={`${e.method} ${e.path}`}>
        <span className="text-sidebar-foreground">{e.method === 'GET' ? '' : `${e.method} `}</span>
        {e.path}
      </td>
      <td className={cn('py-1.5 pe-2 text-end', e.status >= 400 || e.status === 0 ? 'text-[#F0928A]' : '')}>{e.status || '–'}</td>
      <td className="py-1.5 pe-2 text-end">{ms(e.db)}</td>
      <td className="py-1.5 pe-2 text-end">{ms(e.app)}</td>
      <td className="py-1.5 pe-2 text-end font-semibold text-white">{ms(e.total)}</td>
      <td className="max-w-[5.5rem] truncate py-1.5 pe-1 text-sidebar-foreground" title={e.requestId}>{e.requestId?.slice(0, 8) ?? '–'}</td>
      <td className="py-1.5 pe-2">
        <button
          type="button"
          className="grid size-6 place-items-center rounded-[6px] hover:bg-sidebar-muted"
          aria-label={done ? t('common.copied') : t('hud.copyRow')}
          onClick={() => {
            void navigator.clipboard?.writeText(rowText(e));
            setDone(true);
            setTimeout(() => setDone(false), 1200);
          }}
        >
          {done ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
        </button>
      </td>
    </tr>
  );
}

export function Hud() {
  const { t } = useTranslation();
  const lang = useLocale();
  const on = useHud();
  const [open, setOpen] = useState(true);
  const list = useSyncExternalStore(timings.subscribe, timings.get, timings.get);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return;
      if (e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        prefs.setHud(!prefs.getHud());
        setOpen(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  if (!on) return null;
  const last = list[0];
  const lastTotal = last ? (last.total ?? last.clientMs) : undefined;

  return (
    <div className="fixed end-3 bottom-3 z-[60] flex flex-col items-end gap-2" role="region" aria-label={t('prefs.dbInsight')}>
      {open && (
        <div className="w-[min(40rem,calc(100vw-1.5rem))] overflow-hidden rounded-store bg-sidebar text-xs text-sidebar-foreground shadow-lifted" dir="ltr">
          <div className="flex items-center gap-2 border-b border-sidebar-border px-3 py-2">
            <Gauge className="size-4 text-accent" aria-hidden="true" />
            <span className="font-display text-sm font-semibold text-white">{t('prefs.dbInsight')}</span>
            <span className="text-sidebar-foreground">{t('hud.legend')}</span>
            <button type="button" className="ms-auto grid size-7 place-items-center rounded-[6px] hover:bg-sidebar-muted" onClick={() => timings.clear()} aria-label={t('hud.clear')}>
              <Trash2 className="size-3.5" />
            </button>
            <button type="button" className="grid size-7 place-items-center rounded-[6px] hover:bg-sidebar-muted" onClick={() => setOpen(false)} aria-label={t('hud.hide')}>
              <X className="size-4" />
            </button>
          </div>
          <div className="max-h-[min(50vh,22rem)] overflow-y-auto">
            {list.length === 0 ? (
              <p className="px-3 py-6 text-center">{t('hud.empty')}</p>
            ) : (
              <table className="num w-full font-mono text-[11.5px]">
                <thead className="sticky top-0 bg-sidebar text-[10.5px] text-sidebar-foreground">
                  <tr className="border-b border-sidebar-border">
                    <th className="w-6 py-1.5 ps-3 pe-2" />
                    <th className="py-1.5 pe-2 text-start font-medium">{t('hud.request')}</th>
                    <th className="py-1.5 pe-2 text-end font-medium">{t('hud.status')}</th>
                    <th className="py-1.5 pe-2 text-end font-medium">db</th>
                    <th className="py-1.5 pe-2 text-end font-medium">app</th>
                    <th className="py-1.5 pe-2 text-end font-medium">total</th>
                    <th className="py-1.5 pe-1 text-start font-medium">id</th>
                    <th className="w-8" />
                  </tr>
                </thead>
                <tbody>{list.map((e) => <Row key={e.id} e={e} />)}</tbody>
              </table>
            )}
          </div>
        </div>
      )}
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex h-8 items-center gap-2 rounded-full bg-sidebar px-3 text-xs font-medium text-white shadow-lifted"
      >
        {last && <span className={cn('size-2 rounded-full', DOT[toneFor(lastTotal!, targetFor(last.path))])} aria-hidden="true" />}
        <span className="num" dir="ltr">{lastTotal === undefined ? 'DB Insight' : formatMs(lastTotal, lang)}</span>
      </button>
    </div>
  );
}
