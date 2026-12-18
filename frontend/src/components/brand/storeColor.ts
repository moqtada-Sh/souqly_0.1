// Each store gets one colour from a fixed souq palette (glass, tatreez, olive, copper, plum, teal, rose, slate,
// amber, indigo), chosen by hash(slug). Used for its monogram, its awning stripes and its card's hover border.
// All pass AA with white text (storeColor.test.ts).
import { hash } from '@/lib/hash';

export const STORE_COLORS = [
  '#1D4FA3', // Hebron glass
  '#A62F27', // tatreez red
  '#2E6A4C', // olive leaf
  '#8A531C', // copper
  '#5A3D8C', // plum
  '#0E6670', // teal glaze
  '#963A66', // rose
  '#3D5674', // slate
  '#8E5E0E', // amber
  '#2F3F8F', // indigo
] as const;

export function storeColor(slug: string): string {
  return STORE_COLORS[hash(slug) % STORE_COLORS.length]!;
}
