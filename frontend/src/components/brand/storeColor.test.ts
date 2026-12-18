import { contrast } from '@/lib/contrast';
import { STORE_COLORS } from './storeColor';

const toHsl = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number];
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2;
  let h = 0, s = 0;
  if (mx !== mn) {
    const d = mx - mn;
    s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
    h = (mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4) * 60;
  }
  return `${h} ${s * 100}% ${l * 100}%`;
};

describe('store colours', () => {
  it.each(STORE_COLORS)('%s carries white text at AA', (c) => {
    expect(contrast(toHsl(c), '0 0% 100%')).toBeGreaterThanOrEqual(4.5);
  });
});
