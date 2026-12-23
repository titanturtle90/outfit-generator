/* batch.js: cut out the clothes that were added before cutouts existed. */
import { h, toast, plural } from './dom.js?v=3';
import { state, changed, updatePhoto } from './state.js?v=3';
import { cutExisting } from './photo.js?v=3';

const job = { running: false, done: 0, total: 0, stop: false };
export const isCutting = () => job.running;
const KEY = 'workweek-hide-cutouts';
const waiting = () => state.items.filter(i => i.image && !i.cut && !i.cutTried);

/** `once`: on the Week screen, "Not now" is final. The closet asks again next visit. */
export function cutoutBanner({ once = false } = {}) {
  const hidden = (once ? localStorage : sessionStorage).getItem(KEY) === '1';
  const left = waiting().length;
  if (job.running) {
    return h('section.banner', { 'aria-live': 'polite' },
      h('div', {},
        h('strong', {}, `Cutting out ${Math.min(job.done + 1, job.total)} of ${job.total}`),
        h('progress', { max: job.total, value: job.done, 'aria-label': 'Progress' })),
      h('button.text-button', { type: 'button', onclick: () => { job.stop = true; } }, 'Stop'));
  }
  if (!left || hidden) return null;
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

async function run() {
  if (job.running) return;
  const ids = waiting().map(i => i.id);
  Object.assign(job, { running: true, done: 0, total: ids.length, stop: false });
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
