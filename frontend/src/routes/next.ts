// eslint-disable-next-line no-control-regex
const UNSAFE = /[\\\u0000-\u001f\u007f]/;

/**
 * Only same-site paths are allowed as a post-login destination (no open redirect: "//evil.com", "https:…").
 * Backslashes and control characters are refused anywhere: browsers drop tabs/newlines and read "\" as "/",
 * so "/\t/evil.com" or "/\\evil.com" would become "//evil.com" (react-router advisories GHSA-wrjc-x8rr-h8h6,
 * GHSA-7m2v-44vx-v55w).
 */
export function safeNext(next: string | null | undefined, fallback = '/'): string {
  if (!next || !next.startsWith('/') || next.startsWith('//') || UNSAFE.test(next)) return fallback;
  if (next.startsWith('/login') || next.startsWith('/register')) return fallback;
  return next;
}
