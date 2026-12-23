/* closet.js: the wardrobe wall. */
import { $, h, icon, plural } from './dom.js?v=5';
import { state, CATEGORIES, LABELS, STYLES, byId, renameItem, nameFor } from './state.js?v=5';
import { picture, isCut } from './photo.js?v=5';
import { openViewer } from './viewer.js?v=5';
import { pickPhotos, addFiles } from './editor.js?v=5';
import { editableName, isRenaming } from './rename.js?v=5';
import { cutoutBanner } from './batch.js?v=5';
import { misfiledBanner } from './check.js?v=5';

const view = { category: 'all', style: '', big: localStorage.getItem('workweek-closet-big') === '1' };

// A renamed piece keeps its spot until you change category, so the wall doesn't
// reshuffle while you work through it.
const heldPlace = new Map();
const sortName = item => heldPlace.get(item.id) || item.name;

export function initCloset() {
  const root = $('#closet');
  const hasFiles = e => e.dataTransfer && Array.from(e.dataTransfer.types).includes('Files');
  root.addEventListener('dragover', e => { if (hasFiles(e)) e.preventDefault(); });
  root.addEventListener('drop', e => { if (hasFiles(e)) { e.preventDefault(); addFiles(e.dataTransfer.files); } });
  document.addEventListener('paste', e => {
    const files = Array.from((e.clipboardData && e.clipboardData.files) || []);
    if (files.some(f => f.type.startsWith('image/')) && !document.querySelector('dialog[open]')) addFiles(files);
  });
}

export function renderCloset() {
  const root = $('#closet');
  // A sync arriving mid-word must not take the text box away.
  if (isRenaming(root)) return;
  const inCategory = state.items.filter(i => view.category === 'all' || i.category === view.category);
  const styles = view.category === 'all' ? [] : STYLES[view.category].filter(s => inCategory.some(i => i.style === s));
  if (view.style && !styles.includes(view.style)) view.style = '';

  const order = i => CATEGORIES.indexOf(i.category);
  const list = inCategory
    .filter(i => !view.style || i.style === view.style)
    .sort((a, b) => (a.inRotation === false) - (b.inRotation === false) ||
      order(a) - order(b) || sortName(a).localeCompare(sortName(b)));

  const word = (value, label) => h('button.word', {
    type: 'button', 'aria-pressed': String(view.category === value),
    onclick: () => { view.category = value; view.style = ''; heldPlace.clear(); renderCloset(); window.scrollTo({ top: 0 }); }
  }, label);

  const grid = h('div.wall', { class: view.big ? 'is-big' : '' }, list.map(item => {
    const pic = h('button.tile-pic', { type: 'button', 'aria-label': `View ${item.name}`,
      onclick: () => openViewer(item.id, pic.querySelector('.pic')) }, picture(item));
    let shown = item.name;
    const tile = h('div.tile', {
      class: [isCut(item) ? '' : 'is-photo', item.inRotation === false ? 'is-benched' : ''].join(' ')
    },
    pic,
    h('span.tile-name', {}, editableName({ get: () => shown, save: text => {
      shown = text || nameFor(Object.assign({}, byId(item.id) || item, { customName: '' }));
      if (!heldPlace.has(item.id)) heldPlace.set(item.id, item.name);
      // Saving repaints the wall. Wait out the tap that ended this edit, which
      // may well be on the next name.
      setTimeout(() => renameItem(item.id, text), 350);
    } })),
    item.inRotation === false ? h('span.quiet', {}, 'Benched') : null);
    return tile;
  }));

  root.replaceChildren(
    h('header.screen-head', {},
      h('nav.words', { 'aria-label': 'Category' }, word('all', 'All'), CATEGORIES.map(c => word(c, LABELS[c]))),
      h('div.head-line', {},
        h('p.sub', {}, plural(list.length, 'piece')),
        h('div.closet-tools', {},
          h('button.icon-button', {
            type: 'button', 'aria-label': view.big ? 'Show two across' : 'Show one across, larger',
            onclick: () => {
              view.big = !view.big;
              localStorage.setItem('workweek-closet-big', view.big ? '1' : '0');
              renderCloset();
            }
          }, icon(view.big ? 'two' : 'one')),
          h('button.pill.pill-small', { type: 'button', onclick: pickPhotos }, icon('plus'), 'Add clothes'))),
      styles.length > 1 ? h('nav.chips', { 'aria-label': 'Style' }, styles.map(s => h('button.chip', {
        type: 'button', 'aria-pressed': String(view.style === s),
        onclick: () => { view.style = view.style === s ? '' : s; renderCloset(); }
      }, s))) : null),
    misfiledBanner() || '',
    cutoutBanner() || '',
    list.length ? grid : h('div.empty', {},
      h('h1', {}, 'Nothing here yet'),
      h('p', {}, 'Take a photo of each piece on its hanger. You can add several at once.'),
      h('button.pill', { type: 'button', onclick: pickPhotos }, 'Add clothes')));
}
