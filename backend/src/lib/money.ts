// Money in integer cents. DECIMAL columns arrive as strings ("18.50") and leave as strings; no float ever
// holds an amount, so 0.1 + 0.2 problems cannot reach a total.

const MONEY = /^(\d{1,10})(?:\.(\d{1,2}))?$/;

export function toCents(amount: string): number {
  const m = MONEY.exec(amount);
  if (!m) throw new Error(`not a money amount: ${amount}`);
  return Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0'));
}

export function fromCents(cents: number): string {
  if (!Number.isSafeInteger(cents) || cents < 0) throw new Error(`bad cents value: ${cents}`);
  return `${Math.trunc(cents / 100)}.${String(cents % 100).padStart(2, '0')}`;
}
