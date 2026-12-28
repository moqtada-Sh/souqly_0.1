// Checkout stepper: Shipping → Payment → Review. The Idempotency-Key is made when Review opens and kept for every
// retry of that attempt; "Place order" locks at once (a double click sends one request); 503 TX_CONFLICT /
// QUERY_TIMEOUT retry by themselves (≤ 2, same key) with a calm "confirming" state; 402 keeps the key and sends the
// shopper back to Payment; 409 OUT_OF_STOCK / PRODUCT_UNAVAILABLE go back to the cart with that line marked;
// 422 IDEMPOTENCY_KEY_REUSED makes a new key. Demo mode (HUD on) shows the key, a "simulate decline" switch and,
// after success, whether the answer was replayed; and each attempt with the key: status, what the transaction did
// (committed, rolled back, replayed) and its server time from Server-Timing.
import { useQueryClient } from '@tanstack/react-query';
import { Check, ChevronDown, Loader2, Lock } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router-dom';
import { toast } from '@/lib/toast';
import { cartKeys } from '@/api/cart';
import { placeOrder, type CheckoutBody } from '@/api/checkout';
import { meKeys } from '@/api/me';
import type { Cart, Provider, StoreSummary } from '@/api/types';
import { ProductArt } from '@/components/brand/ProductArt';
import { FreeShipping } from '@/components/cart/CartView';
import { EmptyState } from '@/components/shop/EmptyState';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Money } from '@/components/ui/money';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { useCart, useMe } from '@/hooks/useCart';
import { useHud, useLocale } from '@/hooks/useStores';
import { useTitle } from '@/hooks/useTitle';
import { ApiError } from '@/lib/api';
import { createLock, newIdempotencyKey, sendWithRetry } from '@/lib/checkoutFlow';
import { AttemptLog, lastAttempt, type Attempt } from '@/components/shop/AttemptLog';
import { errorMessage } from '@/lib/errors';
import { cents, formatNumber } from '@/lib/format';
import { centsToFreeShipping, SHIPPING_FEE } from '@/lib/shipping';
import { cn } from '@/lib/utils';
import { ErrorView, kindOf } from '@/pages/errors/ErrorView';

type Step = 'shipping' | 'payment' | 'review';
const STEPS: Step[] = ['shipping', 'payment', 'review'];
const PROVIDERS: Provider[] = ['card', 'paypal', 'wallet', 'cod', 'bank_transfer'];
const COUNTRIES = ['PS', 'JO', 'EG', 'AE', 'SA', 'TR', 'GB', 'US', 'IN', 'DE'];
/** The decline switch is a demo tool: HUD on, and a dev build, a demo build (vite build --mode demo) or VITE_DEMO_TOOLS=1. */
const DEMO_TOOLS = import.meta.env.DEV || import.meta.env.MODE === 'demo' || import.meta.env.VITE_DEMO_TOOLS === '1';

const money = (c: number) => `${Math.trunc(c / 100)}.${String(c % 100).padStart(2, '0')}`;

function Stepper({ step, onGo, done }: { step: Step; onGo: (s: Step) => void; done: Record<Step, boolean> }) {
  const { t } = useTranslation();
  const lang = useLocale();
  const at = STEPS.indexOf(step);
  return (
    <ol className="flex items-center gap-2 sm:gap-3" aria-label={t('checkout.steps')}>
      {STEPS.map((s, i) => {
        const current = s === step;
        const reachable = i < at || (i === at + 1 && done[step]);
        return (
          <li key={s} className="flex flex-1 items-center gap-2 sm:gap-3">
            <button
              type="button"
              disabled={!reachable && !current}
              onClick={() => onGo(s)}
              aria-current={current ? 'step' : undefined}
              className={cn('flex items-center gap-2 rounded-control text-sm font-medium', current ? 'text-foreground' : i < at ? 'text-primary' : 'text-muted-foreground')}
            >
              <span
                className={cn(
                  'num grid size-7 shrink-0 place-items-center rounded-full border text-xs font-semibold',
                  current && 'border-foreground bg-foreground text-background',
                  i < at && 'border-primary bg-primary text-primary-foreground',
                )}
              >
                {i < at ? <Check className="size-3.5" /> : formatNumber(i + 1, lang)}
              </span>
              <span className={cn(!current && 'max-sm:sr-only')}>{t(`checkout.step.${s}`)}</span>
            </button>
            {i < STEPS.length - 1 && <span className="h-px flex-1 bg-border" aria-hidden="true" />}
          </li>
        );
      })}
    </ol>
  );
}

