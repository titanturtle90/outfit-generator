/* editor.js: add a piece, or change one. */
import { $, h, icon, toast, ask } from './dom.js?v=5';
import { state, CATEGORIES, LABELS, STYLES, byId, saveItem, removeItem, updatePhoto, nameFor } from './state.js?v=5';
import { picture, readPhoto, readColors, isCut, cutUrl } from './photo.js?v=5';
import { editableName } from './rename.js?v=5';

let queue = [], total = 0;
let last = { category: 'shirt', brand: '' };   // people photograph shirts, then pants

const input = h('input', { type: 'file', accept: 'image/*', multiple: true, hidden: true,
  onchange: () => { addFiles(input.files); input.value = ''; } });
document.body.append(input);

export const pickPhotos = () => input.click();

export function addFiles(list) {
  const files = Array.from(list).filter(f => f.type.startsWith('image/') || /\.(heic|heif)$/i.test(f.name));
  if (!files.length) { toast('Those files are not photos.'); return; }
  total = files.length;
  queue = files;
  openEditor({ file: queue.shift() });
}

export function openEditor({ id, file }) {
  const existing = id ? byId(id) : null;
  const d = existing ? Object.assign({}, existing) : {
    image: null, category: last.category, style: '', brand: '', color: '#8b8b8f', inRotation: true
  };
  let hex = d.color, detected = null, typedColor = !!existing;
  let cutting = 0;            // which photo the running cutout belongs to
  let chose = false;          // the user picked the category themselves
  let source = null, preCut = null;   // the full photo; a cutout it arrived with
  let savedId = null;         // set if the user saves before the cutout is done

  /* ---------- pieces of the form ---------- */

  const stage = h('div.edit-stage');
  const status = h('p.edit-status', { 'aria-live': 'polite' });
  const cutToggle = h('button.pill.pill-quiet.pill-small', { type: 'button', hidden: true, onclick: () => {
    d.cutOff = !d.cutOff; paintPhoto();
  } });
  const replace = h('input', { type: 'file', accept: 'image/*', hidden: true,
    onchange: () => { if (replace.files[0]) loadPhoto(replace.files[0]); replace.value = ''; } });

  const category = h('div.segments', { role: 'group', 'aria-label': 'Category' });
  const style = h('div.chips', { role: 'group', 'aria-label': 'Style' });
  const brand = h('input', { id: 'f-brand', type: 'text', value: d.brand || '', autocomplete: 'off',
    autocapitalize: 'words', list: 'brands', placeholder: last.brand || 'Optional', oninput: () => { d.brand = brand.value; paintName(); } });
  const brands = h('datalist', { id: 'brands' },
    [...new Set(state.items.map(i => i.brand).filter(Boolean))].sort().map(b => h('option', { value: b })));

  const chip = h('span.color-dot');
  const color = h('input', { id: 'f-color', type: 'text', autocomplete: 'off', autocapitalize: 'none', spellcheck: false,
    list: 'colors', placeholder: 'navy', oninput: () => { typedColor = true; readTyped(); }, 'aria-describedby': 'f-color-note' });
  const colors = h('datalist', { id: 'colors' }, Color.paletteNames().map(n => h('option', { value: n })));
  const note = h('p.field-note', { id: 'f-color-note' });
  const swatches = h('div.swatches');

  const rotation = h('input', { type: 'checkbox', checked: d.inRotation !== false, onchange: () => { d.inRotation = rotation.checked; } });
  const compose = () => nameFor(Object.assign({}, d, { color: hex }));
  const title = editableName({ get: () => compose(), save: text => {
    d.customName = '';
    if (text !== compose()) d.customName = text;
  } });
  const name = h('h2.edit-name', {}, title);

  const dlg = h('dialog.editor', { 'aria-label': existing ? 'Edit piece' : 'Add a piece' },
    h('form', { method: 'dialog', onsubmit: e => { e.preventDefault(); submit(); } },
      h('header.editor-bar', {},
        h('button.text-button', { type: 'button', onclick: close }, 'Cancel'),
        h('p', {}, existing ? 'Edit' : total > 1 ? `${total - queue.length} of ${total}` : 'New piece'),
        h('button.pill.pill-small', { type: 'submit' }, existing || !queue.length ? 'Save' : 'Save, next')),
      h('div.editor-body', {},
        h('div.editor-photo', {}, stage, status,
          h('div.edit-tools', {}, cutToggle,
            h('button.pill.pill-quiet.pill-small', { type: 'button', onclick: () => replace.click() }, 'Replace photo'), replace)),
        h('div.editor-fields', {},
          name,
          category,
          h('div.field', {}, h('span.field-label', {}, 'Style'), style),
          h('div.field', {}, h('label.field-label', { for: 'f-brand' }, 'Brand'), brand, brands),
          h('div.field', {}, h('label.field-label', { for: 'f-color' }, 'Color'),
            h('div.color-input', {}, chip, color), colors, swatches, note),
          existing ? h('label.switch-row', {}, h('span', {}, 'In rotation',
            h('small', {}, 'Turn off to keep it in your closet but out of outfits.')), rotation) : null,
          existing ? h('button.text-button.danger', { type: 'button', onclick: remove }, 'Delete this piece') : null))));
  /* ---------- painting ---------- */

  let painting = 0;
  async function paintPhoto() {
    const turn = ++painting;
    cutToggle.hidden = !d.cut;
    cutToggle.textContent = d.cutOff ? 'Cut out' : 'Keep background';
    // Keep the photo up until its cutout is drawn, rather than show a gap.
    if (isCut(d) && stage.firstChild) await cutUrl(d).catch(() => {});
    if (turn !== painting) return;
    stage.replaceChildren(d.image ? picture(d) : h('span.edit-blank', {}, 'Reading photo'));
    stage.classList.toggle('is-photo', !!d.image && !isCut(d));
  }

  function setCategory(c) {
    d.category = c;
    d.style = '';
    paintCategory(); paintName(); recut();
  }

  /** Start from what the photo shows, not from whatever was added last. */
  async function guessCategory() {
    if (existing || chose || !d.cut || d.category === 'shoes') return;
    const p = await Cutout.pantsLikelihood(d.cut).catch(() => 0.5);
    const looks = p > 0.8 ? 'pants' : p < 0.05 ? 'shirt' : null;
    if (chose || !looks || looks === d.category) return;
    setCategory(looks);
    status.textContent = `Looks like ${looks === 'pants' ? 'pants' : 'a shirt'}. Change it below if not.`;
  }

  function paintCategory() {
    category.replaceChildren(...CATEGORIES.map(c => h('button', {
      type: 'button', 'aria-pressed': String(d.category === c),
      onclick: () => { chose = true; if (d.category !== c) setCategory(c); }
    }, LABELS[c])));
    style.replaceChildren(...STYLES[d.category].map(s => h('button.chip', {
      type: 'button', 'aria-pressed': String(d.style === s),
      onclick: () => { d.style = d.style === s ? '' : s; paintCategory(); paintName(); }
    }, s)));
  }

  function paintName() { title.refresh(); }

  function colorKnown() {
    const typed = color.value.trim().toLowerCase();
    return !!typed && (!!Color.parse(typed) || !!(detected && typed === detected.name));
  }

  function readTyped() {
    const typed = color.value.trim().toLowerCase();
    // The photo's exact shade beats the textbook value for the same word.
    if (detected && typed === detected.name) hex = detected.hex;
    else hex = Color.parse(typed) || hex;
    const lost = typed && !colorKnown();
    chip.style.setProperty('--swatch', hex);
    chip.classList.toggle('is-unknown', !!lost);
    note.textContent = lost ? `“${color.value.trim()}” isn't a color I know. Try a plain one, like navy or khaki.` : '';
    paintName();
  }

  function setColor(value, fromPhoto) {
    hex = value;
    detected = { hex: value, name: Color.name(value) };
    color.value = detected.name;
    if (!fromPhoto) typedColor = true;
    readTyped();
  }

  function paintSwatches(palette) {
    swatches.replaceChildren(...palette.map(c => h('button.swatch', {
      type: 'button', 'aria-label': Color.name(c), style: { '--swatch': c }, onclick: () => setColor(c, false)
    })));
  }

  /* ---------- photo ---------- */

  async function loadPhoto(f) {
    const turn = ++cutting;
    status.textContent = '';
    let photo;
    try {
      photo = await readPhoto(f);
    } catch (err) {
      toast('That photo could not be opened.');
      if (!d.image) close();
      return;
    }
    if (turn !== cutting) return;
    Object.assign(d, { image: photo.blob, cut: photo.cut, cutOff: false, cutTried: false, smooth: null });
    source = photo.canvas; preCut = photo.cut;
    paintPhoto();

    if (!d.cut) {
      status.textContent = 'Removing the background';
      stage.classList.add('is-working');
      try {
        const cut = await Cutout.make(photo.canvas, photo.canvas.width, photo.canvas.height, d.category);
        if (savedId && turn === cutting) { updatePhoto(savedId, cut ? { cut } : { cutTried: true }); return; }
        if (turn !== cutting || !dlg.isConnected) return;
        d.cut = cut;
        d.cutTried = !cut;
        status.textContent = cut ? '' : 'Nothing stood out from the background, so the photo stays as it is. A plain wall helps.';
      } catch (err) {
        console.error(err);
        if (turn === cutting) status.textContent = 'The background could not be removed right now. You can still save, and cut it out later from your closet.';
      }
      stage.classList.remove('is-working');
      paintPhoto();
    }

    await guessCategory();
    const palette = await readColors(photo.canvas, d.cut);
    if (turn !== cutting) return;
    if (!typedColor) setColor(palette[0], true);
    paintSwatches(palette);
  }

  /** Collars are cleaned up on shirts only, so a new category means a re-trim. */
  async function recut() {
    const turn = cutting;
    if (!source || !d.cut || d.cut === preCut) return;
    const cut = await Cutout.make(source, source.width, source.height, d.category).catch(() => null);
    if (cut && turn === cutting && !savedId) { d.cut = cut; paintPhoto(); }
  }

  /* ---------- finishing ---------- */

  function submit() {
    if (!d.image && !existing) return toast('Still reading the photo. One moment.');
    if (!color.value.trim() && !typedColor && d.image) {
      // Saved before the color was read: use the plain photo's.
      return readColors_then_submit();
    }
    if (!colorKnown()) {
      color.focus();
      return toast(color.value.trim() ? 'Pick a color I know, like navy or khaki.' : 'Add a color so I can match it.');
    }
    const item = Object.assign({}, existing, {
      name: compose(), customName: d.customName || '', category: d.category, style: d.style || '', brand: (d.brand || '').trim(),
      color: hex, inRotation: d.inRotation !== false, image: d.image,
      cut: d.cut || null, cutOff: !!d.cutOff, cutTried: !!d.cutTried,
      smooth: d.smooth === undefined ? null : d.smooth,
      typeOk: chose ? d.category : d.typeOk || null
    });
    const saved = saveItem(item);
    savedId = saved.id;
    last = { category: d.category, brand: item.brand };
    finish();
    toast(existing ? 'Saved.' : `${saved.name} is in your closet.`);
    if (queue.length) openEditor({ file: queue.shift() }); else total = 0;
  }

  async function readColors_then_submit() {
    const img = await Cutout.loadImage(URL.createObjectURL(d.image));
    const palette = await readColors(img, null).catch(() => ['#8b8b8f']);
    setColor(palette[0], true);
    submit();
  }

  function finish() { dlg.close(); dlg.remove(); }

  async function close() {
    if (!existing && queue.length) {
      const stop = await ask({ title: 'Stop adding clothes?', body: `This photo and ${queue.length} more won't be saved.`, yes: 'Stop', no: 'Keep going' });
      if (!stop) return;
    }
    queue = []; total = 0; cutting++;
    finish();
  }

  async function remove() {
    const ok = await ask({ title: `Delete ${existing.name}?`, body: 'Outfits you already wore stay in your history. This cannot be undone.', yes: 'Delete', danger: true });
    if (!ok) return;
    finish();
    removeItem(existing);
    toast('Deleted.');
  }

  /* ---------- go ---------- */

  dlg.addEventListener('cancel', e => { e.preventDefault(); close(); });
  paintCategory();
  paintPhoto();
  if (existing) { setColor(d.color, true); } else readTyped();
  document.body.append(dlg);
  dlg.showModal();
  dlg.focus();
  if (file) loadPhoto(file);
}
