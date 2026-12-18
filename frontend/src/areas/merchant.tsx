import { AppShell } from '@/components/layout/AppShell';
import { RequireRole } from '@/routes/guards';

export function Component() {
  return (
    <RequireRole roles={['merchant']}>
      <AppShell area="merchant" />
    </RequireRole>
  );
}