function Summary({ cart, store }: { cart: Cart; store: StoreSummary }) {
  const { t } = useTranslation();
  const lang = useLocale();
  const ship = centsToFreeShipping(cart.subtotal) === 0 ? 0 : cents(SHIPPING_FEE);
  const total = money(cents(cart.subtotal) + ship);
  return (
    <aside className="self-start rounded-store border bg-card p-5" aria-label={t('checkout.summary')}>
      <h2 className="font-display text-xl font-semibold">{t('checkout.summary')}</h2>
      <ul className="mt-4 flex flex-col gap-3">
        {cart.lines.map((l) => (
          <li key={l.productId} className="flex items-center gap-3 text-sm">
            <ProductArt id={l.productId} category="" title={l.title ?? ''} size="xs" className="size-10 shrink-0" />
            <span className="min-w-0 flex-1">
              <span className="line-clamp-1 font-medium"><bdi>{l.title}</bdi></span>
              <span className="num text-muted-foreground">× {formatNumber(l.qty, lang)}</span>
            </span>
            {l.lineTotal && <Money amount={l.lineTotal} currency={store.currency} className="font-semibold" />}
          </li>
        ))}
      </ul>
      <dl className="mt-5 flex flex-col gap-2 border-t pt-4 text-sm">
        <div className="flex justify-between"><dt className="text-muted-foreground">{t('cart.subtotal')}</dt><dd><Money amount={cart.subtotal} currency={store.currency} /></dd></div>
        <div className="flex justify-between">
          <dt className="text-muted-foreground">{t('checkout.shipping')}</dt>
          <dd>{ship === 0 ? <span className="font-medium text-success">{t('checkout.free')}</span> : <Money amount={SHIPPING_FEE} currency={store.currency} />}</dd>
        </div>
        <div className="mt-1 flex items-baseline justify-between border-t pt-3">
          <dt className="font-medium">{t('checkout.total')}</dt>
          <dd><Money amount={total} currency={store.currency} className="font-display text-2xl font-bold" amountClassName="price-mark" /></dd>
        </div>
      </dl>
      <div className="mt-4"><FreeShipping subtotal={cart.subtotal} currency={store.currency} /></div>
      <p className="mt-4 text-xs text-muted-foreground">{t('checkout.estimate')}</p>
    </aside>
  );
}

