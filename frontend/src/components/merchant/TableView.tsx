import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/utils';

/** The data behind a chart as a plain table, folded under the chart (every chart has one: dataviz rule). */
export function TableView({ label, head, rows }: { label: string; head: string[]; rows: (string | number)[][] }) {
  const { t } = useTranslation();
  return (
    <details className="mt-3 text-sm">
      <summary className="cursor-pointer text-muted-foreground hover:text-foreground">{t('common.tableView')}</summary>
      <div className="mt-2 max-h-64 overflow-auto rounded-control border">
        <table className="w-full text-xs">
          <caption className="sr-only">{label}</caption>
          <thead className="bg-muted/50"><tr>{head.map((h) => <th key={h} className="px-3 py-2 text-start font-medium">{h}</th>)}</tr></thead>
          <tbody className="num divide-y">{rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j} className={cn('px-3 py-1.5', j > 0 && 'text-end')}>{c}</td>)}</tr>)}</tbody>
        </table>
      </div>
    </details>
  );
}
