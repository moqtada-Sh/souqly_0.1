// A search box: icon, labelled input, clear button and a submit button. Submits the trimmed text.
import { Search, X } from 'lucide-react';
import { useEffect, useId, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

export function SearchField({
  value, onSubmit, label, placeholder, submitLabel, size = 'md', className,
}: { value: string; onSubmit: (q: string) => void; label: string; placeholder: string; submitLabel?: string; size?: 'md' | 'lg'; className?: string }) {
  const { t } = useTranslation();
  const id = useId();
  const [q, setQ] = useState(value);
  useEffect(() => setQ(value), [value]);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    onSubmit(q.trim());
  };
  return (
    <form
      role="search"
      onSubmit={submit}
      className={cn(
        'flex items-center gap-2 rounded-control border border-input bg-card ps-3.5 pe-1.5 focus-within:border-primary focus-within:ring-4 focus-within:ring-ring/25',
        size === 'lg' ? 'h-[60px]' : 'h-11',
        className,
      )}
    >
      <Search className="size-[18px] shrink-0 text-muted-foreground" aria-hidden="true" />
      <label htmlFor={id} className="sr-only">{label}</label>
      <input
        id={id}
        type="search"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder={placeholder}
        autoComplete="off"
        maxLength={64}
        className="h-full min-w-0 flex-1 bg-transparent text-[15px] outline-none placeholder:text-muted-foreground [&::-webkit-search-cancel-button]:hidden"
      />
      {q && (
        <button type="button" onClick={() => { setQ(''); onSubmit(''); }} className="grid size-8 place-items-center rounded-[8px] text-muted-foreground hover:bg-muted hover:text-foreground" aria-label={t('common.clear')}>
          <X className="size-4" />
        </button>
      )}
      {submitLabel && (
        <Button type="submit" className={size === 'lg' ? 'h-12 px-5' : 'h-8 px-3'} size={size === 'lg' ? 'md' : 'sm'}>
          {submitLabel}
        </Button>
      )}
    </form>
  );
}
