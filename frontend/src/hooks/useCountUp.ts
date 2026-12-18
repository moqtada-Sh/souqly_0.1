import { useEffect, useState } from 'react';

/** Animates 0 → target once (ease-out, ~700 ms); instant with prefers-reduced-motion. */
export function useCountUp(target: number | null, ms = 700): number | null {
  const [v, setV] = useState<number | null>(null);
  useEffect(() => {
    if (target === null) return setV(null);
    const reduce = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce) return setV(target);
    const t0 = performance.now();
    let raf = 0;
    const step = (now: number) => {
      const p = Math.min(1, (now - t0) / ms);
      setV(target * (1 - (1 - p) ** 3));
      if (p < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [target, ms]);
  return v;
}
