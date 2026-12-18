import { targetFor, toneFor } from './timing';

describe('HUD targets', () => {
  it('search and dashboards get 2 s, the rest 1 s', () => {
    expect(targetFor('/search?q=lamp')).toBe(2000);
    expect(targetFor('/stores/abc/search?q=lamp')).toBe(2000);
    expect(targetFor('/merchant/dashboard')).toBe(2000);
    expect(targetFor('/admin/reports/gmv')).toBe(2000);
    expect(targetFor('/stores/abc/products?page=2')).toBe(1000);
    expect(targetFor('/checkout')).toBe(1000);
  });
  it('colours: under target, up to 1.5×, above', () => {
    expect(toneFor(999, 1000)).toBe('good');
    expect(toneFor(1500, 1000)).toBe('warn');
    expect(toneFor(1501, 1000)).toBe('bad');
  });
});
