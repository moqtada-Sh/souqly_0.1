import type { TFunction } from 'i18next';
import { ApiError } from './api';

/** A user-facing sentence for any error: the API's code when we know it, a generic line otherwise. */
export function errorMessage(err: unknown, t: TFunction): string {
  const code = err instanceof ApiError ? err.code : 'UNKNOWN';
  return t(`codes.${code}`, { defaultValue: t('codes.UNKNOWN') });
}
