import { describe, expect, it } from 'vitest';
import { photoFrame } from './ProductArt';

// The photo layer is scaled by (flip ? -s : s, s) around (x%, y%). Map the image's edges 0 and 100 through that
// transform and check the tile [0, 100] stays covered on both axes, for many products.
describe('photoFrame', () => {
  it('always covers the whole tile, mirrored or not', () => {
    for (let id = 1; id <= 5000; id++) {
      const { scale: s, x, y, flip } = photoFrame(id);
      const sx = flip ? -s : s;
      const xs = [x + sx * (0 - x), x + sx * (100 - x)];
      const ys = [y + s * (0 - y), y + s * (100 - y)];
      expect(Math.min(...xs)).toBeLessThanOrEqual(1e-9);
      expect(Math.max(...xs)).toBeGreaterThanOrEqual(100 - 1e-9);
      expect(Math.min(...ys)).toBeLessThanOrEqual(1e-9);
      expect(Math.max(...ys)).toBeGreaterThanOrEqual(100 - 1e-9);
    }
  });
});
