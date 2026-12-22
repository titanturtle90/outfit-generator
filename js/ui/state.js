/* =============================================================
   state.js: what the app knows, and every rule for changing it.
   No DOM in here. Screens subscribe and repaint themselves.

   Changes apply to the screen immediately and save in the
   background. With sync on, a save only "finishes" once the server
   has it, so waiting for that would freeze the app when offline.
   ============================================================= */
import { toast } from './dom.js';

export const CATEGORIES = ['shirt', 'pants', 'shoes'];
export const LABELS = { shirt: 'Shirts', pants: 'Pants', shoes: 'Shoes' };
export const STYLES = {
  shirt: ['Button-down', 'Polo', 'T-shirt', 'Sweater', 'Other'],
  pants: ['Chinos', 'Jeans', 'Dress', 'Shorts', 'Other'],
  shoes: ['Loafers', 'Dress', 'Boots', 'Sneakers', 'Other']
};

export const state = {
  items: [], outfits: [], settings: Object.assign({}, DB.DEFAULT_SETTINGS),
  monday: Outfit.weekStart(new Date()),
  day: null,               // YYYY-MM-DD shown on the Week screen
  syncStatus: 'synced',
  planError: null
};

const listeners = new Set();
export const subscribe = fn => { listeners.add(fn); };
export const changed = () => listeners.forEach(fn => fn());

const save = promise => Promise.resolve(promise).catch(err => {
  console.error(err);
  toast('That change could not be saved. Check your connection and try again.', 5000);
});

/* ---------------------- lookups ---------------------- */

export const byId = id => state.items.find(i => i.id === id) || null;
export const outfitFor = key => state.outfits.find(o => o.date === key) || null;
export const datesIn = monday => Outfit.workDatesFor(monday, state.settings.workDays);
export const weekKeys = () => datesIn(state.monday).map(Outfit.toKey);
export const isWorn = o => !!o && o.status === 'worn';
export const wornOutfits = () => state.outfits.filter(isWorn);
export const piecesOf = o => CATEGORIES.map(c => byId(o[c + 'Id'])).filter(Boolean);

/* ---------------------- loading ---------------------- */

export async function load() {
  const [items, outfits, settings] = await Promise.all(
    [Store.getItems(), Store.getOutfits(), Store.getSettings()]);
  Object.assign(state, { items, outfits, settings });
}

/** Open on the next day that still needs an outfit: Friday shows next Monday. */
export function goToUpcoming() {
  const today = Outfit.toKey(new Date());
  let monday = Outfit.weekStart(new Date());
  let keys = datesIn(monday).map(Outfit.toKey);
  let day = keys.find(k => k >= today);
  if (!day && keys.length) {
    monday = shift(monday, 7);
    keys = datesIn(monday).map(Outfit.toKey);
    day = keys[0];
  }
  state.monday = monday;
  state.day = day || null;
}

const shift = (date, days) => new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);

export function shiftWeek(weeks) {
  const at = weekKeys().indexOf(state.day);
  state.monday = shift(state.monday, weeks * 7);
  const keys = weekKeys();
  state.day = keys[Math.max(0, Math.min(at, keys.length - 1))] || null;
  plan();
  changed();
}

/* ---------------------- planning ---------------------- */

function setOutfit(outfit) {
  const at = state.outfits.findIndex(o => o.date === outfit.date);
  if (at >= 0) state.outfits[at] = outfit; else state.outfits.push(outfit);
  save(Store.putOutfit(outfit));
}

/**
 * Fill the visible week. Days that were worn or pinned are always left alone;
 * `replace` also re-plans the days that merely had a suggestion.
 */
export function plan({ replace = false } = {}) {
  const dates = datesIn(state.monday);
  state.planError = null;
  if (!dates.length) return;

  const keep = {};
  for (const key of dates.map(Outfit.toKey)) {
    const o = outfitFor(key);
    if (o && (isWorn(o) || o.locked || !replace)) keep[key] = o;
  }
  if (Object.keys(keep).length === dates.length) return;

  const res = Outfit.generateWeek({
    dates, items: state.items, outfits: wornOutfits(), settings: state.settings, locked: keep
  });
  if (res.error) { state.planError = res.error; return; }
  res.days.filter(d => !keep[d.date]).forEach(setOutfit);
}

export function shuffleWeek() { plan({ replace: true }); changed(); }

