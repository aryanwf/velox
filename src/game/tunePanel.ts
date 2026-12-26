import { TUNING, TUNING_DEFAULTS, TUNING_RANGES, type TuningKey } from './tuning';

const STORE = 'nsr-tuning';
const CSS = `
.nsr-tune { position: fixed; right: 8px; top: 8px; width: 290px; max-height: calc(100vh - 16px); overflow: auto; z-index: 20;
  padding: 8px 10px; background: #0b1013e6; color: #dfe7ea; font: 12px/1.35 system-ui, sans-serif; border-radius: 6px; text-shadow: none; }
.nsr-tune label { display: grid; grid-template-columns: 1fr auto; margin: 4px 0; }
.nsr-tune input { grid-column: 1 / 3; width: 100%; height: 14px; margin: 0; }
.nsr-tune .changed { color: #ffd21f; }
.nsr-tune button { font: inherit; margin-right: 6px; }
.nsr-tune pre { margin: 6px 0; font: 11px/1.35 ui-monospace, monospace; white-space: pre-wrap; }
`;

/** ?tune=1: sliders for TUNING, kept in this browser. Returns a function that shows live readings. */
export function createTunePanel(readings: () => string): () => void {
  const keys = Object.keys(TUNING_RANGES) as TuningKey[];
  try {
    const saved = JSON.parse(localStorage.getItem(STORE) ?? '{}') as Partial<Record<TuningKey, unknown>>;
    for (const key of keys) if (Number.isFinite(saved[key])) TUNING[key] = Math.min(TUNING_RANGES[key][2], Math.max(TUNING_RANGES[key][1], saved[key] as number));
  } catch {
    localStorage.removeItem(STORE);
  }

  const style = document.createElement('style');
  style.textContent = CSS;
  const panel = document.createElement('div');
  panel.className = 'nsr-tune';
  // Arrow keys must keep driving, not move the slider that was used last.
  panel.addEventListener('change', () => (document.activeElement as HTMLElement | null)?.blur());

  const shown = document.createElement('pre');
  const buttons = document.createElement('div');
  const button = (text: string, run: () => void) => {
    const el = document.createElement('button');
    el.textContent = text;
    el.addEventListener('click', () => {
      run();
      el.blur();
    });
    buttons.append(el);
  };
  const refreshers: (() => void)[] = [];
  const changed = () => Object.fromEntries(keys.filter((k) => TUNING[k] !== TUNING_DEFAULTS[k]).map((k) => [k, TUNING[k]]));
  button('Reset all', () => {
    Object.assign(TUNING, TUNING_DEFAULTS);
    localStorage.removeItem(STORE);
    refreshers.forEach((refresh) => refresh());
  });
  button('Copy changes', () => void navigator.clipboard.writeText(JSON.stringify(changed(), null, 2)));
  panel.append(shown, buttons);

  for (const key of keys) {
    const [label, min, max] = TUNING_RANGES[key];
    const row = document.createElement('label');
    const name = document.createElement('span');
    const value = document.createElement('span');
    const slider = document.createElement('input');
    name.textContent = label;
    Object.assign(slider, { type: 'range', min: String(min), max: String(max), step: String((max - min) / 200) });
    const refresh = () => {
      slider.value = String(TUNING[key]);
      value.textContent = String(Number(TUNING[key].toPrecision(3)));
      value.className = TUNING[key] === TUNING_DEFAULTS[key] ? '' : 'changed';
    };
    slider.addEventListener('input', () => {
      TUNING[key] = Number(slider.value);
      localStorage.setItem(STORE, JSON.stringify(changed()));
      refresh();
    });
    row.append(name, value, slider);
    panel.append(row);
    refreshers.push(refresh);
    refresh();
  }
  document.head.append(style);
  document.body.append(panel);
  return () => {
    shown.textContent = readings();
  };
}