// Category → hue and icon. Fixed for the 13 categories in the catalogue; anything else gets a hue from its hash.
import {
  Baby, BookOpen, Dumbbell, Footprints, Gem, Glasses, Headphones, Package, Puzzle, ShoppingBasket, Shirt, Sofa,
  Sparkles, Sprout, type LucideIcon,
} from 'lucide-react';
import { hash } from '@/lib/hash';

const MAP: Record<string, { hue: number; icon: LucideIcon }> = {
  Garden: { hue: 128, icon: Sprout },
  Books: { hue: 24, icon: BookOpen },
  Electronics: { hue: 212, icon: Headphones },
  Toys: { hue: 330, icon: Puzzle },
  Home: { hue: 32, icon: Sofa },
  Apparel: { hue: 266, icon: Shirt },
  Footwear: { hue: 188, icon: Footprints },
  Sports: { hue: 4, icon: Dumbbell },
  Jewelry: { hue: 46, icon: Gem },
  Grocery: { hue: 96, icon: ShoppingBasket },
  Beauty: { hue: 312, icon: Sparkles },
  Baby: { hue: 196, icon: Baby },
  Fashion: { hue: 284, icon: Glasses },
};

export function categoryStyle(category: string): { hue: number; icon: LucideIcon } {
  return MAP[category] ?? { hue: hash(category) % 360, icon: Package };
}
