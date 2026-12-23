/* viewer.js: one garment, as large as the screen allows. */
import { h, icon, ago, plural } from './dom.js?v=5';
import { byId, updatePhoto, saveItem, renameItem, changed } from './state.js?v=5';
import { picture, isCut, canSmooth } from './photo.js?v=5';
import { openEditor } from './editor.js?v=5';
import { editableName } from './rename.js?v=5';

export function openViewer(id, from) {
  const item = () => byId(id);
  if (!item()) return;
  const stage = h('div.viewer-stage');
  const info = h('div.viewer-info');
  const dlg = h('dialog.viewer', { 'aria-label': item().name },
    h('button.icon-button.round.viewer-close', { type: 'button', 'aria-label': 'Close', onclick: () => dlg.close() }, icon('close')),
    stage, info);

  function paint() {
    const it = item();
    stage.replaceChildren(picture(it));
    stage.classList.toggle('is-photo', !isCut(it));
    const facts = [
      it.wearCount ? `Worn ${plural(it.wearCount, 'time')}` : 'Never worn',
      it.lastWorn ? `last ${ago(it.lastWorn)}` : null
    ].filter(Boolean).join(', ');
    info.replaceChildren(
      h('div', {},
        h('h2', {}, editableName({ get: () => item().name, save: text => { renameItem(id, text); changed(); } })),
        h('p.quiet', {}, facts + (it.inRotation === false ? '. Benched, so it stays out of outfits' : '') + '.')),
      h('div.viewer-actions', {},
        it.cut && it.image ? h('button.pill.pill-quiet', { type: 'button', onclick: () => {
          updatePhoto(id, { cutOff: !it.cutOff }); paint();
        } }, it.cutOff ? 'Show cutout' : 'Show photo') : null,
        canSmooth(it) ? h('button.pill.pill-quiet', { type: 'button', onclick: () => {
          updatePhoto(id, { smooth: !it.smooth }); paint();
        } }, it.smooth ? 'Show wrinkles' : 'Smooth wrinkles') : null,
        h('button.pill.pill-quiet', { type: 'button', onclick: () => {
          saveItem(Object.assign({}, it, { inRotation: it.inRotation === false })); paint();
        } }, it.inRotation === false ? 'Put back in rotation' : 'Bench'),
        h('button.pill', { type: 'button', onclick: () => { dlg.close(); openEditor({ id }); } }, 'Edit')));
  }

  paint();
  dlg.addEventListener('close', () => dlg.remove());
  document.body.append(dlg);

  // Grow the garment out of the spot that was tapped, where supported.
  const target = stage.querySelector('.pic');
  if (from && target && document.startViewTransition && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    from.style.viewTransitionName = 'garment';
    const move = document.startViewTransition(() => {
      from.style.viewTransitionName = '';
      target.style.viewTransitionName = 'garment';
      dlg.showModal();
    });
    move.finished.finally(() => { target.style.viewTransitionName = ''; });
  } else {
    dlg.showModal();
  }
}
