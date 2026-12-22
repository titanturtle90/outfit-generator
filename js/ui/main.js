/* main.js: startup and moving between screens. */
import { $, $$, h, icon, toast } from './dom.js';
import { state, subscribe, changed, load, plan, goToUpcoming } from './state.js';
import { initWeek, renderWeek } from './week.js';
import { initCloset, renderCloset } from './closet.js';
import { renderHistory } from './history.js';
import { renderSettings } from './settings.js';
import { becomeCloud, reload, wasSigningIn } from './session.js';
import { pruneCutouts } from './photo.js';

const SCREENS = { week: renderWeek, closet: renderCloset, history: renderHistory, settings: renderSettings };
const NAMES = { week: 'Week', closet: 'Closet', history: 'History', settings: 'Settings' };
let screen = 'week';

$('#tabs').append(...Object.keys(SCREENS).map(name =>
  h('a.tab', { href: '#' + name, 'data-screen': name }, icon(name), h('span', {}, NAMES[name]))));

function show() {
  const wanted = location.hash.slice(1);
  screen = SCREENS[wanted] ? wanted : 'week';
  $$('main > section').forEach(s => { s.hidden = s.id !== screen; });
  $$('.tab').forEach(t => {
    if (t.dataset.screen === screen) t.setAttribute('aria-current', 'page'); else t.removeAttribute('aria-current');
  });
  SCREENS[screen]();
  window.scrollTo(0, 0);
}

async function start() {
  const user = await Cloud.boot().catch(err => { console.error(err); return null; });
  if (user) Store.useCloud();
  await load();
  goToUpcoming();
  plan();
  initWeek();
  initCloset();
  // Only the visible screen repaints; the others catch up when opened.
  subscribe(() => SCREENS[screen]());
  addEventListener('hashchange', show);
  show();
  document.body.classList.add('is-ready');
  pruneCutouts(state.items);

  // Another device changed something. Fold it in, but don't re-plan the week
  // here, or two open devices would keep overruling each other.
  Cloud.onRemoteChange(async () => {
    if (!Store.isCloud()) return;
    await load();
    changed();
  });
  Cloud.onStatus(status => { state.syncStatus = status; if (screen === 'settings') renderSettings(); });
  Cloud.onAuthChange(u => {
    if (u) return becomeCloud({ migrate: true });
    Store.useLocal();
    return reload();
  });
  if (wasSigningIn() && Cloud.currentUser()) becomeCloud({ migrate: true });
}

start().catch(err => {
  console.error(err);
  document.body.classList.add('is-ready');
  toast('Your closet could not be opened. If this is a private window, try a normal one.', 8000);
});
