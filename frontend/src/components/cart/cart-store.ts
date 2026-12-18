// Cart drawer open state (framework-free, like the palette), so a toast or any button can open it.
import { useSyncExternalStore } from 'react';

const listeners = new Set<() => void>();
let open = false;
export const cartDrawer = {
  isOpen: () => open,
  set(v: boolean) {
    open = v;
    listeners.forEach((l) => l());
  },
  subscribe(l: () => void) {
    listeners.add(l);
    return () => void listeners.delete(l);
  },
};
export const useCartDrawer = () => useSyncExternalStore(cartDrawer.subscribe, cartDrawer.isOpen, cartDrawer.isOpen);
