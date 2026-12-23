/* settings.js: sync, work days, rotation, backup. */
import { $, h, toast, ask, plural } from './dom.js?v=5';
import { state, saveSettings } from './state.js?v=5';
import { smoothAll, unsmoothAll } from './batch.js?v=5';
import { becomeCloud, reload, markSigningIn } from './session.js?v=5';

export function renderSettings() {
  const root = $('#settings');
  // Don't rebuild the form around someone who is typing in it.
  if (root.contains(document.activeElement) && document.activeElement.matches('input')) return;

  root.replaceChildren(
    h('header.screen-head', {}, h('h1.words', {}, 'Settings')),
    h('div.settings', {}, sync(),
      section('Work days', 'Which days need an outfit.', h('div.day-picks', {}, [1, 2, 3, 4, 5, 6, 0].map(day =>
        h('button.day-pick', { type: 'button', 'aria-pressed': String(state.settings.workDays.includes(day)),
          'aria-label': Outfit.DAY_NAMES[day],
          onclick: () => {
            const days = new Set(state.settings.workDays);
            days.has(day) ? days.delete(day) : days.add(day);
            saveSettings({ workDays: [...days].sort() });
          } }, Outfit.DAY_NAMES[day].slice(0, 2))))),
      section('Rotation', 'How long clothes rest. A small closet relaxes these on its own.',
        number('Days before a piece comes back', 'minGapDays', 90),
        number('Days before the same shirt and pants meet again', 'pairGapDays', 365)),
      section('Wrinkles', 'Smooths cut-out shirts and pants in plain colors. Your photos are not changed.', h('div.button-row', {},
        h('button.pill.pill-quiet', { type: 'button', onclick: () => { location.hash = '#closet'; smoothAll({ again: true }); } }, 'Smooth all'),
        h('button.pill.pill-quiet', { type: 'button', onclick: unsmoothAll }, 'Put wrinkles back'))),
      section('Backup', 'One file with your photos and history in it.', h('div.button-row', {},
        h('button.pill.pill-quiet', { type: 'button', onclick: exportAll }, 'Save a backup'),
        h('button.pill.pill-quiet', { type: 'button', onclick: () => file.click() }, 'Restore a backup'))),
      section('Start over', null, h('div.button-row', {},
        h('button.text-button.danger', { type: 'button', onclick: clearHistory }, 'Clear wear history'),
        h('button.text-button.danger', { type: 'button', onclick: clearAll }, 'Delete everything')))));
}

const section = (title, body, ...children) => h('section.setting', {},
  h('h2', {}, title), body ? h('p.quiet', {}, body) : null, children);

function number(label, key, max) {
  const el = h('input', { type: 'number', inputmode: 'numeric', min: 0, max, value: state.settings[key],
    onchange: () => {
      const v = Math.min(max, Math.max(0, Math.round(Number(el.value)) || 0));
      el.value = v;
      saveSettings({ [key]: v });
    } });
  return h('label.number-row', {}, h('span', {}, label), el);
}

/* ---------------------- sync ---------------------- */

function sync() {
  if (Cloud.usingPlaceholders()) {
    return section('Sync', 'js/firebase-config.js still has the example values. Copy the real ones from your Firebase project settings.');
  }
  if (!Cloud.configured()) return section('Sync', 'Not set up. Your closet lives in this browser only. The README explains how to turn sync on.');
  if (Cloud.loadFailed()) {
    return section('Sync', "Couldn't reach the sync service, so this is the copy saved on this device. Reload when you're back online.");
  }
  const user = Cloud.currentUser();
  if (!user) {
    const b = h('button.pill', { type: 'button', onclick: () => signIn(b) }, 'Sign in with Google');
    return section('Sync', 'Sign in on each device and they all share one closet.', b);
  }
  const words = { synced: 'Everything is saved.', saving: 'Saving…', offline: "You're offline. Changes will sync when you reconnect." };
  return section('Sync', `Signed in as ${user.email || user.displayName || 'you'}. ${words[state.syncStatus] || words.synced}`,
    h('button.text-button', { type: 'button', onclick: signOut }, 'Sign out'));
}

async function signIn(button) {
  button.disabled = true;
  markSigningIn(true);
  try {
    // Comes back empty when the browser had to leave the page to sign in;
    // startup finishes the job in that case.
    if (await Cloud.signIn()) await becomeCloud({ migrate: true });
  } catch (err) {
    markSigningIn(false);
    console.error(err);
    toast(err && err.code === 'auth/unauthorized-domain'
      ? 'This web address is not on your Firebase project\'s authorized list.' : 'Sign-in did not go through. Try again.', 4500);
  }
  button.disabled = false;
}

async function signOut() {
  if (!await ask({ title: 'Sign out?', body: 'Your closet stays in the cloud. This browser goes back to its own local copy.', yes: 'Sign out' })) return;
  await Cloud.signOut();
  Store.useLocal();
  await reload();
  toast('Signed out.');
}

/* ---------------------- backup ---------------------- */

const file = h('input', { type: 'file', accept: '.json,application/json', hidden: true, onchange: async () => {
  const picked = file.files[0];
  file.value = '';
  if (!picked) return;
  if (!await ask({ title: 'Replace your closet?', body: 'Restoring swaps everything here for what is in the backup.', yes: 'Restore', danger: true })) return;
  try {
    await Store.importAll(JSON.parse(await picked.text()));
    await reload();
    toast('Backup restored.');
  } catch (err) {
    console.error(err);
    toast(err instanceof SyntaxError ? 'That file is not a backup.' : err.message || 'That file could not be read.', 4500);
  }
} });
document.body.append(file);

async function exportAll(e) {
  const button = e.currentTarget;
  button.disabled = true;
  toast('Packing your closet…', 8000);
  try {
    const payload = await Store.exportAll();
    const json = JSON.stringify(payload);
    const name = `workweek-backup-${Outfit.toKey(new Date())}.json`;
    const out = new File([json], name, { type: 'application/json' });
    const summary = `${plural(payload.items.length, 'piece')}, ${(out.size / 1048576).toFixed(1)} MB.`;
    let shared = false;
    if (navigator.canShare && navigator.canShare({ files: [out] })) {
      try { await navigator.share({ files: [out], title: name }); shared = true; } catch (err) {
        if (err.name === 'AbortError') { toast('Backup cancelled.'); button.disabled = false; return; }
      }
    }
    if (!shared) {
      const url = URL.createObjectURL(out);
      const a = h('a', { href: url, download: name });
      document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
    toast(`Backup saved: ${summary}`);
  } catch (err) {
    console.error(err);
    toast('The backup could not be made. Try again.');
  }
  button.disabled = false;
}

async function clearHistory() {
  if (!await ask({ title: 'Clear your wear history?', body: 'Every piece goes back to never worn. This cannot be undone.', yes: 'Clear it', danger: true })) return;
  await Store.clearHistory();
  await reload();
  toast('History cleared.');
}

async function clearAll() {
  if (!await ask({ title: 'Delete everything?', body: 'Your clothes, history and settings, on every synced device. This cannot be undone.', yes: 'Delete everything', danger: true })) return;
  await Store.clearAll();
  await reload();
  toast('Everything is deleted.');
}
