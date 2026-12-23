/* =============================================================
   check.js: catch pieces filed in the wrong category.

   Pants saved as a shirt turn up in the shirts row and get planned
   as one. The outline gives them away, so every shirt and pair of
   pants is checked once. Doubtful ones are kept out of outfits and
   put to the user; nothing is ever moved without being asked.
   ============================================================= */
import { h, plural } from './dom.js?v=4';
import { state, subscribe, fileAs, setSuspects } from './state.js?v=4';
import { picture, isCut, cutExisting } from './photo.js?v=4';
import { openViewer } from './viewer.js?v=4';
import { isCutting } from './batch.js?v=4';

const STORE = 'workweek-shapes';
let scores = {};             // "id-photo size" -> 0 (top) to 1 (pants)
try { scores = JSON.parse(localStorage.getItem(STORE)) || {}; } catch (e) {}

const keyOf = i => `${i.id}-${i.image.size}`;
const undecided = i => i.image && (i.category === 'shirt' || i.category === 'pants') &&
  i.typeOk !== i.category && i.style !== 'Shorts';
let running = false, timer, modelFailed = false;

export function watchForMisfiled() {
  const soon = () => { clearTimeout(timer); timer = setTimeout(sweep, 500); };
  subscribe(soon);
  soon();
}

async function sweep() {
  if (running) return;
  running = true;
  try {
    // Cut-out pieces take a moment each. The rest need the model, so they go
    // last, and not while it is already working through the same photos.
    const todo = state.items.filter(i => undecided(i) && !(keyOf(i) in scores));
    for (const i of todo.filter(i => i.cut)) await score(i, i.cut);
    publish();
    for (const i of todo.filter(i => !i.cut && !i.cutTried)) {
      if (modelFailed || isCutting()) break;
      let cut;
      try { cut = await cutExisting(i); } catch (err) { console.error(err); modelFailed = true; break; }
      await score(i, cut);
      publish();
    }
  } finally {
    running = false;
  }
}

async function score(item, cut) {
  scores[keyOf(item)] = cut ? +(await Cutout.pantsLikelihood(cut).catch(() => 0.5)).toFixed(3) : 0.5;
  try { localStorage.setItem(STORE, JSON.stringify(scores)); } catch (e) {}
}

function publish() {
  const found = new Map();
  for (const i of state.items.filter(undecided)) {
    const p = scores[keyOf(i)];
    if (i.category === 'shirt' && p > 0.8) found.set(i.id, 'pants');
    if (i.category === 'pants' && p < 0.05) found.set(i.id, 'shirt');
  }
  const same = found.size === state.suspects.size && [...found.keys()].every(id => state.suspects.has(id));
  if (!same) setSuspects(found);
}

export function misfiledBanner() {
  const items = state.items.filter(i => state.suspects.has(i.id));
  if (!items.length) return null;
  const pants = items.filter(i => i.category === 'shirt');
  const card = item => {
    const b = h('button.thumb', { type: 'button', class: isCut(item) ? '' : 'is-photo', 'aria-label': `View ${item.name}`,
      onclick: () => openViewer(item.id, b.querySelector('.pic')) }, picture(item));
    return h('li', {}, b, item.name, h('div', {},
      h('button.chip', { type: 'button', onclick: () => fileAs([item.id], 'pants') }, 'Pants'),
      h('button.chip', { type: 'button', onclick: () => fileAs([item.id], 'shirt') }, 'Shirt')));
  };
  const title = pants.length === items.length
    ? (items.length === 1 ? 'Is this really a shirt?' : `${items.length} of your shirts look like pants`)
    : pants.length ? `${plural(items.length, 'piece')} may be in the wrong category`
    : (items.length === 1 ? 'Are these really pants?' : `${items.length} of your pants look like shirts`);
  return h('section.banner.misfiled', { 'aria-label': title },
    h('div', {}, h('strong', {}, title), h('p', {}, 'Left out of outfits until you say what they are.')),
    h('ul.misfiled-list', {}, items.map(card)),
    pants.length > 1 ? h('button.pill.pill-small', { type: 'button', onclick: () => fileAs(pants.map(i => i.id), 'pants') },
      `Move ${pants.length === 2 ? 'both' : `all ${pants.length}`} to pants`) : null);
}
