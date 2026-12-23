/* history.js: what you wore, and what is still waiting. */
import { $, h, icon } from './dom.js?v=3';
import { state, wornOutfits, piecesOf } from './state.js?v=3';
import { picture, isCut } from './photo.js?v=3';
import { openViewer } from './viewer.js?v=3';

let limit = 20;

export function renderHistory() {
  const root = $('#history');
  const worn = wornOutfits().sort((a, b) => b.date.localeCompare(a.date));
  const active = state.items.filter(i => i.inRotation !== false);
  const unworn = active.filter(i => !i.wearCount);

  const thumb = item => {
    const b = h('button.thumb', { type: 'button', class: isCut(item) ? '' : 'is-photo', 'aria-label': item.name,
      onclick: () => openViewer(item.id, b.querySelector('.pic')) }, picture(item));
    return b;
  };

  const lead = !active.length ? 'Nothing in your closet yet.'
    : !unworn.length ? 'You have worn everything in your closet at least once.'
    : `You have worn ${active.length - unworn.length} of the ${active.length} pieces in your closet.`;

  root.replaceChildren(
    h('header.screen-head', {}, h('h1.words', {}, 'History'), h('p.sub', {}, lead)),
    unworn.length && worn.length ? h('section.shelf-section', {},
      h('h2', {}, 'Still waiting for a turn'),
      h('div.shelf', {}, unworn.map(thumb))) : '',
    worn.length ? h('ol.log', {}, worn.slice(0, limit).map(o => {
      const pieces = piecesOf(o);
      return h('li', {},
        h('p.log-date', {}, new Intl.DateTimeFormat(undefined, { weekday: 'long', month: 'short', day: 'numeric' }).format(Outfit.fromKey(o.date))),
        pieces.length ? h('div.log-pieces', {}, pieces.map(thumb)) : h('p.quiet', {}, 'These pieces are no longer in your closet.'));
    })) : h('div.empty', {}, h('h1', {}, 'No outfits logged yet'),
      h('p', {}, 'Tap “Wear this” on an outfit and it shows up here.'), h('a.pill', { href: '#week' }, 'See this week')),
    worn.length > limit ? h('button.text-button.more', { type: 'button', onclick: () => { limit += 20; renderHistory(); } }, 'Show more') : '');
}
