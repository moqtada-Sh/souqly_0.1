import { render } from '@testing-library/react';
import { ART_LIGHT, artHues, HUE_SPREAD, ProductArt, patternFor } from './ProductArt';
import { StoreMark, monogram } from './StoreMark';
import { categoryStyle } from './categories';
import { contrast } from '@/lib/contrast';

describe('ProductArt', () => {
  it('spreads hues by product id within ±HUE_SPREAD° of the category hue, deterministically', () => {
    const hue = categoryStyle('Electronics').hue;
    const seen = new Set<number>();
    for (let id = 1; id <= 300; id++) {
      const [h1, h2] = artHues(id, hue);
      expect(artHues(id, hue)).toEqual([h1, h2]);
      const d = Math.min(Math.abs(h1 - hue), 360 - Math.abs(h1 - hue));
      expect(d).toBeLessThanOrEqual(HUE_SPREAD);
      seen.add(h1);
    }
    expect(seen.size).toBeGreaterThan(20); // a rail of one category is no longer one colour
  });
  it('the white icon keeps ≥ 3:1 on the lighter stop for every hue (WCAG 1.4.11)', () => {
    for (let h = 0; h < 360; h++) expect(contrast('0 0% 100%', `${h} ${ART_LIGHT}`)).toBeGreaterThanOrEqual(3);
  });
  it('is deterministic: same props → identical markup', () => {
    const a = render(<ProductArt id={60002} category="Books" title="A book" />).container.innerHTML;
    const b = render(<ProductArt id={60002} category="Books" title="A book" />).container.innerHTML;
    expect(a).toBe(b);
  });
  it('differs between products and picks one of the 6 patterns from the id', () => {
    const a = render(<ProductArt id={1} category="Books" title="x" />).container.innerHTML;
    const b = render(<ProductArt id={2} category="Books" title="x" />).container.innerHTML;
    expect(a).not.toBe(b);
    const seen = new Set(Array.from({ length: 200 }, (_, i) => patternFor(i)));
    expect(seen.size).toBe(6);
  });
  it('has an accessible name (role img + the product title)', () => {
    const { getByRole } = render(<ProductArt id={7} category="Toys" title="Wooden puzzle" />);
    expect(getByRole('img', { name: 'Wooden puzzle' }).getAttribute('aria-label')).toBe('Wooden puzzle'); // getByRole throws if absent
  });
  it('maps known categories to fixed hues and unknown ones to a stable hashed hue', () => {
    expect(categoryStyle('Books').hue).toBe(22);
    expect(categoryStyle('Unknown cat').hue).toBe(categoryStyle('Unknown cat').hue);
  });
});

describe('StoreMark', () => {
  it('builds a monogram without filler words', () => {
    expect(monogram('Rodriguez Figueroa and Sanchez Market')).toBe('RF');
    expect(monogram('Doyle Ltd Shop')).toBe('DS');
    expect(monogram('Souqly Demo Store (test data)')).toBe('SD');
  });
  it('is deterministic per slug', () => {
    const a = render(<StoreMark name="Doyle Ltd Shop" slug="doyle-ltd-shop-2" />).container.innerHTML;
    const b = render(<StoreMark name="Doyle Ltd Shop" slug="doyle-ltd-shop-2" />).container.innerHTML;
    expect(a).toBe(b);
  });
});
