/* =============================================================
   week.js: the outfit, stacked the way you'd put it on.

   Each row is a real horizontal scroller holding every piece that
   could go there, so swapping has the phone's own feel. The current
   piece sits in the middle with the best matches fanned out on both
   sides: whichever way you swipe, the next one is a good one.
   ============================================================= */
import { $, h, icon, toast, ago } from './dom.js?v=5';
import {
  state, CATEGORIES, byId, outfitFor, weekKeys, isWorn, changed,
  shiftWeek, goToUpcoming, shuffleDay, shuffleWeek, swapsFor, swapPiece, togglePin, markWorn, undoWorn
} from './state.js?v=5';
import { picture, isCut } from './photo.js?v=5';
import { openViewer } from './viewer.js?v=5';
import { pickPhotos } from './editor.js?v=5';
import { cutoutBanner } from './batch.js?v=5';
import { misfiledBanner } from './check.js?v=5';

const wide = matchMedia('(min-width: 900px)');
const NOUN = { shirt: 'shirt', pants: 'pants', shoes: 'shoes' };
const fmt = (key, options) => new Intl.DateTimeFormat(undefined, options).format(Outfit.fromKey(key));

const drawn = new Map();   // day -> { sig, el }

export function initWeek() {
  wide.addEventListener('change', () => { drawn.clear(); renderWeek(); });
}

export function renderWeek() {
  const root = $('#week');
  const keys = weekKeys();
  const today = Outfit.toKey(new Date());

  if (!keys.length) {
    return root.replaceChildren(empty('No work days picked', 'Choose which days you need an outfit for.', 'Open settings', () => { location.hash = '#settings'; }));
  }
  if (state.planError || !keys.some(outfitFor)) {
    return root.replaceChildren(empty('Start with your clothes',
      state.planError || 'Add a shirt and a pair of pants to get your first outfit.', 'Add clothes', () => { location.hash = '#closet'; pickPhotos(); }));
  }

  const shown = wide.matches ? keys : [state.day];
  for (const key of [...drawn.keys()]) if (!shown.includes(key)) drawn.delete(key);
  const views = shown.map(key => {
    const sig = signature(key);
    let entry = drawn.get(key);
    if (!entry || entry.sig !== sig) {
      entry = { sig, el: dayView(key, today) };
      drawn.set(key, entry);
    }
    return entry.el;
  });

  // Saves echo back from the server moments later. Taking a row off the page,
  // even to put it straight back, would cut short a swipe already under way,
  // so days that have not changed stay exactly where they are.
  let days = $('.days', root);
  if (!days) {
    days = h('div.days');
    root.replaceChildren(h('div.week-top'), days, h('button.text-button.week-shuffle', { type: 'button', onclick: () => {
      shuffleWeek();
      toast('New week. Worn and pinned days stayed put.');
    } }, 'Shuffle the whole week'));
  }
  $('.week-top', root).replaceChildren(head(keys, today), misfiledBanner() || '', cutoutBanner({ once: true }) || '');
  if (days.children.length !== views.length) {
    days.replaceChildren(...views);
    views.forEach(v => v.settle());
  } else {
    views.forEach((v, i) => {
      if (days.children[i] === v) return;
      days.children[i].replaceWith(v);
      v.settle();
    });
  }
}

/** Everything a day's picture depends on. Unchanged means don't touch it, so a
    background sync can never yank a row out from under a finger. */
function signature(key) {
  const o = outfitFor(key);
  if (!o) return 'none';
  return JSON.stringify([o.shirtId, o.pantsId, o.shoesId, o.status, !!o.locked,
    state.items.map(i => [i.id, i.name, i.inRotation !== false, state.suspects.has(i.id), i.category, isCut(i), i.image && i.image.size,
      isCut(i) && i.cut.box, !!i.smooth]),
    weekKeys().map(k => { const w = outfitFor(k); return w && [w.shirtId, w.pantsId]; })]);
}

function empty(title, body, action, onclick) {
  return h('div.empty', {}, h('h1', {}, title), h('p', {}, body), h('button.pill', { type: 'button', onclick }, action));
}

