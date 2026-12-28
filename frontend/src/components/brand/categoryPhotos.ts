// One photo per category (the product names are generated, so photos are per category, never per product).
// Unsplash License; sources and photographers in src/assets/categories/CREDITS.md. WebP, each under 60 KB.
const files = import.meta.glob<string>('../../assets/categories/*.webp', { eager: true, query: '?url', import: 'default' });

const PHOTOS: Record<string, string> = Object.fromEntries(
  Object.entries(files).map(([path, url]) => [path.split('/').pop()!.replace('.webp', ''), url]),
);

/** The photo URL for a category, or undefined (then ProductArt draws its pattern art). */
export function categoryPhoto(category: string): string | undefined {
  return PHOTOS[category.toLowerCase()];
}
