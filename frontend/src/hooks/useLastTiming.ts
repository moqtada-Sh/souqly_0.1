import { useSyncExternalStore } from 'react';
import { lastTotal, timings } from '@/lib/timing';

/** Live server time of the newest GET under `prefix` (Server-Timing total), or undefined. */
export function useLastTiming(prefix: string): number | undefined {
  return useSyncExternalStore(timings.subscribe, () => lastTotal(prefix), () => undefined);
}
