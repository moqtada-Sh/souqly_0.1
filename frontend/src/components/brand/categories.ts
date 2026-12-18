// Category → hue and icon. Fixed for the 13 categories in the catalogue; anything else gets a hue from its hash.
import {
  Baby, BookOpen, Dumbbell, Footprints, Gem, Glasses, Headphones, Package, Puzzle, ShoppingBasket, Shirt, Sofa,
  Sparkles, Sprout, type LucideIcon,
} from 'lucide-react';
import { hash } from '@/lib/hash';

const MAP: Record<string, { hue: number; icon: LucideIcon }> = {
  Garden: { hue: 120, icon: Sprout },
  Books: { hue: 22, icon: BookOpen },
  Electronics: { hue: 216, icon: Headphones },
  Toys: { hue: 340, icon: Puzzle },
  Home: { hue: 30, icon: Sofa },
  Apparel: { hue: 262, icon: Shirt },
  Footwear: { hue: 186, icon: Footprints },
  Sports: { hue: 4, icon: Dumbbell },
  Jewelry: { hue: 42, icon: Gem },
  Grocery: { hue: 84, icon: ShoppingBasket },
  Beauty: { hue: 318, icon: Sparkles },
  Baby: { hue: 200, icon: Baby },
  Fashion: { hue: 286, icon: Glasses },
};

export function categoryStyle(category: string): { hue: number; icon: LucideIcon } {
  return MAP[category] ?? { hue: hash(category) % 360, icon: Package };
}
