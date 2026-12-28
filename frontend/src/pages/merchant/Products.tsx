// Merchant products: search (title/SKU, top 50), "low stock" filter, keyset pages of 50, and inline edits that
// apply at once and roll back on error: price (click, type, Enter), stock stepper (a delta, one atomic UPDATE on
// the server; 409 STOCK_NEGATIVE shows the real stock), active toggle. "New product" opens a sheet with a zod
// form; 409 SKU_TAKEN lands on the SKU field.
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQueryClient, type QueryKey } from '@tanstack/react-query';
import { Loader2, Minus, Plus, Search } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router-dom';
import { toast } from '@/lib/toast';
import { z } from 'zod';
import { adjustStock, createProduct, merchantKeys, products as listProducts, updateProduct, type NewProduct } from '@/api/merchant';
import type { MerchantProduct, MerchantProductsPage } from '@/api/types';
import { ProductArt } from '@/components/brand/ProductArt';
import { MerchantPage } from '@/components/merchant/MerchantPage';
import { Pager } from '@/components/merchant/Pager';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Money } from '@/components/ui/money';
import { Sheet, SheetContent } from '@/components/ui/sheet';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { useMe } from '@/hooks/useCart';
import { useCursorPages } from '@/hooks/useCursorPages';
import { useDebounced } from '@/hooks/useDebounced';
import { useLastTiming } from '@/hooks/useLastTiming';
import { useMedia } from '@/hooks/useMedia';
import { useLocale } from '@/hooks/useStores';
import { useTitle } from '@/hooks/useTitle';
import { ApiError } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { formatNumber } from '@/lib/format';
import { cn } from '@/lib/utils';
import { ErrorView, kindOf } from '@/pages/errors/ErrorView';

const PRICE = /^\d{1,8}(\.\d{1,2})?$/;
const active = (p: MerchantProduct) => p.is_active === true || p.is_active === 1;

/** Optimistic edits on the page on screen: patch the row now, put the page back if the server refuses. */
function useRowEdits(key: QueryKey) {
  const qc = useQueryClient();
  const { t } = useTranslation();
  const [stockNote, setStockNote] = useState<Record<number, string>>({});
  const patchRow = (id: number, f: (p: MerchantProduct) => MerchantProduct) =>
    qc.setQueryData<MerchantProductsPage>(key, (d) => (d ? { ...d, products: d.products.map((p) => (p.id === id ? f(p) : p)) } : d));
  const begin = async () => {
    await qc.cancelQueries({ queryKey: key });
    return { prev: qc.getQueryData<MerchantProductsPage>(key) };
  };
  const done = (r: { product: MerchantProduct }) => {
    patchRow(r.product.id, () => r.product);
    void qc.invalidateQueries({ queryKey: merchantKeys.dashboard });
  };
  const rollback = (c: { prev?: MerchantProductsPage } | undefined) => c?.prev && qc.setQueryData(key, c.prev);

  const update = useMutation({
    mutationFn: (v: { id: number; price?: string; is_active?: boolean }) => updateProduct(v.id, { price: v.price, is_active: v.is_active }),
    onMutate: async (v) => {
      const c = await begin();
      patchRow(v.id, (p) => ({ ...p, ...(v.price ? { price: v.price } : {}), ...(v.is_active !== undefined ? { is_active: v.is_active } : {}) }));
      return c;
    },
    onError: (e, _v, c) => (rollback(c), toast.error(errorMessage(e, t))),
    onSuccess: done,
  });
  const stock = useMutation({
    mutationFn: (v: { id: number; delta: number }) => adjustStock(v.id, v.delta),
    onMutate: async (v) => {
      const c = await begin();
      setStockNote((n) => ({ ...n, [v.id]: '' }));
      patchRow(v.id, (p) => ({ ...p, stock_qty: p.stock_qty + v.delta }));
      return c;
    },
    onError: (e, v, c) => {
      rollback(c);
      if (e instanceof ApiError && e.code === 'STOCK_NEGATIVE') {
        const real = (e.details as { stock_qty?: number } | undefined)?.stock_qty;
        if (real !== undefined) patchRow(v.id, (p) => ({ ...p, stock_qty: real }));
        setStockNote((n) => ({ ...n, [v.id]: t('merchant.prod.stockNegative', { n: real ?? 0 }) }));
        return;
      }
      toast.error(errorMessage(e, t));
    },
    onSuccess: done,
  });
  return { update, stock, stockNote };
}

