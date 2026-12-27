import { h } from './dom';

/** A button of the slim bar, with the key that does the same in front. */
export function keyButton(text: string, key: () => string, run: () => void) {
  const cap = h('kbd');
  const label = document.createTextNode(text);
  const el = h('button', { type: 'button', class: 'bar-button' }, cap, label);
  el.addEventListener('click', run);
  return {
    el,
    say: (words: string) => (label.data = words),
    /** After a change of keys or of the device in use. */
    rename() {
      cap.textContent = key();
      cap.hidden = cap.textContent === '';
    },
  };
}
