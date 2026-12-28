// Toasts without sonner in the first-load bundle: the library loads on the first toast (or once the page is idle),
// and a toast waits until the Toaster has mounted, so none is lost. Same API as sonner's toast for what we use.
import { useEffect, useState, type ComponentProps } from 'react';
import type { Toaster as SonnerToaster, toast as sonnerToast } from 'sonner';

type Mod = typeof import('sonner');
let mod: Promise<Mod> | null = null;
let markMounted: () => void = () => undefined;
const mounted = new Promise<void>((r) => (markMounted = r));
const listeners = new Set<(p: Promise<Mod>) => void>();

function load(): Promise<Mod> {
  if (!mod) {
    mod = import('sonner');
    listeners.forEach((l) => l(mod!));
  }
  return mod;
}

type Fn = (...a: Parameters<typeof sonnerToast.success>) => void;
const call = (kind: 'success' | 'error' | 'info' | 'warning'): Fn => (...a) => {
  void load().then((m) => mounted.then(() => m.toast[kind](...a)));
};

export const toast = { success: call('success'), error: call('error'), info: call('info'), warning: call('warning') };

/** Renders sonner's Toaster once the library is loaded (on the first toast, or when the browser is idle). */
export function Toaster(props: ComponentProps<typeof SonnerToaster>) {
  const [m, setM] = useState<Mod | null>(null);
  useEffect(() => {
    const on = (p: Promise<Mod>) => void p.then(setM);
    if (mod) on(mod);
    listeners.add(on);
    const idle = window.requestIdleCallback ?? ((cb: () => void) => window.setTimeout(cb, 2000));
    idle(() => void load());
    return () => void listeners.delete(on);
  }, []);
  useEffect(() => {
    if (m) markMounted();
  }, [m]);
  return m ? <m.Toaster {...props} /> : null;
}
