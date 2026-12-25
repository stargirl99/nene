export {
  WARDROBE_PALETTES,
  resolveHoodiePalette,
  resolveSleeveColor,
  resolveSleepSleeveColor,
} from '../ui-shared/wardrobe-palettes.mjs';

export const ITEMS = [
  { id: 'scarf', label: 'Scarf', slot: 'neck', level: 2, price: 35 },
  { id: 'cat-ears', label: 'Cat ears', slot: 'head', level: 3, price: 50 },
  { id: 'hoodie-sage', label: 'Sage hoodie', slot: 'hoodie', level: 4, price: 60 },
  { id: 'beanie', label: 'Beanie', slot: 'head', level: 5, price: 75 },
  { id: 'hoodie-cream', label: 'Cream hoodie', slot: 'hoodie', level: 6, price: 85 },
  { id: 'muka-bowtie', label: 'Muka bowtie', slot: 'muka', level: 7, price: 90 },
  { id: 'hoodie-berry', label: 'Berry hoodie', slot: 'hoodie', level: 8, price: 110 },
  { id: 'star-pin', label: 'Star pin', slot: 'head', level: 10, price: 120 },
  { id: 'winter-coat', label: 'Winter coat', slot: 'neck', level: 12, price: 150 },
];

export const SHOP_ITEMS = [
  { id: 'desk-cushion', label: 'Desk cushion', slot: 'desk', level: 1, price: 120, shopOnly: true },
  { id: 'desk-lamp', label: 'Desk lamp', slot: 'desk', level: 1, price: 180, shopOnly: true },
  { id: 'desk-fern', label: 'Desk fern', slot: 'desk', level: 1, price: 240, shopOnly: true },
  { id: 'desk-kettle', label: 'Desk kettle', slot: 'desk', level: 1, price: 350, shopOnly: true },
  { id: 'muka-jade', label: 'Matcha jade', slot: 'mukaSkin', level: 1, price: 100, shopOnly: true },
  { id: 'muka-indigo', label: 'Midnight indigo', slot: 'mukaSkin', level: 1, price: 140, shopOnly: true },
  { id: 'muka-sakura', label: 'Sakura muka', slot: 'mukaSkin', level: 1, price: 180, shopOnly: true },
  { id: 'muka-amber', label: 'Golden amber', slot: 'mukaSkin', level: 1, price: 220, shopOnly: true },
  { id: 'theme-ivory', label: 'Warm ivory', slot: 'theme', paperTheme: 'ivory', level: 1, price: 150, shopOnly: true },
  { id: 'theme-matcha', label: 'Matcha paper', slot: 'theme', paperTheme: 'matcha', level: 1, price: 180, shopOnly: true },
  { id: 'theme-midnight', label: 'Midnight paper', slot: 'theme', paperTheme: 'midnight', level: 1, price: 220, shopOnly: true },
  { id: 'theme-sakura', label: 'Sakura paper', slot: 'theme', paperTheme: 'sakura', level: 1, price: 250, shopOnly: true },
];

export const CATALOG = [...ITEMS, ...SHOP_ITEMS];

export const OUTFIT_SLOTS = ['head', 'neck', 'muka', 'hoodie', 'desk', 'mukaSkin'];

export function getItem(id) {
  return CATALOG.find((item) => item.id === id) || null;
}

export function paperThemeForItem(id) {
  const item = getItem(id);
  return item?.slot === 'theme' && typeof item.paperTheme === 'string' ? item.paperTheme : null;
}

export function itemForPaperTheme(paperTheme) {
  if (!paperTheme || paperTheme === 'default') return null;
  return CATALOG.find((item) => item.slot === 'theme' && item.paperTheme === paperTheme) || null;
}

export function isItemUnlocked(item, level, owned = []) {
  if (!item) return false;
  const isOwned = Array.isArray(owned) && owned.includes(item.id);
  if (item.shopOnly) return isOwned;
  const lv = Number.isFinite(level) ? level : 1;
  if (lv >= item.level) return true;
  return isOwned;
}

export function unlocked(level, owned = []) {
  return CATALOG.filter((item) => isItemUnlocked(item, level, owned)).map((item) => item.id);
}

export function newlyUnlocked(prevLevel, nextLevel, owned = []) {
  const prev = Number.isFinite(prevLevel) ? prevLevel : 1;
  const next = Number.isFinite(nextLevel) ? nextLevel : prev;
  if (next <= prev) return [];
  const ownedSet = new Set(Array.isArray(owned) ? owned : []);
  return CATALOG.filter(
    (item) => !item.shopOnly && item.level > prev && item.level <= next && !ownedSet.has(item.id)
  );
}

export function normalizeOutfit(outfit) {
  return {
    head: outfit?.head ?? null,
    neck: outfit?.neck ?? null,
    muka: outfit?.muka ?? null,
    hoodie: outfit?.hoodie ?? null,
    desk: outfit?.desk ?? null,
    mukaSkin: outfit?.mukaSkin ?? null,
  };
}

export function equip(outfit, id, level, owned = []) {
  const item = getItem(id);
  if (!item) {
    throw new Error(`Unknown wardrobe item: ${id}`);
  }
  if (!isItemUnlocked(item, level, owned)) {
    throw new Error(
      item.shopOnly
        ? `Wardrobe item ${id} is locked until purchased in the shop`
        : `Wardrobe item ${id} is locked until level ${item.level} or purchase`
    );
  }
  const next = normalizeOutfit(outfit);
  if (item.slot in next) {
    next[item.slot] = item.id;
  }
  return next;
}

export function unequip(outfit, slot) {
  const next = normalizeOutfit(outfit);
  if (slot in next) {
    next[slot] = null;
  }
  return next;
}

export function toggleEquip(outfit, id, level, owned = []) {
  const item = getItem(id);
  if (!item) {
    throw new Error(`Unknown wardrobe item: ${id}`);
  }
  const current = normalizeOutfit(outfit);
  if (item.slot in current && current[item.slot] === item.id) {
    current[item.slot] = null;
    return current;
  }
  return equip(current, id, level, owned);
}

