// The cart drawer: slides from the inline end (right in LTR, left in RTL), same content as /cart.
import { useTranslation } from 'react-i18next';
import { Sheet, SheetContent } from '@/components/ui/sheet';
import { CartView } from './CartView';
import { cartDrawer, useCartDrawer } from './cart-store';

export default function CartDrawer() {
  const { t } = useTranslation();
  const open = useCartDrawer();
  return (
    <Sheet open={open} onOpenChange={(v) => cartDrawer.set(v)}>
      <SheetContent side="end" title={t('nav.cart')} className="w-[min(28rem,92vw)]">
        <CartView variant="drawer" onClose={() => cartDrawer.set(false)} />
      </SheetContent>
    </Sheet>
  );
}