function PriceCell({ p, currency, onSave }: { p: MerchantProduct; currency: string; onSave: (price: string) => void }) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState<string | null>(null);
  const bad = draft !== null && (!PRICE.test(draft) || Number(draft) <= 0);
  const commit = () => {
    if (draft === null) return;
    if (!bad && draft !== p.price) onSave(Number(draft).toFixed(2));
    setDraft(null);
  };
  if (draft === null) {
    return (
      <button type="button" className="rounded-control px-2 py-1 hover:bg-muted" onClick={() => setDraft(p.price)} aria-label={t('merchant.prod.editPrice', { title: p.title })}>
        <Money amount={p.price} currency={currency} className="font-medium" />
      </button>
    );
  }
  return (
    <span className="inline-flex flex-col items-end">
      <Input
        autoFocus
        value={draft}
        inputMode="decimal"
        dir="ltr"
        aria-invalid={bad}
        aria-label={t('merchant.prod.price')}
        className={cn('h-8 w-28 text-end', bad && 'border-destructive')}
        onChange={(e) => setDraft(e.target.value.replace(',', '.'))}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commit();
          if (e.key === 'Escape') setDraft(null);
        }}
        onBlur={commit}
      />
      {bad && <span className="mt-1 text-xs text-tatreez">{t('merchant.prod.priceRule')}</span>}
    </span>
  );
}

function StockCell({ p, onDelta, note, busy }: { p: MerchantProduct; onDelta: (d: number) => void; note?: string; busy: boolean }) {
  const { t } = useTranslation();
  const lang = useLocale();
  const step = 'grid size-8 place-items-center rounded-[8px] hover:bg-muted disabled:opacity-40';
  return (
    <span className="inline-flex flex-col items-center">
      <span className="flex items-center rounded-control border bg-card" role="group" aria-label={t('merchant.prod.stockOf', { title: p.title })}>
        <button type="button" className={step} disabled={busy || p.stock_qty <= 0} onClick={() => onDelta(-1)} aria-label={t('product.less')}><Minus className="size-3.5" /></button>
        <span className={cn('num w-12 text-center text-sm font-semibold', p.stock_qty === 0 ? 'text-tatreez' : p.stock_qty < 10 ? 'text-accent-foreground' : '')} aria-live="polite">
          {formatNumber(p.stock_qty, lang)}
        </span>
        <button type="button" className={step} disabled={busy} onClick={() => onDelta(1)} aria-label={t('product.more')}><Plus className="size-3.5" /></button>
      </span>
      {note && <span className="mt-1 max-w-40 text-center text-xs text-tatreez" role="alert">{note}</span>}
    </span>
  );
}

function NewProductSheet({ open, onOpenChange, categories }: { open: boolean; onOpenChange: (o: boolean) => void; categories: string[] }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const schema = z.object({
    sku: z.string().trim().regex(/^[A-Za-z0-9._-]{1,40}$/, t('merchant.prod.err.sku')),
    title: z.string().trim().min(1, t('auth.errors.required')).max(200),
    category: z.string().trim().min(1, t('auth.errors.required')).max(60),
    price: z.string().trim().regex(PRICE, t('merchant.prod.priceRule')).refine((v) => Number(v) > 0, t('merchant.prod.priceRule')),
    stock_qty: z.coerce.number<string>().int(t('merchant.prod.err.stock')).min(0, t('merchant.prod.err.stock')).max(1_000_000, t('merchant.prod.err.stock')),
    is_active: z.boolean(),
  });
  type Form = z.input<typeof schema>;
  const f = useForm<Form, unknown, z.output<typeof schema>>({
    resolver: zodResolver(schema),
    defaultValues: { sku: '', title: '', category: '', price: '', stock_qty: '0', is_active: true },
  });
  const m = useMutation({
    mutationFn: (v: NewProduct) => createProduct(v),
    onSuccess: (r) => {
      toast.success(t('merchant.prod.created', { title: r.product.title }));
      void qc.invalidateQueries({ queryKey: merchantKeys.productsAll });
      void qc.invalidateQueries({ queryKey: merchantKeys.dashboard });
      f.reset();
      onOpenChange(false);
    },
    onError: (e) => {
      if (e instanceof ApiError && e.code === 'SKU_TAKEN') f.setError('sku', { message: t('codes.SKU_TAKEN') });
      else toast.error(errorMessage(e, t));
    },
  });
  const err = f.formState.errors;
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent title={t('merchant.prod.new')} className="w-[min(28rem,100vw)]">
        <form className="flex flex-col gap-4 p-5" noValidate onSubmit={f.handleSubmit((v) => m.mutate({ ...v, price: Number(v.price).toFixed(2) }))}>
          <Field label={t('merchant.prod.sku')} error={err.sku?.message} hint={t('merchant.prod.skuHint')}>
            <Input {...f.register('sku')} dir="ltr" autoComplete="off" className="h-11" />
          </Field>
          <Field label={t('merchant.prod.title')} error={err.title?.message}>
            <Input {...f.register('title')} className="h-11" />
          </Field>
          <Field label={t('merchant.prod.category')} error={err.category?.message}>
            <Input {...f.register('category')} list="merchant-categories" className="h-11" />
          </Field>
          <datalist id="merchant-categories">{categories.map((c) => <option key={c} value={c} />)}</datalist>
          <div className="grid grid-cols-2 gap-4">
            <Field label={t('merchant.prod.price')} error={err.price?.message}>
              <Input {...f.register('price')} inputMode="decimal" dir="ltr" className="h-11" />
            </Field>
            <Field label={t('merchant.prod.stock')} error={err.stock_qty?.message}>
              <Input {...f.register('stock_qty')} inputMode="numeric" dir="ltr" className="h-11" />
            </Field>
          </div>
          <label className="flex items-center gap-3 text-sm">
            <Switch checked={f.watch('is_active')} onCheckedChange={(v) => f.setValue('is_active', v)} />
            {t('merchant.prod.activeLabel')}
          </label>
          <Button type="submit" size="lg" disabled={m.isPending} className="mt-2">
            {m.isPending && <Loader2 className="size-4 animate-spin" />}
            {t('merchant.prod.create')}
          </Button>
        </form>
      </SheetContent>
    </Sheet>
  );
}

