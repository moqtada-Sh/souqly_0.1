// Route guards by role. Logged out → /login?next=…; wrong role → the friendly 403 page (the API would also
// refuse: the guard is for the user, the server is the real check).
import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useSession } from '@/hooks/useStores';
import { ErrorView } from '@/pages/errors/ErrorView';
import type { Role } from '@/stores/auth';
import { safeNext } from './next';

export function RequireRole({ roles, children }: { roles: Role[]; children: ReactNode }) {
  const session = useSession();
  const loc = useLocation();
  if (!session) return <Navigate to={`/login?next=${encodeURIComponent(safeNext(loc.pathname + loc.search))}`} replace />;
  if (!roles.includes(session.user.role)) return <ErrorView kind="403" />;
  return <>{children}</>;
}
