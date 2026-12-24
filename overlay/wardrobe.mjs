export const ITEMS = [
  { id: 'scarf', label: 'Scarf', slot: 'neck', level: 2 },
  { id: 'cat-ears', label: 'Cat ears', slot: 'head', level: 3 },
  { id: 'beanie', label: 'Beanie', slot: 'head', level: 5 },
  { id: 'muka-bowtie', label: 'Muka bowtie', slot: 'muka', level: 7 },
  { id: 'star-pin', label: 'Star pin', slot: 'head', level: 10 },
  { id: 'winter-coat', label: 'Winter coat', slot: 'neck', level: 12 },
];

export function getItem(id) {
  return ITEMS.find((item) => item.id === id) || null;
}

export function unlocked(level) {
  const lv = Number.isFinite(level) ? level : 1;
  return ITEMS.filter((item) => item.level <= lv).map((item) => item.id);
}

export function newlyUnlocked(prevLevel, nextLevel) {
  const prev = Number.isFinite(prevLevel) ? prevLevel : 1;
  const next = Number.isFinite(nextLevel) ? nextLevel : prev;
  if (next <= prev) return [];
  return ITEMS.filter((item) => item.level > prev && item.level <= next);
}

export function normalizeOutfit(outfit) {
  return {
    head: outfit?.head ?? null,
    neck: outfit?.neck ?? null,
    muka: outfit?.muka ?? null,
  };
}

export function equip(outfit, id, level) {
  const item = getItem(id);
  if (!item) {
    throw new Error(`Unknown wardrobe item: ${id}`);
  }
  const lv = Number.isFinite(level) ? level : 1;
  if (lv < item.level) {
    throw new Error(`Wardrobe item ${id} is locked until level ${item.level}`);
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

export function toggleEquip(outfit, id, level) {
  const item = getItem(id);
  if (!item) {
    throw new Error(`Unknown wardrobe item: ${id}`);
  }
  const current = normalizeOutfit(outfit);
  if (current[item.slot] === item.id) {
    current[item.slot] = null;
    return current;
  }
  return equip(current, id, level);
}

