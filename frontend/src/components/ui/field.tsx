// Labelled form field: label, control, hint or error (linked with aria-describedby), all logical-direction safe.
import { cloneElement, useId, type ReactElement } from 'react';
import { cn } from '@/lib/utils';

export function Field({ label, error, hint, children, className }: { label: string; error?: string; hint?: string; children: ReactElement<Record<string, unknown>>; className?: string }) {
  const id = useId();
  const msg = `${id}-msg`;
  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      <label htmlFor={id} className="text-sm font-medium">{label}</label>
      {cloneElement(children, {
        id,
        'aria-invalid': error ? true : undefined,
        'aria-describedby': error || hint ? msg : undefined,
        className: cn(children.props.className as string | undefined, error && 'border-destructive focus-visible:ring-destructive/30'),
      })}
      {error ? (
        <p id={msg} className="text-sm text-tatreez" role="alert">{error}</p>
      ) : hint ? (
        <p id={msg} className="text-xs text-muted-foreground">{hint}</p>
      ) : null}
    </div>
  );
}
