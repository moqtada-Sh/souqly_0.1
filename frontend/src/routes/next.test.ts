import { safeNext } from './next';

describe('safeNext (post-login redirect)', () => {
  it.each(['/s/abc', '/account/orders?x=1', '/merchant/orders'])('keeps %s', (p) => expect(safeNext(p)).toBe(p));
  it.each([
    null,
    '',
    'https://evil.com',
    '//evil.com',
    '/\\evil.com',
    '/\t/evil.com',
    '/\n/evil.com',
    '/a\\b',
    '/login?next=/x',
    '/register',
  ])('refuses %j', (p) => expect(safeNext(p, '/fallback')).toBe('/fallback'));
});
