import { render, screen } from '@testing-library/react';
import i18next from 'i18next';
import { I18nextProvider, initReactI18next } from 'react-i18next';
import type { CartLine, LineProblem } from '@/api/types';
import en from '@/i18n/en.json';
import { LineProblemNote } from './CartView';

const i18n = i18next.createInstance();
void i18n.use(initReactI18next).init({ lng: 'en', resources: { en: { translation: en } }, interpolation: { escapeValue: false } });

const line = (problem: LineProblem, stockQty = 0): CartLine => ({
  productId: 7, qty: 5, sku: 'SKU-7', title: 'Lamp', price: '10.00', stockQty, lineTotal: '50.00', problem,
});
const note = (l: CartLine) => render(<I18nextProvider i18n={i18n}><LineProblemNote line={l} /></I18nextProvider>);

describe('cart line problems', () => {
  it('renders nothing for a healthy line', () => {
    expect(note(line(null, 20)).container.textContent).toBe('');
  });
  it.each([
    ['out_of_stock', 'Out of stock'],
    ['inactive', 'No longer sold'],
    ['unavailable', 'Unavailable'],
  ] as const)('%s shows its note', (problem, text) => {
    note(line(problem));
    expect(screen.getByRole('status').textContent).toContain(text);
  });
  it('insufficient_stock names how many are left', () => {
    note(line('insufficient_stock', 3));
    expect(screen.getByRole('status').textContent).toBe('Only 3 left. Lower the quantity to check out.');
  });
});