/* ---------------------- header ---------------------- */

function head(keys, today) {
  const thisWeek = Outfit.toKey(state.monday) === Outfit.toKey(Outfit.weekStart(new Date()));
  const away = !thisWeek;
  const range = `${fmt(keys[0], { month: 'short', day: 'numeric' })} to ${fmt(keys[keys.length - 1], { month: 'short', day: 'numeric' })}`;

  return h('header.screen-head', {},
    h('nav.words', { 'aria-label': 'Day' }, keys.map(key => h('button.word', {
      type: 'button', 'aria-pressed': String(key === state.day), class: key === today ? 'is-today' : '',
      'aria-label': fmt(key, { weekday: 'long', month: 'long', day: 'numeric' }),
      onclick: () => {
        state.day = key;
        renderWeek();
        window.scrollTo({ top: 0 });
      }
    }, fmt(key, { weekday: 'short' })))),
    h('div.head-line', {},
      h('p.sub', {}, wide.matches ? range
        : fmt(state.day, { month: 'long', day: 'numeric' }) + (state.day === today ? ', today' : '')),
      h('div.week-step', {},
        h('button.icon-button', { type: 'button', 'aria-label': 'Previous week', onclick: () => shiftWeek(-1) }, icon('left')),
        h('button.text-button', {
          type: 'button', disabled: !away, onclick: () => { goToUpcoming(); changed(); }
        }, away ? 'Back to now' : 'This week'),
        h('button.icon-button', { type: 'button', 'aria-label': 'Next week', onclick: () => shiftWeek(1) }, icon('right')))));
}

/* ---------------------- one day ---------------------- */

function dayView(key, today) {
  const outfit = outfitFor(key);
  if (!outfit) return Object.assign(h('section.day'), { settle() {} });
  const worn = isWorn(outfit);
  const rows = CATEGORIES.filter(c => byId(outfit[c + 'Id'])).map(c => row(key, c, worn));
  const labels = h('ul.labels');

  const describe = () => {
    const o = outfitFor(key);
    labels.replaceChildren(...CATEGORIES.map(c => byId(o[c + 'Id'])).filter(Boolean).map(item =>
      h('li', {}, h('button', { type: 'button', onclick: () => openViewer(item.id) },
        h('span', {}, item.name),
        h('span.quiet', {}, item.lastWorn ? `Worn ${ago(item.lastWorn)}` : 'Never worn')))));
    rows.forEach(r => r.fit());
  };

  const pin = h('button.icon-button.round', { type: 'button', onclick: () => {
    const pinned = togglePin(key);
    toast(pinned ? 'Pinned. Shuffling the week will skip this day.' : 'Unpinned.');
  } });
  const paintPin = () => {
    const on = !!outfitFor(key).locked;
    pin.replaceChildren(icon(on ? 'lock' : 'unlock'));
    pin.setAttribute('aria-pressed', String(on));
    pin.setAttribute('aria-label', on ? 'Unpin this outfit' : 'Pin this outfit');
  };
  paintPin();

  // A swap repaints the neighbours in the other rows (they are ranked against
  // this outfit) but leaves the row under the finger exactly as it is.
  rows.forEach(r => {
    r.onswap = () => {
      rows.forEach(other => { if (other !== r) other.load(); });
      describe();
      paintPin();
      const entry = drawn.get(key);
      if (entry) entry.sig = signature(key);
    };
  });

  const el = h('section.day', { class: worn ? 'is-worn' : '', 'aria-label': fmt(key, { weekday: 'long' }) },
    wide.matches ? h('h2.day-name', {}, fmt(key, { weekday: 'long' }),
      h('span', {}, key === today ? 'Today' : fmt(key, { month: 'short', day: 'numeric' }))) : null,
    h('div.stage', {}, rows),
    labels,
    h('div.day-actions', {}, worn
      ? [h('p.worn-note', {}, icon('check'), 'Worn'),
        h('button.pill.pill-quiet', { type: 'button', onclick: () => undoWorn(key) }, 'Undo')]
      : [h('button.icon-button.round', { type: 'button', 'aria-label': 'Shuffle this outfit', onclick: () => {
          if (!shuffleDay(key)) toast('This is the only outfit your closet can make for this day.');
        } }, icon('shuffle')),
        pin,
        h('button.pill', { type: 'button', onclick: () => {
          markWorn(key);
          toast('Logged. These pieces will rest for a while.');
        } }, 'Wear this')]));
  describe();
  el.settle = () => rows.forEach(r => r.center());
  return el;
}

