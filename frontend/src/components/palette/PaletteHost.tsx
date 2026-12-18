// Mounts the palette chunk on first use only (cmdk stays out of the first load), and binds Ctrl/⌘ + K.
import { lazy, Suspense, useEffect, useState, useSyncExternalStore } from 'react';
import { palette } from './palette-store';

const CommandPalette = lazy(() => import('./CommandPalette'));

export function PaletteHost() {
  const open = useSyncExternalStore(palette.subscribe, palette.isOpen, palette.isOpen);
  const [used, setUsed] = useState(false);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (palette.isOpen()) palette.close();
        else palette.open();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  useEffect(() => {
    if (open) setUsed(true);
  }, [open]);
  if (!used) return null;
  return (
    <Suspense fallback={null}>
      <CommandPalette open={open} />
    </Suspense>
  );
}
