// Create a shopper account in one store: store picker, then name, email, password (10+ with a letter and a digit,
// as the API requires), optional phone and city. 409 EMAIL_TAKEN is shown on the email field.
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { z } from 'zod';
import { register as registerApi } from '@/api/auth';
import type { StoreSummary } from '@/api/types';
import { PickedStore, StorePicker, useAllStores } from '@/components/auth/StorePicker';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { useTitle } from '@/hooks/useTitle';
import { ApiError } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { destination, startSession } from '@/lib/session';

export function Component() {
  const { t } = useTranslation();
  useTitle(t('nav.register'));
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [sp] = useSearchParams();
  const all = useAllStores();
  const [store, setStore] = useState<StoreSummary | null>(null);
  const [picking, setPicking] = useState(false);
  useEffect(() => {
    const slug = sp.get('store');
    if (slug && !store && all.data) setStore(all.data.find((s) => s.slug === slug) ?? null);
  }, [sp, store, all.data]);

  const schema = z.object({
    firstName: z.string().trim().min(1, t('auth.errors.required')).max(60),
    lastName: z.string().trim().min(1, t('auth.errors.required')).max(60),
    email: z.string().trim().min(1, t('auth.errors.email')).email(t('auth.errors.email')).max(190),
    password: z
      .string()
      .min(10, t('auth.errors.passwordRule'))
      .max(200)
      .regex(/[A-Za-z]/, t('auth.errors.passwordRule'))
      .regex(/\d/, t('auth.errors.passwordRule')),
    phone: z.string().trim().max(30).optional(),
    city: z.string().trim().max(80).optional(),
  });
  type Values = z.infer<typeof schema>;
  const form = useForm<Values>({ resolver: zodResolver(schema), defaultValues: { firstName: '', lastName: '', email: '', password: '', phone: '', city: '' } });
  const m = useMutation({
    mutationFn: (v: Values) =>
      registerApi({ storeSlug: store!.slug, ...v, phone: v.phone || undefined, city: v.city || undefined }),
    onSuccess: (r) => {
      startSession(qc, r);
      navigate(destination(r.user.role, sp.get('next') ?? `/s/${store!.slug}`), { replace: true });
    },
    onError: (e) => {
      if (e instanceof ApiError && e.code === 'EMAIL_TAKEN') form.setError('email', { message: t('codes.EMAIL_TAKEN') });
      else form.setError('root', { message: errorMessage(e, t) });
    },
  });
  const err = form.formState.errors;
  const input = 'h-11 text-[15px]';

  return (
    <div className="mx-auto w-full max-w-md px-4 pt-10 pb-6 sm:pt-16">
      <h1 className="text-h2">{t('auth.registerTitle')}</h1>
      <p className="mt-2 text-muted-foreground">{t('auth.registerLede')}</p>
      <div className="mt-8 flex flex-col gap-5">
        {store && !picking ? (
          <PickedStore store={store} onChange={() => setPicking(true)} />
        ) : (
          <div className="flex flex-col gap-2">
            <p className="text-sm font-medium">{t('auth.whichStoreRegister')}</p>
            <StorePicker value={store} onChange={(s) => (setStore(s), setPicking(false))} />
          </div>
        )}
        <form onSubmit={form.handleSubmit((v) => m.mutate(v))} className="flex flex-col gap-4" noValidate>
          <div className="grid grid-cols-2 gap-3">
            <Field label={t('auth.firstName')} error={err.firstName?.message}>
              <Input autoComplete="given-name" className={input} {...form.register('firstName')} />
            </Field>
            <Field label={t('auth.lastName')} error={err.lastName?.message}>
              <Input autoComplete="family-name" className={input} {...form.register('lastName')} />
            </Field>
          </div>
          <Field label={t('auth.email')} error={err.email?.message}>
            <Input type="email" autoComplete="email" dir="ltr" className={input} {...form.register('email')} />
          </Field>
          <Field label={t('auth.password')} error={err.password?.message} hint={t('auth.passwordHint')}>
            <Input type="password" autoComplete="new-password" dir="ltr" className={input} {...form.register('password')} />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label={t('auth.phoneOptional')} error={err.phone?.message}>
              <Input type="tel" autoComplete="tel" dir="ltr" className={input} {...form.register('phone')} />
            </Field>
            <Field label={t('auth.cityOptional')} error={err.city?.message}>
              <Input autoComplete="address-level2" className={input} {...form.register('city')} />
            </Field>
          </div>
          {err.root && <p className="rounded-control bg-destructive/8 px-3 py-2.5 text-sm font-medium text-tatreez" role="alert">{err.root.message}</p>}
          <Button type="submit" size="lg" disabled={!store || m.isPending}>
            {m.isPending && <Loader2 className="animate-spin" />}
            {store ? t('auth.createIn', { store: store.name }) : t('auth.pickStoreFirst')}
          </Button>
        </form>
      </div>
      <p className="mt-8 text-center text-sm text-muted-foreground">
        {t('auth.haveAccount')}{' '}
        <Link to={`/login${store ? `?store=${encodeURIComponent(store.slug)}` : ''}`} className="font-medium text-primary hover:underline">{t('nav.login')}</Link>
      </p>
    </div>
  );
}