export function Component() {
  const { t } = useTranslation();
  useTitle(t('merchant.products'));
  const lang = useLocale();
  const [sp, setSp] = useSearchParams();
  const [text, setText] = useState(sp.get('q') ?? '');
  const q = useDebounced(text.trim(), 300);
  const low = sp.get('low') === '1';
  const [creating, setCreating] = useState(false);
  const currency = useMe().data?.store?.currency ?? '';
  const pages = useCursorPages(merchantKeys.products({ q, low }), (cursor, signal) => listProducts({ cursor, q, low }, signal));
  const ms = useLastTiming('/merchant/products');
  const { update, stock, stockNote } = useRowEdits(pages.key);
  const rows = pages.q.data?.products ?? [];
  const wide = useMedia('(min-width: 640px)'); // phones get cards: the edits stay on screen, no sideways scroll
  const paged = !q && !low; // search and low stock answer the top 50, without pages
  const categories = Object.keys(t('categories', { returnObjects: true }) as Record<string, string>);
  const setLow = (on: boolean) =>
    setSp((p) => {
      const n = new URLSearchParams(p);
      if (on) n.set('low', '1');
      else n.delete('low');
      return n;
    });

  return (
    <MerchantPage title={t('merchant.products')} ms={pages.q.isSuccess ? ms : undefined} actions={<Button onClick={() => setCreating(true)}><Plus className="size-4" />{t('merchant.prod.new')}</Button>}>
      <div className="mt-6 flex flex-wrap items-center gap-3">
        <label className="relative min-w-60 flex-1 sm:max-w-sm">
          <Search className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <span className="sr-only">{t('merchant.prod.search')}</span>
          <Input value={text} onChange={(e) => setText(e.target.value)} placeholder={t('merchant.prod.search')} className="h-10 ps-9" type="search" />
        </label>
        <label className="flex items-center gap-2.5 text-sm">
          <Switch checked={low} onCheckedChange={setLow} />
          {t('merchant.prod.lowOnly')}
        </label>
      </div>

      <div className="mt-5">
        {pages.q.isError ? (
          <ErrorView kind={kindOf(pages.q.error)} onRetry={() => void pages.q.refetch()} />
        ) : pages.q.isSuccess && rows.length === 0 ? (
          <p className="rounded-store border bg-card px-5 py-10 text-center text-muted-foreground">{t('merchant.prod.none')}</p>
        ) : !wide ? (
          <ul className={cn('divide-y rounded-store border bg-card', pages.q.isPlaceholderData && 'opacity-60')} aria-label={t('merchant.products')}>
            {pages.q.isPending
              ? Array.from({ length: 6 }, (_, i) => <li key={i} className="p-4"><Skeleton className="h-24 w-full" /></li>)
              : rows.map((p) => (
                  <li key={p.id} className={cn('p-4', !active(p) && 'text-muted-foreground')} data-product={p.id}>
                    <div className="flex items-start gap-3">
                      <ProductArt id={p.id} category={p.category} title={p.title} size="xs" className="size-12 shrink-0" />
                      <div className="min-w-0 flex-1">
                        <p className="font-medium text-foreground"><bdi dir="auto" className="bidi-trunc">{p.title}</bdi></p>
                        <p className="text-xs text-muted-foreground">
                          <span className="num" dir="ltr">{p.sku}</span> · {t(`categories.${p.category}`, { defaultValue: p.category })}
                        </p>
                      </div>
                      <Switch checked={active(p)} onCheckedChange={(v) => update.mutate({ id: p.id, is_active: v })} aria-label={t('merchant.prod.activeOf', { title: p.title })} />
                    </div>
                    <div className="mt-3 flex items-start justify-between gap-3">
                      <PriceCell p={p} currency={currency} onSave={(price) => update.mutate({ id: p.id, price })} />
                      <StockCell p={p} note={stockNote[p.id]} busy={stock.isPending && stock.variables?.id === p.id} onDelta={(delta) => stock.mutate({ id: p.id, delta })} />
                    </div>
                  </li>
                ))}
          </ul>
        ) : (
          <div className={cn('overflow-x-auto rounded-store border bg-card', pages.q.isPlaceholderData && 'opacity-60')}>
            <table className="w-full min-w-[720px] text-sm">
              <thead className="border-b bg-muted/50 text-xs text-muted-foreground">
                <tr>
                  <th className="px-4 py-3 text-start font-medium">{t('merchant.prod.product')}</th>
                  <th className="px-4 py-3 text-start font-medium">{t('merchant.prod.category')}</th>
                  <th className="px-4 py-3 text-end font-medium">{t('merchant.prod.price')}</th>
                  <th className="px-4 py-3 text-center font-medium">{t('merchant.prod.stock')}</th>
                  <th className="px-4 py-3 text-center font-medium">{t('merchant.prod.active')}</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {pages.q.isPending
                  ? Array.from({ length: 8 }, (_, i) => <tr key={i}><td colSpan={5} className="px-4 py-3"><Skeleton className="h-10 w-full" /></td></tr>)
                  : rows.map((p) => (
                      <tr key={p.id} className={cn(!active(p) && 'text-muted-foreground')} data-product={p.id}>
                        <td className="px-4 py-2.5">
                          <span className="flex items-center gap-3">
                            <ProductArt id={p.id} category={p.category} title={p.title} size="xs" className="size-10 shrink-0" />
                            <span className="min-w-0">
                              <span className="block max-w-72 font-medium text-foreground"><bdi dir="auto" className="bidi-trunc">{p.title}</bdi></span>
                              <span className="num block text-xs text-muted-foreground" dir="ltr">{p.sku}</span>
                            </span>
                          </span>
                        </td>
                        <td className="px-4 py-2.5">{t(`categories.${p.category}`, { defaultValue: p.category })}</td>
                        <td className="px-4 py-2.5 text-end"><PriceCell p={p} currency={currency} onSave={(price) => update.mutate({ id: p.id, price })} /></td>
                        <td className="px-4 py-2.5 text-center">
                          <StockCell p={p} note={stockNote[p.id]} busy={stock.isPending && stock.variables?.id === p.id} onDelta={(delta) => stock.mutate({ id: p.id, delta })} />
                        </td>
                        <td className="px-4 py-2.5 text-center">
                          <Switch checked={active(p)} onCheckedChange={(v) => update.mutate({ id: p.id, is_active: v })} aria-label={t('merchant.prod.activeOf', { title: p.title })} />
                        </td>
                      </tr>
                    ))}
              </tbody>
            </table>
          </div>
        )}
        {paged ? (
          <Pager page={pages.page} hasPrev={pages.hasPrev} hasNext={pages.hasNext} prev={pages.prev} next={pages.next} busy={pages.q.isFetching} />
        ) : (
          pages.q.isSuccess && rows.length === 50 && <p className="mt-3 text-xs text-muted-foreground">{t('merchant.prod.top50', { n: formatNumber(50, lang) })}</p>
        )}
      </div>
      <NewProductSheet open={creating} onOpenChange={setCreating} categories={categories} />
    </MerchantPage>
  );
}
