import { cents, formatMoney, formatNumber, parseUtc, formatDate } from './format';

describe('money formatting (strings in, no float math)', () => {
  it('English', () => {
    expect(formatMoney('18.50', 'USD', 'en')).toBe('USD 18.50');
    expect(formatMoney('1234567.05', 'ILS', 'en')).toBe('ILS 1,234,567.05');
  });
  it('Arabic keeps Latin digits', () => {
    // same ISO code + amount as English: no symbols such as ₪ or د.أ
    expect(formatMoney('18.50', 'JOD', 'ar')).toBe('JOD 18.50');
    expect(formatMoney('1234567.05', 'ILS', 'ar')).toBe('ILS 1,234,567.05');
  });
  it('keeps the exact decimal value of large amounts', () => {
    expect(formatMoney('9007199254740993.10', 'USD', 'en')).toBe('USD 9,007,199,254,740,993.10');
  });
  it('numbers use Latin digits in Arabic', () => {
    expect(formatNumber(5734912, 'ar')).not.toMatch(/[٠-٩]/);
  });
  it('cents() is exact integer arithmetic', () => {
    expect(cents('49.90')).toBe(4990);
    expect(cents('50')).toBe(5000);
    expect(cents('0.1')).toBe(10);
    expect(cents('5000.00') - cents('4589.90')).toBe(41010);
  });
});

describe('dates', () => {
  it('parses API dates as UTC', () => {
    expect(parseUtc('2026-12-18 00:14:59').toISOString()).toBe('2026-12-18T00:14:59.000Z');
  });
  it('formats in both locales with Latin digits', () => {
    expect(formatDate('2026-09-12 10:00:00', 'ar', { year: 'numeric', timeZone: 'UTC' })).toMatch(/2026/);
  });
});
