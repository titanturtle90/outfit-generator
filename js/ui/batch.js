/* batch.js: work through the whole closet: cut pieces out, smooth wrinkles. */
import { h, toast, plural } from './dom.js?v=5';
import { state, changed, updatePhoto } from './state.js?v=5';
import { cutExisting, canSmooth, isPlain, cutUrl } from './photo.js?v=5';

const job = { running: false, verb: '', done: 0, total: 0, stop: false };
export const isCutting = () => job.running;
const KEY = 'workweek-hide-cutouts';
const wrinkled = () => state.items.filter(i => canSmooth(i) && (i.smooth === undefined || i.smooth === null));
const waiting = () => state.items.filter(i => i.image && !i.cut && !i.cutTried);

/** `once`: on the Week screen, "Not now" is final. The closet asks again next visit. */
export function cutoutBanner({ once = false } = {}) {
  const hidden = (once ? localStorage : sessionStorage).getItem(KEY) === '1';
  const left = waiting().length;
  if (job.running) {
    return h('section.banner', { 'aria-live': 'polite' },
      h('div', {},
        h('strong', {}, `${job.verb} ${Math.min(job.done + 1, job.total)} of ${job.total}`),
        h('progress', { max: job.total, value: job.done, 'aria-label': 'Progress' })),
      h('button.text-button', { type: 'button', onclick: () => { job.stop = true; } }, 'Stop'));
  }
  if (!left || hidden) return smoothBanner(once);
  return h('section.banner', {},
    h('div', {},
      h('strong', {}, `Cut out your ${left === 1 ? 'photo' : `${left} photos`}`),
      h('p', {}, 'Removes the wall and floor behind each piece. Happens on this device, and you can switch any of them back.')),
    h('div.banner-actions', {},
      h('button.pill.pill-small', { type: 'button', onclick: run }, 'Start'),
      h('button.text-button', { type: 'button', onclick: () => {
        sessionStorage.setItem(KEY, '1'); localStorage.setItem(KEY, '1'); changed();
      } }, 'Not now')));
}

const SMOOTH_KEY = 'workweek-hide-smooth';

function smoothBanner(once) {
  const left = wrinkled().length;
  if (!left || (once ? localStorage : sessionStorage).getItem(SMOOTH_KEY) === '1') return null;
  return h('section.banner', {},
    h('div', {},
      h('strong', {}, `Smooth the wrinkles in your ${left === 1 ? 'clothes' : `${left} shirts and pants`}`),
      h('p', {}, 'Patterned pieces are left alone. Your photos are kept, and you can put any wrinkles back.')),
    h('div.banner-actions', {},
      h('button.pill.pill-small', { type: 'button', onclick: () => smoothAll() }, 'Smooth'),
      h('button.text-button', { type: 'button', onclick: () => {
        sessionStorage.setItem(SMOOTH_KEY, '1'); localStorage.setItem(SMOOTH_KEY, '1'); changed();
      } }, 'Not now')));
}

/** Only the choice is saved and synced. Each device then draws the smoothed
    picture itself from the original photo, so nothing is ever overwritten. */
export async function smoothAll({ again = false } = {}) {
  if (job.running) return toast('Still working on your photos. Try again in a moment.');
  const ids = (again ? state.items.filter(i => canSmooth(i) && !i.smooth) : wrinkled()).map(i => i.id);
  if (!ids.length) return toast('Nothing to smooth. Only cut-out shirts and pants can be.');
  Object.assign(job, { running: true, verb: 'Smoothing', done: 0, total: ids.length, stop: false });
  changed();
  let smoothed = 0, patterned = 0, failed = 0;
  for (const id of ids) {
    if (job.stop) break;
    try {
      const smooth = await isPlain(state.items.find(i => i.id === id));
      if (smooth) await cutUrl(Object.assign({}, state.items.find(i => i.id === id), { smooth }));
      updatePhoto(id, { smooth });
      smooth ? smoothed++ : patterned++;
    } catch (err) {
      console.error(err);       // one bad photo, or one deleted meanwhile
      failed++;
    }
    job.done++;
    changed();
  }
  job.running = false;
  changed();
  toast([`Smoothed ${plural(smoothed, 'piece')}.`,
    patterned ? `Left ${patterned} with a pattern alone.` : '',
    failed ? `${failed} could not be done.` : ''].filter(Boolean).join(' '), 5000);
}

export function unsmoothAll() {
  const ids = state.items.filter(i => i.smooth).map(i => i.id);
  ids.forEach(id => updatePhoto(id, { smooth: false }));
  toast(ids.length ? 'Wrinkles are back.' : 'Nothing is smoothed right now.');
}

async function run() {
  if (job.running) return;
  const ids = waiting().map(i => i.id);
  Object.assign(job, { running: true, verb: 'Cutting out', done: 0, total: ids.length, stop: false });
  changed();
  let missed = 0;
  for (const id of ids) {
    if (job.stop) break;
    const item = state.items.find(i => i.id === id);
    if (item && !item.cut) {
      try {
        const cut = await cutExisting(item);
        if (!cut) missed++;
        updatePhoto(id, cut ? { cut } : { cutTried: true });
      } catch (err) {
        // The model itself would not load or run; the rest would fail too.
        console.error(err);
        job.running = false;
        changed();
        toast('Background removal could not start. Check your connection and try again.', 5000);
        return;
      }
    }
    job.done++;
    changed();
  }
  job.running = false;
  changed();
  if (!job.stop) {
    toast(missed ? `Done. ${plural(missed, 'photo')} had nothing clear to cut out, so ${missed === 1 ? 'it was' : 'they were'} left alone.`
      : 'Done. Tap any piece to compare it with the original photo.', 4500);
  }
}
