export {
  WARDROBE_PALETTES,
  resolveHoodiePalette,
  resolveSleeveColor,
  resolveSleepSleeveColor,
} from '../ui-shared/wardrobe-palettes.mjs';

export const ITEMS = [
  { id: 'scarf', label: 'Scarf', slot: 'neck', level: 2, price: 35 },
  { id: 'hair-ribbon', label: 'Hair ribbon', slot: 'head', level: 2, price: 40 },
  { id: 'cat-ears', label: 'Cat ears', slot: 'head', level: 3, price: 50 },
  { id: 'blush-bandaid', label: 'Cheek bandaid', slot: 'face', level: 3, price: 45 },
  { id: 'hoodie-sage', label: 'Sage hoodie', slot: 'hoodie', level: 4, price: 60 },
  { id: 'glasses-round', label: 'Round glasses', slot: 'face', level: 4, price: 65 },
  { id: 'beanie', label: 'Beanie', slot: 'head', level: 5, price: 75 },
  { id: 'hoodie-cream', label: 'Cream hoodie', slot: 'hoodie', level: 6, price: 85 },
  { id: 'glasses-half', label: 'Half-rim glasses', slot: 'face', level: 6, price: 80 },
  { id: 'muka-bowtie', label: 'Muka bowtie', slot: 'muka', level: 7, price: 90 },
  { id: 'hoodie-matcha', label: 'Matcha hoodie', slot: 'hoodie', level: 7, price: 95 },
  { id: 'hoodie-berry', label: 'Berry hoodie', slot: 'hoodie', level: 8, price: 110 },
  { id: 'hoodie-midnight', label: 'Midnight hoodie', slot: 'hoodie', level: 9, price: 115 },
  { id: 'star-pin', label: 'Star pin', slot: 'head', level: 10, price: 120 },
  { id: 'flannel-plaid', label: 'Plaid flannel', slot: 'outerwear', level: 10, price: 140 },
  { id: 'beret', label: 'Beret', slot: 'head', level: 11, price: 130 },
  { id: 'winter-coat', label: 'Winter coat', slot: 'outerwear', level: 12, price: 150 },
  { id: 'cardigan-knit', label: 'Knit cardigan', slot: 'outerwear', level: 13, price: 165 },
];

export const SHOP_ITEMS = [
  { id: 'desk-cushion', label: 'Desk cushion', slot: 'desk', level: 1, price: 120, shopOnly: true },
  { id: 'desk-lamp', label: 'Desk lamp', slot: 'desk', level: 1, price: 180, shopOnly: true },
  { id: 'desk-fern', label: 'Desk fern', slot: 'desk', level: 1, price: 240, shopOnly: true },
  { id: 'desk-cat', label: 'Desk cat', slot: 'desk', level: 1, price: 280, shopOnly: true },
  { id: 'desk-vinyl', label: 'Desk vinyl', slot: 'desk', level: 1, price: 320, shopOnly: true },
  { id: 'desk-kettle', label: 'Desk kettle', slot: 'desk', level: 1, price: 350, shopOnly: true },
  { id: 'muka-beanie', label: 'Muka beanie', slot: 'muka', level: 1, price: 95, shopOnly: true },
  { id: 'muka-scarf', label: 'Muka scarf', slot: 'muka', level: 1, price: 115, shopOnly: true },
  { id: 'muka-crown', label: 'Muka crown', slot: 'muka', level: 1, price: 135, shopOnly: true },
  { id: 'muka-jade', label: 'Matcha jade', slot: 'mukaSkin', level: 1, price: 100, shopOnly: true },
  { id: 'muka-indigo', label: 'Midnight indigo', slot: 'mukaSkin', level: 1, price: 140, shopOnly: true },
  { id: 'muka-espresso', label: 'Espresso muka', slot: 'mukaSkin', level: 1, price: 160, shopOnly: true },
  { id: 'muka-sakura', label: 'Sakura muka', slot: 'mukaSkin', level: 1, price: 180, shopOnly: true },
  { id: 'muka-amber', label: 'Golden amber', slot: 'mukaSkin', level: 1, price: 220, shopOnly: true },
  { id: 'theme-ivory', label: 'Warm ivory', slot: 'theme', paperTheme: 'ivory', level: 1, price: 150, shopOnly: true },
  { id: 'theme-matcha', label: 'Matcha paper', slot: 'theme', paperTheme: 'matcha', level: 1, price: 180, shopOnly: true },
  { id: 'theme-midnight', label: 'Midnight paper', slot: 'theme', paperTheme: 'midnight', level: 1, price: 220, shopOnly: true },
  { id: 'theme-sakura', label: 'Sakura paper', slot: 'theme', paperTheme: 'sakura', level: 1, price: 250, shopOnly: true },
];

export const CATALOG = [...ITEMS, ...SHOP_ITEMS];

export const OUTFIT_SLOTS = ['head', 'face', 'neck', 'outerwear', 'hoodie', 'muka', 'desk', 'mukaSkin'];

function sanitizeSlotValue(v) {
  return typeof v === 'string' && v.trim() ? v.trim() : null;
}

export function getItem(id) {
  return CATALOG.find((item) => item.id === id) || null;
}

export function closetCategoryForSlot(slot) {
  if (slot === 'head' || slot === 'face') return 'head';
  if (slot === 'neck' || slot === 'outerwear' || slot === 'hoodie') return 'wear';
  if (slot === 'muka' || slot === 'mukaSkin') return 'muka';
  if (slot === 'desk') return 'desk';
  if (slot === 'theme') return 'paper';
  return 'head';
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

// Auto-migrates legacy neck:'winter-coat' -> outerwear and head:'glasses-round' -> face.
export function migrateOutfit(outfit) {
  const src = outfit && typeof outfit === 'object' ? outfit : {};
  const next = {
    head: sanitizeSlotValue(src.head),
    face: sanitizeSlotValue(src.face),
    neck: sanitizeSlotValue(src.neck),
    outerwear: sanitizeSlotValue(src.outerwear),
    hoodie: sanitizeSlotValue(src.hoodie),
    muka: sanitizeSlotValue(src.muka),
    desk: sanitizeSlotValue(src.desk),
    mukaSkin: sanitizeSlotValue(src.mukaSkin),
  };
  if (next.neck === 'winter-coat') {
    if (!next.outerwear) next.outerwear = 'winter-coat';
    next.neck = null;
  } else if (!next.outerwear && src.coat === true) {
    next.outerwear = 'winter-coat';
  }
  if (next.head === 'glasses-round') {
    if (!next.face) next.face = 'glasses-round';
    next.head = null;
  }
  return next;
}

export function normalizeOutfit(outfit) {
  return migrateOutfit(outfit);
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
  const next = migrateOutfit(outfit);
  if (item.slot in next) {
    next[item.slot] = item.id;
  }
  return next;
}

export function unequip(outfit, slot) {
  const next = migrateOutfit(outfit);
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
  const current = migrateOutfit(outfit);
  if (item.slot in current && current[item.slot] === item.id) {
    current[item.slot] = null;
    return current;
  }
  return equip(current, id, level, owned);
}