export function Component() {
  const { t } = useTranslation();
  const lang = useLocale();
  useTitle(t('pages.checkout'));
  const navigate = useNavigate();
  const qc = useQueryClient();
  const hud = useHud();
  const cartQ = useCart();
  const meQ = useMe();
  const [step, setStep] = useState<Step>('shipping');
  const [city, setCity] = useState('');
  const [country, setCountry] = useState('PS');
  const [provider, setProvider] = useState<Provider>('card');
  const [cityError, setCityError] = useState<string>();
  const [payError, setPayError] = useState<string>();
  const [key, setKey] = useState<string | null>(null);
  const [decline, setDecline] = useState(false);
  const [phase, setPhase] = useState<'idle' | 'placing' | 'confirming'>('idle');
  const [details, setDetails] = useState(false);
  const [attempts, setAttempts] = useState<Attempt[]>([]); // demo box: what each try with this key did
  const lock = useRef(createLock());

  // one key per attempt: made when Review opens, kept for every retry (and after a 402)
  useEffect(() => {
    if (step === 'review' && !key) setKey(newIdempotencyKey());
  }, [step, key]);

  const done = useMemo(() => ({ shipping: city.trim().length > 0, payment: true, review: false }), [city]);

  if (cartQ.isError) return <ErrorView kind={kindOf(cartQ.error)} onRetry={() => void cartQ.refetch()} />;
  const cart = cartQ.data?.cart;
  const store = meQ.data?.store;
  if (!cart || !store)
    return (
      <div className="mx-auto grid max-w-6xl gap-10 px-4 pt-10 sm:px-6 lg:grid-cols-[minmax(0,1fr)_24rem]">
        <div className="flex flex-col gap-4"><Skeleton className="h-8 w-60" /><Skeleton className="h-10 w-full" /><Skeleton className="h-11 w-full" /><Skeleton className="h-11 w-full" /></div>
        <Skeleton className="h-80 w-full rounded-store" />
      </div>
    );
  if (cart.lines.length === 0)
    return <EmptyState title={t('cart.emptyTitle')} body={t('cart.emptyBody', { store: store.name })} action={<Button asChild variant="outline"><Link to={`/s/${store.slug}`}>{t('cart.browse', { store: store.name })}</Link></Button>} />;

  const go = (s: Step) => {
    if (s === 'payment' || s === 'review') {
      if (!city.trim()) {
        setCityError(t('checkout.errors.city'));
        setStep('shipping');
        return;
      }
    }
    setStep(s);
  };

  const place = () =>
    lock.current.run(async () => {
      if (!key) return;
      setPayError(undefined);
      setPhase('placing');
      const body: CheckoutBody = { shipping: { city: city.trim(), country }, payment: { provider, ...(hud && DEMO_TOOLS && decline ? { simulate: 'decline' as const } : {}) } };
      try {
        const r = await sendWithRetry(key, (k) => placeOrder(k, body), () => setPhase('confirming'));
        const tries = [...attempts, lastAttempt(r.replayed ? 200 : 201)];
        qc.setQueryData(cartKeys.cart, { cart: { lines: [], itemCount: 0, subtotal: '0.00', canCheckout: false } });
        void qc.invalidateQueries({ queryKey: cartKeys.cart });
        void qc.invalidateQueries({ queryKey: meKeys.orders });
        navigate(`/orders/success/${encodeURIComponent(r.order.order_number)}`, { replace: true, state: { result: r, key, attempts: tries } });
      } catch (e) {
        setPhase('idle');
        if (!(e instanceof ApiError)) return toast.error(errorMessage(e, t));
        setAttempts((l) => [...l, lastAttempt(e.status, e.code)]);
        if (e.status === 402) {
          // nothing was charged and no order exists; the same key may be used again with another provider
          setPayError(t('checkout.errors.declined'));
          setStep('payment');
        } else if (e.code === 'OUT_OF_STOCK' || e.code === 'PRODUCT_UNAVAILABLE') {
          const productId = (e.details as { productId?: number } | undefined)?.productId;
          void qc.invalidateQueries({ queryKey: cartKeys.cart });
          toast.error(errorMessage(e, t));
          navigate('/cart', { state: { highlight: productId } });
        } else if (e.code === 'IDEMPOTENCY_KEY_REUSED') {
          setKey(newIdempotencyKey());
          setAttempts([]); // a new key starts a new log
          toast.error(t('checkout.errors.newKey'));
        } else if (e.code === 'CART_EMPTY') {
          void qc.invalidateQueries({ queryKey: cartKeys.cart });
          navigate('/cart');
        } else toast.error(errorMessage(e, t));
      }
    });

  const busy = phase !== 'idle';
  const radio = (on: boolean) => cn('flex cursor-pointer items-center gap-3 rounded-control border bg-card px-4 py-3.5 transition-colors', on ? 'border-primary ring-1 ring-primary' : 'hover:border-foreground/30');

  return (
    <div className="mx-auto grid max-w-6xl gap-10 px-4 pt-8 sm:px-6 sm:pt-12 lg:grid-cols-[minmax(0,1fr)_24rem]">
      <div className="min-w-0">
        <h1 className="text-h2">{t('pages.checkout')}</h1>
        <div className="mt-6"><Stepper step={step} onGo={go} done={done} /></div>

        {step === 'shipping' && (
          <form className="mt-8 flex flex-col gap-4" onSubmit={(e) => (e.preventDefault(), go('payment'))} noValidate>
            <h2 className="font-display text-xl font-semibold">{t('checkout.whereTo')}</h2>
            <Field label={t('checkout.city')} error={cityError}>
              <Input value={city} onChange={(e) => (setCity(e.target.value), setCityError(undefined))} autoComplete="address-level2" maxLength={80} className="h-11 text-[15px]" />
            </Field>
            <Field label={t('checkout.country')}>
              <select value={country} onChange={(e) => setCountry(e.target.value)} className="h-11 rounded-control border border-input bg-card px-3 text-[15px]" autoComplete="country">
                {COUNTRIES.map((c) => <option key={c} value={c}>{t(`countries.${c}`, { defaultValue: c })}</option>)}
              </select>
            </Field>
            <Button type="submit" size="lg" className="mt-2 self-start">{t('checkout.continue')}</Button>
          </form>
        )}

        {step === 'payment' && (
          <form className="mt-8 flex flex-col gap-4" onSubmit={(e) => (e.preventDefault(), go('review'))}>
            <h2 className="font-display text-xl font-semibold">{t('checkout.howToPay')}</h2>
            {payError && <p className="rounded-control bg-destructive/8 px-3 py-2.5 text-sm font-medium text-tatreez" role="alert">{payError}</p>}
            <fieldset className="flex flex-col gap-2.5">
              <legend className="sr-only">{t('checkout.howToPay')}</legend>
              {PROVIDERS.map((p) => (
                <label key={p} className={radio(provider === p)}>
                  <input type="radio" name="provider" value={p} checked={provider === p} onChange={() => setProvider(p)} className="size-4 accent-[hsl(var(--primary))]" />
                  <span className="flex-1 font-medium">{t(`checkout.provider.${p}`)}</span>
                  <span className="text-xs text-muted-foreground">{t(p === 'cod' || p === 'bank_transfer' ? 'checkout.paysLater' : 'checkout.paysNow')}</span>
                </label>
              ))}
            </fieldset>
            <Button type="submit" size="lg" className="mt-2 self-start">{t('checkout.review')}</Button>
          </form>
        )}

        {step === 'review' && (
          <div className="mt-8 flex flex-col gap-5">
            <h2 className="font-display text-xl font-semibold">{t('checkout.check')}</h2>
            <dl className="divide-y rounded-store border bg-card">
              <div className="flex items-center justify-between gap-4 px-4 py-3.5">
                <dt className="text-muted-foreground">{t('checkout.shipTo')}</dt>
                <dd className="flex items-center gap-3"><bdi className="font-medium">{city}{lang === 'ar' ? '، ' : ', '}{t(`countries.${country}`, { defaultValue: country })}</bdi><button type="button" className="text-sm text-primary hover:underline" onClick={() => setStep('shipping')}>{t('auth.change')}</button></dd>
              </div>
              <div className="flex items-center justify-between gap-4 px-4 py-3.5">
                <dt className="text-muted-foreground">{t('checkout.payWith')}</dt>
                <dd className="flex items-center gap-3"><span className="font-medium">{t(`checkout.provider.${provider}`)}</span><button type="button" className="text-sm text-primary hover:underline" onClick={() => setStep('payment')}>{t('auth.change')}</button></dd>
              </div>
            </dl>
            {!cart.canCheckout && (
              <p className="text-sm font-medium text-tatreez" role="alert">
                {t('cart.fixLines')} <Link to="/cart" className="underline">{t('cart.viewPage')}</Link>
              </p>
            )}
            <Button size="lg" className="h-13 text-base" disabled={busy || !cart.canCheckout || !key} onClick={() => void place()} aria-live="polite">
              {busy ? <Loader2 className="animate-spin" /> : <Lock />}
              {phase === 'confirming' ? t('checkout.confirming') : phase === 'placing' ? t('checkout.placing') : t('checkout.place')}
            </Button>
            <p className="text-sm text-muted-foreground">{t('product.allOrNothing')}</p>

            {hud && (
              <div className="rounded-store border border-dashed bg-card">
                <button type="button" onClick={() => setDetails((d) => !d)} aria-expanded={details} className="flex w-full items-center justify-between px-4 py-3 text-sm font-medium">
                  {t('checkout.demo.title')}
                  <ChevronDown className={cn('size-4 transition-transform', details && 'rotate-180')} />
                </button>
                {details && (
                  <div className="flex flex-col gap-3 border-t px-4 py-3 text-sm">
                    <p className="flex flex-wrap items-center gap-2">
                      <span className="text-muted-foreground">Idempotency-Key</span>
                      <code className="num rounded-[6px] bg-muted px-1.5 py-0.5 font-mono text-xs" dir="ltr">{key ?? '–'}</code>
                    </p>
                    {DEMO_TOOLS && (
                      <label className="flex items-center gap-3">
                        <Switch checked={decline} onCheckedChange={setDecline} />
                        <span>{t('checkout.demo.decline')}</span>
                      </label>
                    )}
                    <AttemptLog attempts={attempts} />
                    <p className="text-xs text-muted-foreground">{t('checkout.demo.note')}</p>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
      <Summary cart={cart} store={store} />
    </div>
  );
}
