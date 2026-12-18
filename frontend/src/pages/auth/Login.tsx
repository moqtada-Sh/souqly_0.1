// Sign in, three tabs: Shopper and Merchant pick their store first (an account belongs to one store), Admin has no
// store (/auth/admin/login). ?as=merchant|admin opens a tab, ?store=<slug> preselects the store, ?next= returns.
import { zodResolver } from '@hookform/resolvers/zod';
import * as Tabs from '@radix-ui/react-tabs';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { z } from 'zod';
import { adminLogin, login } from '@/api/auth';
import type { StoreSummary } from '@/api/types';
import { PickedStore, StorePicker, useAllStores } from '@/components/auth/StorePicker';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { useTitle } from '@/hooks/useTitle';
import { ApiError } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { destination, startSession } from '@/lib/session';
import { cn } from '@/lib/utils';

type Kind = 'customer' | 'merchant' | 'admin';
const KINDS: Kind[] = ['customer', 'merchant', 'admin'];

function useStoreParam(slug: string | null) {
  const all = useAllStores();
  const [store, setStore] = useState<StoreSummary | null>(null);
  useEffect(() => {
    if (slug && !store && all.data) setStore(all.data.find((s) => s.slug === slug) ?? null);
  }, [slug, store, all.data]);
  return [store, setStore] as const;
}

function SignInForm({ kind, store }: { kind: Kind; store: StoreSummary | null }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [sp] = useSearchParams();
  const schema = z.object({
    email: z.string().trim().min(1, t('auth.errors.email')).email(t('auth.errors.email')),
    password: z.string().min(1, t('auth.errors.password')).max(200),
  });
  type Values = z.infer<typeof schema>;
  const form = useForm<Values>({ resolver: zodResolver(schema), defaultValues: { email: '', password: '' } });
  const m = useMutation({
    mutationFn: (v: Values) => (kind === 'admin' ? adminLogin(v) : login({ storeSlug: store!.slug, ...v })),
    onSuccess: (r) => {
      if (kind !== 'admin' && r.user.role !== kind) {
        // right password, wrong tab: say so instead of signing in as something unexpected
        form.setError('root', { message: t('auth.errors.wrongTab', { role: t(`account.role.${r.user.role}`) }) });
        return;
      }
      startSession(qc, r);
      navigate(destination(r.user.role, sp.get('next')), { replace: true });
    },
    onError: (e) => form.setError('root', { message: e instanceof ApiError && e.code === 'INVALID_CREDENTIALS' ? t(kind === 'admin' ? 'auth.errors.adminCredentials' : 'auth.errors.credentials') : errorMessage(e, t) }),
  });
  const disabled = kind !== 'admin' && !store;
  const err = form.formState.errors;
  return (
    <form onSubmit={form.handleSubmit((v) => m.mutate(v))} className="flex flex-col gap-4" noValidate>
      <Field label={t('auth.email')} error={err.email?.message}>
        <Input type="email" autoComplete="username" dir="ltr" className="h-11 text-[15px]" {...form.register('email')} />
      </Field>
      <Field label={t('auth.password')} error={err.password?.message}>
        <Input type="password" autoComplete="current-password" dir="ltr" className="h-11 text-[15px]" {...form.register('password')} />
      </Field>
      {err.root && <p className="rounded-control bg-destructive/8 px-3 py-2.5 text-sm font-medium text-tatreez" role="alert">{err.root.message}</p>}
      <Button type="submit" size="lg" disabled={disabled || m.isPending}>
        {m.isPending && <Loader2 className="animate-spin" />}
        {disabled ? t('auth.pickStoreFirst') : t('auth.signIn')}
      </Button>
    </form>
  );
}

export function Component() {
  const { t } = useTranslation();
  useTitle(t('nav.login'));
  const [sp, setSp] = useSearchParams();
  const as = sp.get('as');
  const kind: Kind = as === 'merchant' || as === 'admin' ? as : 'customer';
  const [store, setStore] = useStoreParam(sp.get('store'));
  const [picking, setPicking] = useState(false);
  const setKind = (k: string) =>
    setSp((p) => {
      const n = new URLSearchParams(p);
      if (k === 'customer') n.delete('as');
      else n.set('as', k);
      return n;
    }, { replace: true });

  const tab = 'h-9 flex-1 rounded-[8px] px-3 text-sm font-medium text-muted-foreground transition-colors data-[state=active]:bg-card data-[state=active]:text-foreground data-[state=active]:ring-1 data-[state=active]:ring-border';
  return (
    <div className="mx-auto w-full max-w-md px-4 pt-10 pb-6 sm:pt-16">
      <h1 className="text-h2">{t('auth.signInTitle')}</h1>
      <p className="mt-2 text-muted-foreground">{t(`auth.lede.${kind}`)}</p>
      <Tabs.Root value={kind} onValueChange={setKind} className="mt-8">
        <Tabs.List className="flex gap-1 rounded-control bg-muted p-1" aria-label={t('auth.accountType')}>
          {KINDS.map((k) => (
            <Tabs.Trigger key={k} value={k} className={tab}>{t(`auth.tab.${k}`)}</Tabs.Trigger>
          ))}
        </Tabs.List>
        {KINDS.map((k) => (
          <Tabs.Content key={k} value={k} className="mt-6 flex flex-col gap-5 outline-none">
            {k !== 'admin' &&
              (store && !picking ? (
                <PickedStore store={store} onChange={() => setPicking(true)} />
              ) : (
                <div className={cn('flex flex-col gap-2')}>
                  <p className="text-sm font-medium">{t('auth.whichStore')}</p>
                  <StorePicker
                    value={store}
                    onChange={(s) => {
                      setStore(s);
                      setPicking(false);
                    }}
                  />
                </div>
              ))}
            <SignInForm kind={k} store={k === 'admin' ? null : store} />
          </Tabs.Content>
        ))}
      </Tabs.Root>
      {kind === 'customer' && (
        <p className="mt-8 text-center text-sm text-muted-foreground">
          {t('auth.noAccount')}{' '}
          <Link to={`/register${store ? `?store=${encodeURIComponent(store.slug)}` : ''}${sp.get('next') ? `${store ? '&' : '?'}next=${encodeURIComponent(sp.get('next')!)}` : ''}`} className="font-medium text-primary hover:underline">
            {t('auth.createAccount')}
          </Link>
        </p>
      )}
    </div>
  );
}
