// The checkout's shipping rule (docs/api.md, Checkout): 5.00 in the store's currency, free from a subtotal of
// 50.00. Display only (product facts, the cart's progress bar); the server computes the real fee in the transaction.
import { cents } from './format';

export const SHIPPING_FEE = '5.00';
export const FREE_SHIPPING_FROM = '50.00';

/** Cents still missing for free shipping (0 when reached). */
export function centsToFreeShipping(subtotal: string): number {
  return Math.max(0, cents(FREE_SHIPPING_FROM) - cents(subtotal));
}
