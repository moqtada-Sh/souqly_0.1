// Keyset pages one at a time (50 rows): a stack of cursors for "previous", the next page prefetched as soon as
// the current one is on screen. The DOM never holds more than one page (spec §8: virtualize above 200 rows).
import { keepPreviousData, useQuery, useQueryClient, type QueryKey } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import type { Paged } from '@/api/types';

export function useCursorPages<T extends Paged>(key: QueryKey, fetch: (cursor: string | null, signal?: AbortSignal) => Promise<T>) {
  const qc = useQueryClient();
  const [stack, setStack] = useState<(string | null)[]>([null]);
  const cursor = stack.at(-1) ?? null;
  const keyStr = JSON.stringify(key);
  // a new filter starts again at page 1
  useEffect(() => setStack([null]), [keyStr]);
  const q = useQuery({
    queryKey: [...key, cursor],
    queryFn: ({ signal }) => fetch(cursor, signal),
    staleTime: 0,
    placeholderData: keepPreviousData,
  });
  const next = q.data?.nextCursor ?? null;
  useEffect(() => {
    if (next && !q.isPlaceholderData) void qc.prefetchQuery({ queryKey: [...key, next], queryFn: ({ signal }) => fetch(next, signal), staleTime: 30_000 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [next, keyStr, q.isPlaceholderData]);
  return {
    q,
    /** the query key of the page on screen (for optimistic edits) */
    key: [...key, cursor] as QueryKey,
    page: stack.length,
    hasPrev: stack.length > 1,
    hasNext: !!next,
    prev: () => setStack((s) => (s.length > 1 ? s.slice(0, -1) : s)),
    next: () => next && setStack((s) => [...s, next]),
  };
}
