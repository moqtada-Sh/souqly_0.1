// One photo per category (the product names are generated, so photos are per category, never per product).
// Unsplash License; sources and photographers in src/assets/categories/CREDITS.md. WebP, each under 60 KB.
const files = import.meta.glob<string>('../../assets/categories/*.webp', { eager: true, query: '?url', import: 'default' });

const PHOTOS: Record<string, string> = Object.fromEntries(
  Object.entries(files).map(([path, url]) => [path.split('/').pop()!.replace('.webp', ''), url]),
);

/** The photo URL for a category, or undefined (then ProductArt draws its pattern art). Some products have no
 *  category (the merchant API returns null for them), so the argument is not trusted to be a string. */
export function categoryPhoto(category: string | null | undefined): string | undefined {
  return category ? PHOTOS[category.toLowerCase()] : undefined;
}
