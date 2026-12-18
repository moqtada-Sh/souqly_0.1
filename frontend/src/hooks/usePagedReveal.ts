// "Load more" with prefetch: the next page is fetched when the user nears the end of the list (a sentinel 800px
// ahead), but only shown when they ask for it, so the button answers instantly.
import type { InfiniteData, UseInfiniteQueryResult } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';

export function usePagedReveal<T>(q: UseInfiniteQueryResult<InfiniteData<T>>) {
  const [shown, setShown] = useState(1);
  const loaded = q.data?.pages.length ?? 0;
  const sentinel = useRef<HTMLDivElement>(null);
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = q;

  useEffect(() => {
    const el = sentinel.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(
      ([e]) => {
        if (e?.isIntersecting && loaded <= shown && hasNextPage && !isFetchingNextPage) void fetchNextPage();
      },
      { rootMargin: '800px 0px' },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [loaded, shown, hasNextPage, isFetchingNextPage, fetchNextPage]);

  const more = () => {
    if (loaded > shown) setShown((s) => s + 1);
    else void fetchNextPage().then(() => setShown((s) => s + 1));
  };
  return {
    pages: q.data?.pages.slice(0, shown) ?? [],
    canMore: loaded > shown || !!hasNextPage,
    loadingMore: isFetchingNextPage && loaded <= shown,
    more,
    sentinel,
  };
}
