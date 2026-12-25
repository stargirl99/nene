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

export function getItem(id) {
  return ITEMS.find((item) => item.id === id) || null;
}

export function isItemUnlocked(item, level, owned = []) {
  if (!item) return false;
  const lv = Number.isFinite(level) ? level : 1;
  if (lv >= item.level) return true;
  return Array.isArray(owned) && owned.includes(item.id);
}

export function unlocked(level, owned = []) {
  return ITEMS.filter((item) => isItemUnlocked(item, level, owned)).map((item) => item.id);
}

export function newlyUnlocked(prevLevel, nextLevel, owned = []) {
  const prev = Number.isFinite(prevLevel) ? prevLevel : 1;
  const next = Number.isFinite(nextLevel) ? nextLevel : prev;
  if (next <= prev) return [];
  const ownedSet = new Set(Array.isArray(owned) ? owned : []);
  return ITEMS.filter((item) => item.level > prev && item.level <= next && !ownedSet.has(item.id));
}

export function normalizeOutfit(outfit) {
  return {
    head: outfit?.head ?? null,
    neck: outfit?.neck ?? null,
    muka: outfit?.muka ?? null,
    hoodie: outfit?.hoodie ?? null,
  };
}

export function equip(outfit, id, level, owned = []) {
  const item = getItem(id);
  if (!item) {
    throw new Error(`Unknown wardrobe item: ${id}`);
  }
  if (!isItemUnlocked(item, level, owned)) {
    throw new Error(`Wardrobe item ${id} is locked until level ${item.level} or purchase`);
  }
  const next = normalizeOutfit(outfit);
  next[item.slot] = item.id;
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
  if (current[item.slot] === item.id) {
    current[item.slot] = null;
    return current;
  }
  return equip(current, id, level, owned);
}

