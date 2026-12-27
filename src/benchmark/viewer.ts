/** The pictures of a comparison, to be judged by eye: the same view with and without an option, flicked in place. */
import { h } from '../ui/dom';

export interface PictureSet {
  readonly name: string;
  /** By variant, today's first. */
  readonly pictures: ReadonlyMap<string, Blob>;
}

export interface Viewer {
  readonly element: HTMLElement;
  readonly shown: boolean;
  open(): void;
  close(): void;
  /** True when the key was one of the viewer's. */
  key(code: string): boolean;
  /** The same for a button of a standard gamepad. */
  pad(button: number): void;
}

const button = (label: string, run: () => void) => {
  const el = h('button', { type: 'button' }, label);
  el.addEventListener('click', run);
  return el;
};

/** Share of the window that a key moves by at actual size. */
const PAN = 0.25;

export function pictureViewer(sets: readonly PictureSet[], closed: () => void): Viewer {
  const names = [...new Set(sets.flatMap((set) => [...set.pictures.keys()]))];
  let set = 0;
  let variant = 0;
  /** What Space goes to from today's picture. */
  let other = Math.min(1, names.length - 1);
  let actual = false;
  const images = new Map<string, HTMLImageElement>();

  const stage = h('div', { class: 'stage', tabindex: '-1' });
  const label = h('p', { class: 'showing', role: 'status' });
  const views = sets.map(({ name }, i) => button(`${i + 1} ${name}`, () => show(i, variant)));
  const variants = names.map((name, i) => button(name, () => show(set, i)));
  const size = button('Actual pixels (Z)', () => zoom(!actual));

  const current = () => images.get(names[variant]!);
  const centre = () => stage.scrollTo((stage.scrollWidth - stage.clientWidth) / 2, (stage.scrollHeight - stage.clientHeight) / 2);
  const fit = (image: HTMLImageElement) => {
    // One pixel of the picture on one pixel of the screen.
    image.style.width = actual && image.naturalWidth ? `${image.naturalWidth / window.devicePixelRatio}px` : '';
  };

  function zoom(on: boolean): void {
    actual = on;
    stage.toggleAttribute('data-actual', on);
    size.setAttribute('aria-pressed', String(on));
    images.forEach(fit);
    if (on) centre();
    stage.focus({ preventScroll: true });
  }

  function show(nextSet: number, nextVariant: number): void {
    const { scrollLeft, scrollTop } = stage;
    const changed = nextSet !== set || images.size === 0;
    set = nextSet;
    variant = nextVariant;
    if (variant > 0) other = variant;
    if (changed) {
      images.forEach((image) => URL.revokeObjectURL(image.src));
      images.clear();
      for (const [name, blob] of sets[set]!.pictures) {
        const image = h('img', { alt: `${sets[set]!.name}, ${name}`, draggable: 'false' });
        image.addEventListener('load', () => fit(image));
        image.src = URL.createObjectURL(blob);
        images.set(name, image);
      }
      stage.replaceChildren(...images.values());
    }
    // All lie on top of each other, so that changing over moves nothing.
    const shownImage = current();
    images.forEach((image) => image.toggleAttribute('data-shown', image === shownImage));
    stage.scrollTo(scrollLeft, scrollTop);
    label.textContent = `${sets[set]!.name}: ${names[variant]}${shownImage ? '' : ' (no picture)'}`;
    views.forEach((view, i) => view.setAttribute('aria-pressed', String(i === set)));
    variants.forEach((one, i) => one.setAttribute('aria-pressed', String(i === variant)));
    stage.focus({ preventScroll: true });
  }

  const step = (by: number) => show(set, (variant + by + names.length) % names.length);
  const flip = () => show(set, variant === 0 ? other : 0);
  const pan = (x: number, y: number) => stage.scrollBy(x * stage.clientWidth * PAN, y * stage.clientHeight * PAN);

  const element = h('div', { class: 'benchmark-viewer', role: 'dialog', 'aria-label': 'Compare pictures', hidden: '' },
    h('header', {},
      h('nav', {}, ...views),
      h('nav', {}, ...variants),
      h('nav', {}, size, button('Close (Esc)', () => close())),
    ),
    label,
    h('p', {}, '← → next variant, Space today and back, 1 to 3 the view, Z actual pixels, W A S D or the wheel to move. probe2 cannot be judged from a still: try it in a race, with ', h('span', {}, '?trial=probe2'), ' in the address.'),
    stage,
  );
  // A click on the picture goes to actual pixels at that place.
  stage.addEventListener('click', (e) => {
    const image = current();
    if (!image) return;
    if (actual) return zoom(false);
    const box = image.getBoundingClientRect();
    const scale = Math.min(box.width / image.naturalWidth, box.height / image.naturalHeight);
    const x = (e.clientX - box.left - (box.width - image.naturalWidth * scale) / 2) / (image.naturalWidth * scale);
    const y = (e.clientY - box.top - (box.height - image.naturalHeight * scale) / 2) / (image.naturalHeight * scale);
    zoom(true);
    stage.scrollTo(x * stage.scrollWidth - stage.clientWidth / 2, y * stage.scrollHeight - stage.clientHeight / 2);
  });

  function close(): void {
    element.hidden = true;
    closed();
  }

  return {
    element,
    get shown() {
      return !element.hidden;
    },
    open() {
      element.hidden = false;
      show(set, variant);
    },
    close,
    key(code) {
      const view = /^(?:Digit|Numpad)([1-9])$/.exec(code);
      if (view && Number(view[1]) <= sets.length) show(Number(view[1]) - 1, variant);
      else if (code === 'ArrowLeft' || code === 'ArrowRight') step(code === 'ArrowLeft' ? -1 : 1);
      else if (code === 'Space' || code === 'ArrowUp' || code === 'ArrowDown') flip();
      else if (code === 'KeyZ') zoom(!actual);
      else if (code === 'KeyA' || code === 'KeyD') pan(code === 'KeyA' ? -1 : 1, 0);
      else if (code === 'KeyW' || code === 'KeyS') pan(0, code === 'KeyW' ? -1 : 1);
      else return false;
      return true;
    },
    pad(pressed) {
      if (pressed === 1) close();
      else if (pressed === 14 || pressed === 15) step(pressed === 14 ? -1 : 1);
      else if (pressed === 0) flip();
      else if (pressed === 4 || pressed === 5) show((set + (pressed === 4 ? sets.length - 1 : 1)) % sets.length, variant);
      else if (pressed === 3) zoom(!actual);
    },
  };
}