/* ---------------------- one swipeable row ---------------------- */

function row(key, category, worn) {
  const track = h('div.track', { tabindex: -1 });
  const el = h('div.row', { class: 'row-' + category }, track);
  let swaps = [];
  const currentId = () => outfitFor(key)[category + 'Id'];
  const indexOf = id => swaps.findIndex(s => s.item.id === id);

  // Only build pictures as they come near; a closet can hold dozens per row.
  const near = new IntersectionObserver(entries => entries.forEach(e => {
    if (!e.isIntersecting || e.target.firstChild) return;
    near.unobserve(e.target);
    const swap = swaps[Number(e.target.dataset.index)];
    if (swap) fill(e.target, swap);
  }), { root: track, rootMargin: '0px 110% 0px 110%' });

  function fill(slot, swap) {
    slot.append(picture(swap.item));
    if (swap.usedOn) slot.append(h('span.used', {}, `Planned for ${fmt(swap.usedOn, { weekday: 'long' })}`));
  }

  el.load = () => {
    near.disconnect();
    const id = currentId();
    if (worn) {
      swaps = [{ item: byId(id) }];
    } else {
      const ranked = swapsFor(key, category);
      const current = ranked.find(s => s.item.id === id) || { item: byId(id) };
      const left = [], right = [];
      ranked.filter(s => s.item.id !== id).forEach((s, i) => (i % 2 ? left : right).push(s));
      swaps = [...left.reverse(), current, ...right];
    }
    track.replaceChildren(...swaps.map((swap, index) => {
      const slot = h('button.slot', {
        type: 'button', 'aria-label': `${swap.item.name}. View full screen`,
        onclick: () => openViewer(swap.item.id, slot.querySelector('.pic'))
      });
      slot.dataset.index = index;
      if (swap.item.id === id) fill(slot, swap); else { near.observe(slot); slot.tabIndex = -1; }
      return slot;
    }));
    el.center();
  };

  el.center = () => { track.scrollLeft = indexOf(currentId()) * track.clientWidth; };
  el.fit = () => { el.classList.toggle('is-cut', isCut(byId(currentId()))); };

  function settled() {
    const width = track.clientWidth;
    if (!width) return;
    const at = track.scrollLeft / width;
    const index = Math.round(at);
    // Still under a finger, resting between two pieces: not a choice yet.
    if (Math.abs(at - index) > 0.04) { timer = setTimeout(settled, 120); return; }
    const swap = swaps[index];
    if (!swap || swap.item.id === currentId()) return;
    swapPiece(key, category, swap);
    [...track.children].forEach((s, i) => { s.tabIndex = i === index ? 0 : -1; });
    el.onswap();
  }

  let timer;
  if (!worn) {
    track.addEventListener('scroll', () => { clearTimeout(timer); timer = setTimeout(settled, 110); }, { passive: true });
    const step = by => track.scrollTo({
      left: Math.round(track.scrollLeft / track.clientWidth + by) * track.clientWidth,
      behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'
    });
    if (swapsFor(key, category).length > 1) {
      el.append(
        h('button.step.step-left', { type: 'button', 'aria-label': `Previous ${NOUN[category]}`, onclick: () => step(-1) }, icon('left')),
        h('button.step.step-right', { type: 'button', 'aria-label': `Next ${NOUN[category]}`, onclick: () => step(1) }, icon('right')));
    }
  }
  // Rotating the phone changes the width a slot spans; stay on the same piece.
  let lastWidth = 0;
  new ResizeObserver(() => {
    if (track.clientWidth === lastWidth) return;
    lastWidth = track.clientWidth;
    el.center();
  }).observe(track);

  el.load();
  return el;
}
