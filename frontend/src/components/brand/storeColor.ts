// Each store gets one colour from a fixed souq palette (glass, tatreez, olive, copper, plum, teal, rose, slate,
// amber, indigo), chosen by hash(slug). Used for its monogram, its awning stripes and its card's hover border.
// Muted (about 24 % less saturation than the pure hues) so a page of many stores stays calm next to glass and stone.
// All pass AA with white text (storeColor.test.ts).
import { hash } from '@/lib/hash';

export const STORE_COLORS = [
  '#2C518F', // Hebron glass
  '#923B35', // tatreez red
  '#34604A', // olive leaf
  '#795128', // copper
  '#5A447F', // plum
  '#195A61', // teal glaze
  '#874363', // rose
  '#42546A', // slate
  '#7B571C', // amber
  '#3B3F86', // indigo
] as const;

export function storeColor(slug: string): string {
  return STORE_COLORS[hash(slug) % STORE_COLORS.length]!;
}
