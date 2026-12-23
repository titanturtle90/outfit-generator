/* rename.js: a name you tap to type over. */
import { h, icon } from './dom.js?v=5';

export const isRenaming = root => {
  const el = document.activeElement;
  return !!el && el.classList.contains('name-input') && root.contains(el);
};

/**
 * Shows `get()` as a button; tapping swaps it for a text box in the same spot.
 * Enter or tapping elsewhere saves, Escape puts it back. Clearing the box asks
 * for the automatic name again, so `save('')` is a real answer, not a mistake.
 */
export function editableName({ get, save }) {
  const el = h('span.name');

  function show() {
    const text = get();
    el.replaceChildren(h('button.name-button', { type: 'button', 'aria-label': `Rename ${text}`, onclick: edit },
      h('span', {}, text), icon('pencil')));
  }

  function edit() {
    const before = get();
    let done = false;
    const input = h('input.name-input', { type: 'text', value: before, maxLength: 60, 'aria-label': 'Name',
      autocomplete: 'off', autocapitalize: 'words', enterkeyhint: 'done', placeholder: 'Automatic name' });
    // iPhones keep the text box focused when you tap a button, so notice taps
    // elsewhere directly instead of relying on it losing focus.
    const outside = e => { if (e.target !== input) finish(true); };
    function finish(keep) {
      if (done) return;
      done = true;
      document.removeEventListener('pointerdown', outside, true);
      const typed = input.value.replace(/\s+/g, ' ').trim();
      if (keep && typed !== before) save(typed);
      show();
    }
    input.addEventListener('blur', () => finish(true));
    input.addEventListener('keydown', e => {
      if (e.key !== 'Enter' && e.key !== 'Escape') return;
      if (e.isComposing) return;
      e.preventDefault();       // neither submit the form nor close the dialog
      e.stopPropagation();
      finish(e.key === 'Enter');
    });
    document.addEventListener('pointerdown', outside, true);
    el.replaceChildren(input);
    input.focus();
    input.select();
  }

  el.refresh = () => { if (!isRenaming(el)) show(); };
  show();
  return el;
}