/** A different outfit for one day. Returns false when there is no alternative. */
export function shuffleDay(key) {
  const before = outfitFor(key);
  const look = o => [o.shirtId, o.pantsId, o.shoesId].join();
  // The planner picks among its best few at random, so it can land on the same
  // outfit again. Pressing Shuffle should always visibly do something.
  for (let i = 0; i < 12; i++) {
    const res = Outfit.regenerateDay({
      date: Outfit.fromKey(key), items: state.items, outfits: wornOutfits(),
      settings: state.settings, weekOutfits: weekKeys().map(outfitFor).filter(Boolean)
    });
    if (res.error || !res.days.length) return false;
    if (!before || look(res.days[0]) !== look(before)) {
      setOutfit(res.days[0]);
      changed();
      return true;
    }
  }
  return false;
}

export const swapsFor = (key, category) => Outfit.rankSwaps({
  category, outfit: outfitFor(key), items: state.items, outfits: wornOutfits(),
  settings: state.settings, weekOutfits: weekKeys().map(outfitFor).filter(Boolean)
});

/** Change one piece. A hand-picked day is pinned so re-planning can't undo it. */
export function swapPiece(key, category, swap) {
  setOutfit(Object.assign({}, outfitFor(key), {
    [category + 'Id']: swap.item.id,
    colorScore: swap.colorScore, varietyScore: swap.varietyScore, locked: true
  }));
}

export function togglePin(key) {
  const o = outfitFor(key);
  setOutfit(Object.assign({}, o, { locked: !o.locked }));
  changed();
  return !o.locked;
}

/* ---------------------- wearing ---------------------- */

export function markWorn(key) {
  const o = Object.assign({}, outfitFor(key), { status: 'worn', wornAt: Date.now() });
  setOutfit(o);
  piecesOf(o).forEach(item => putItem(Object.assign({}, item, {
    wearCount: (item.wearCount || 0) + 1,
    lastWorn: !item.lastWorn || key > item.lastWorn ? key : item.lastWorn
  })));
  changed();
}

export function undoWorn(key) {
  const o = Object.assign({}, outfitFor(key), { status: 'planned' });
  delete o.wornAt;
  setOutfit(o);
  piecesOf(o).forEach(item => {
    const others = wornOutfits()
      .filter(w => piecesOf(w).some(p => p.id === item.id)).map(w => w.date).sort();
    putItem(Object.assign({}, item, {
      wearCount: Math.max(0, (item.wearCount || 0) - 1), lastWorn: others.pop() || null
    }));
  });
  changed();
}

/* ---------------------- closet ---------------------- */

function putItem(item) {
  // Give new items their id here rather than waiting for the store to do it.
  if (!item.id) {
    Object.assign(item, {
      id: Date.now().toString(36) + Math.random().toString(36).slice(2, 8),
      createdAt: Date.now(), wearCount: 0, lastWorn: null
    });
  }
  const at = state.items.findIndex(i => i.id === item.id);
  if (at >= 0) state.items[at] = item; else state.items.push(item);
  save(Store.putItem(item));
  return item;
}

export function saveItem(item) {
  const before = item.id && byId(item.id);
  const saved = putItem(Object.assign({}, item));
  // Only a change that affects matching is a reason to disturb the week.
  const matters = i => [i.category, i.color, i.inRotation !== false].join();
  if (!before || matters(before) !== matters(saved)) plan({ replace: true });
  changed();
  return saved;
}

/** Save a change to how an item looks, leaving the plan alone. */
export function updatePhoto(id, patch) {
  const item = byId(id);
  if (!item) return;
  putItem(Object.assign({}, item, patch));
  changed();
}

export function removeItem(item) {
  state.items = state.items.filter(i => i.id !== item.id);
  save(Store.deleteItem(item.id));
  // Outfits already worn keep their record; plans that needed this piece go.
  const broken = state.outfits.filter(o => !isWorn(o) && CATEGORIES.some(c => o[c + 'Id'] === item.id));
  state.outfits = state.outfits.filter(o => !broken.includes(o));
  broken.forEach(o => save(Store.deleteOutfit(o.date)));
  plan();
  changed();
}

export function saveSettings(patch) {
  Object.assign(state.settings, patch);
  save(Store.saveSettings(patch));
  if (patch.workDays && !weekKeys().includes(state.day)) goToUpcoming();
  plan();
  changed();
}
