// Error boundary for every route: thrown ApiErrors and router errors become the matching styled page.
import { useLayoutEffect } from 'react';
import { bootDone } from '@/lib/boot';
import { isRouteErrorResponse, useRouteError } from 'react-router-dom';
import { ApiError } from '@/lib/api';
import { ErrorView, kindOf } from './ErrorView';

export function RouteError() {
  useLayoutEffect(bootDone, []);
  const err = useRouteError();
  if (isRouteErrorResponse(err)) return <ErrorView kind={err.status === 404 ? '404' : err.status === 403 ? '403' : '500'} />;
  if (import.meta.env.DEV) console.error(err);
  return <ErrorView kind={kindOf(err)} requestId={err instanceof ApiError ? err.requestId : undefined} />;
}

export function NotFound() {
  return <ErrorView kind="404" />;
}
