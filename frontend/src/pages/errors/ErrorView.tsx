// Styled error states: illustration, a translated title and body, the request id (copyable), and a way back.
import { ArrowLeft, Check, Copy, Home, LogIn, RotateCw } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ErrorArt, NoResultsArt } from '@/components/brand/Illustrations';
import { StarPattern } from '@/components/brand/Pattern';
import { DirIcon } from '@/components/layout/DirIcon';
import { Button } from '@/components/ui/button';
import { ApiError } from '@/lib/api';
import { safeNext } from '@/routes/next';

export type ErrorKind = '401' | '403' | '404' | '500' | 'timeout' | 'db' | 'network';

export function kindOf(err: unknown): ErrorKind {
  if (err instanceof ApiError) {
    if (err.code === 'QUERY_TIMEOUT' || err.code === 'CLIENT_TIMEOUT') return 'timeout';
    if (err.code === 'DB_UNAVAILABLE') return 'db';
    if (err.code === 'NETWORK_ERROR') return 'network';
    if (err.status === 401) return '401';
    if (err.status === 403) return '403';
    if (err.status === 404) return '404';
  }
  return '500';
}

function CopyId({ id }: { id: string }) {
  const { t } = useTranslation();
  const [done, setDone] = useState(false);
  return (
    <div className="mt-6 inline-flex items-center gap-2 rounded-control border bg-card px-3 py-1.5 text-xs text-muted-foreground shadow-soft">
      <span>{t('common.requestId')}</span>
      <code className="num font-mono text-foreground" dir="ltr">{id}</code>
      <button
        type="button"
        className="grid size-6 place-items-center rounded-[6px] hover:bg-muted"
        aria-label={done ? t('common.copied') : t('common.copy')}
        onClick={() => {
          void navigator.clipboard?.writeText(id);
          setDone(true);
          setTimeout(() => setDone(false), 1500);
        }}
      >
        {done ? <Check className="size-3.5 text-success" /> : <Copy className="size-3.5" />}
      </button>
    </div>
  );
}

export function ErrorView({ kind, requestId, onRetry }: { kind: ErrorKind; requestId?: string; onRetry?: () => void }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const loc = useLocation();
  const Art = kind === '404' ? NoResultsArt : ErrorArt;
  const retryable = kind === '500' || kind === 'timeout' || kind === 'db' || kind === 'network';
  return (
    <section className="relative isolate mx-auto flex max-w-xl flex-col items-center px-6 py-20 text-center" aria-labelledby="err-title">
      <div className="absolute inset-x-0 top-0 -z-10 h-72 text-primary [mask-image:radial-gradient(closest-side,black,transparent)]">
        <StarPattern />
      </div>
      <Art className="w-44" />
      <p className="num mt-6 text-sm font-semibold text-accent" dir="ltr">
        {/^\d+$/.test(kind) ? kind : kind === 'timeout' ? '503 · timeout' : kind === 'db' ? '503' : ''}
      </p>
      <h1 id="err-title" className="mt-2 text-2xl font-bold tracking-heading sm:text-3xl">{t(`errors.${kind}.title`)}</h1>
      <p className="mt-3 text-muted-foreground">{t(`errors.${kind}.body`)}</p>
      {requestId && <CopyId id={requestId} />}
      <div className="mt-8 flex flex-wrap justify-center gap-3">
        {kind === '401' ? (
          <Button asChild>
            <Link to={`/login?next=${encodeURIComponent(safeNext(loc.pathname + loc.search))}`}><LogIn />{t('common.signInAgain')}</Link>
          </Button>
        ) : retryable ? (
          <Button onClick={onRetry ?? (() => window.location.reload())}><RotateCw />{t('common.retry')}</Button>
        ) : null}
        <Button variant="outline" onClick={() => (window.history.length > 1 ? navigate(-1) : navigate('/'))}>
          <DirIcon icon={ArrowLeft} />
          {t('common.back')}
        </Button>
        <Button asChild variant="ghost">
          <Link to="/"><Home />{t('common.goHome')}</Link>
        </Button>
      </div>
    </section>
  );
}
