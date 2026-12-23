/* Small DOM helpers shared by every screen. */

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

/** h('button.pill', { onclick }, 'Save'): text is always inserted as text. */
export function h(spec, props = {}, ...children) {
  const [tag, ...classes] = spec.split('.');
  const el = document.createElement(tag || 'div');
  if (classes.length) el.className = classes.join(' ');
  for (const [key, value] of Object.entries(props || {})) {
    if (value === undefined || value === null || value === false) continue;
    if (key.startsWith('on')) el.addEventListener(key.slice(2), value);
    else if (key === 'class') el.classList.add(...String(value).split(' ').filter(Boolean));
    else if (key === 'style') Object.entries(value).forEach(([k, v]) => el.style.setProperty(k, v));
    else if (key in el && key !== 'list') el[key] = value;
    else el.setAttribute(key, value === true ? '' : value);
  }
  el.append(...children.flat(Infinity).filter(c => c !== null && c !== undefined && c !== false));
  return el;
}

const ICONS = {
  week: '<path d="M8 4 4 7l2 4 2-1v10h8V10l2 1 2-4-4-3a4 4 0 0 1-8 0Z"/>',
  closet: '<path d="M12 9V7.5a2 2 0 1 0-2-2M12 9 3.6 15.2A1.5 1.5 0 0 0 4.5 18h15a1.5 1.5 0 0 0 .9-2.8L12 9Z"/>',
  history: '<path d="M4 12a8 8 0 1 0 2.6-5.9M4 4v4h4M12 8v4.5l3 1.8"/>',
  settings: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
  shuffle: '<path d="M4 7h3.5c4.5 0 4.5 10 9 10H20M4 17h3.5c1.6 0 2.6-1.2 3.4-2.7M13.2 9.6C14 8.2 15 7 16.5 7H20M17.5 4.5 20 7l-2.5 2.5M17.5 14.5 20 17l-2.5 2.5"/>',
  lock: '<rect x="6" y="11" width="12" height="8.5" rx="2"/><path d="M8.5 11V8a3.5 3.5 0 0 1 7 0v3"/>',
  unlock: '<rect x="6" y="11" width="12" height="8.5" rx="2"/><path d="M8.5 11V8a3.5 3.5 0 0 1 6.7-1.4"/>',
  left: '<path d="m14.5 5.5-6.5 6.5 6.5 6.5"/>',
  right: '<path d="m9.5 5.5 6.5 6.5-6.5 6.5"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  one: '<rect x="5" y="4.5" width="14" height="15" rx="1.5"/>',
  two: '<rect x="4" y="4.5" width="7" height="15" rx="1.5"/><rect x="13" y="4.5" width="7" height="15" rx="1.5"/>',
  pencil: '<path d="m4.5 19.5 1-4L16 5l3 3L8.5 18.5l-4 1Z"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>'
};

export function icon(name) {
  const t = document.createElement('template');
  t.innerHTML = `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name]}</svg>`;
  return t.content.firstChild;
}

export const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
export const titleCase = s => s.replace(/(^|\s)[a-z]/g, c => c.toUpperCase());

/** "today", "yesterday", "5 days ago", or a date once it stops being useful to count. */
export function ago(dateKey) {
  const n = Outfit.daysBetween(dateKey, Outfit.toKey(new Date()));
  if (n === 0) return 'today';
  if (n === 1) return 'yesterday';
  if (n > 1 && n < 14) return `${n} days ago`;
  return new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' }).format(Outfit.fromKey(dateKey));
}

let toastTimer;
// Held here, not looked up: a dialog that closes can take it off the page.
const toastEl = $('#toast');
export function toast(message, ms = 2600) {
  const el = toastEl;
  // A modal dialog paints above everything else, so the message has to live
  // inside whichever one is open to be seen at all.
  (Array.from(document.querySelectorAll('dialog[open]')).pop() || document.body).append(el);
  el.textContent = message;
  el.classList.add('is-visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('is-visible'), ms);
}

/** A yes/no question in the app's own style. Resolves true only on confirm. */
export function ask({ title, body, yes, no = 'Cancel', danger = false }) {
  return new Promise(resolve => {
    const dlg = h('dialog.ask', { 'aria-label': title },
      h('h2', {}, title),
      body ? h('p', {}, body) : null,
      h('div.ask-actions', {},
        h('button.pill.pill-quiet', { type: 'button', onclick: () => dlg.close('no') }, no),
        h('button.pill', { type: 'button', class: danger ? 'pill-danger' : '', onclick: () => dlg.close('yes') }, yes)));
    dlg.addEventListener('close', () => {
      const ok = dlg.returnValue === 'yes';
      if (dlg.contains(toastEl)) document.body.append(toastEl);
      dlg.remove();
      resolve(ok);
    });
    document.body.append(dlg);
    dlg.showModal();
  });
}
