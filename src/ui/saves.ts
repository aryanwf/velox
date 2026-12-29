import type { KeptSave, SaveSummary } from '../core/ui';
import type { Control } from './controls';
import { h } from './dom';
import { thousands } from './format';
import { item, type MenuHost } from './screens';

const contents = ({ credits, reputation, cars }: SaveSummary): string =>
  `${thousands(credits)} cr, ${thousands(reputation)} reputation, ${cars.length === 1 ? 'one car' : `${cars.length} cars`}: ${cars.join(', ')}.`;

const dated = ({ saved }: SaveSummary): string => (saved === null ? '' : `Saved on ${new Date(saved).toLocaleString('en-GB', { dateStyle: 'long', timeStyle: 'short' })}. `);

const KEPT: Record<KeptSave['kind'], string> = {
  newer: 'From a newer version of Velox, which can load the file.',
  loadable: 'A saved game that was put aside. Load from file brings it back.',
  unreadable: 'It could not be read. The file holds it as it was.',
};

/** Saving to a file, loading from one, and the way back. Null without a game that can do it. */
export function savePage(host: MenuHost): Control | null {
  const { exportSave, inspectSave, importSave, inspectBackup, restoreBackup, keptSaves } = host.actions;
  if (!exportSave || !inspectSave || !importSave || !inspectBackup || !restoreBackup) return null;
  const said = h('p', { class: 'help', role: 'status' });
  const question = h('div', { class: 'page', hidden: '' });

  function download(text: string, name: string): void {
    const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    h('a', { href: url, download: name }).click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
    close();
    said.textContent = 'The file is with your downloads.';
  }
  const save = item('Save to file', () => download(exportSave(), `velox-${new Date().toLocaleDateString('sv-SE')}.json`), 'Career, best times, ghosts and settings.');
  /** One line for each saved game that was put aside. */
  const kept = h('div', { class: 'page' });

  const input = h('input', { type: 'file', accept: '.json,application/json', hidden: '' });
  const load = item('Load from file', () => {
    // Otherwise choosing the same file again would go unnoticed.
    input.value = '';
    input.click();
  }, 'Shows what is in it before anything changes.');
  const back = item('Restore the backup', () => {
    const found = inspectBackup();
    if (found) ask('The backup', found, back, restoreBackup);
  });
  const note = h('small');
  back.append(note);

  /** Shows what was found, and replaces the present save only after a second choice. */
  function ask(name: string, found: SaveSummary, from: HTMLElement, run: () => boolean): void {
    said.textContent = '';
    const keep = item('Keep the present save', () => {
      close();
      from.focus();
    });
    question.replaceChildren(
      h('p', { class: 'help' }, `${name}: ${dated(found)}${contents(found)}`),
      keep,
      item('Replace the present save', () => {
        if (run()) location.reload();
        else {
          close();
          said.textContent = 'The browser refused to store it. Nothing has changed.';
          from.focus();
        }
      }, 'The present one is kept as a backup. The game reloads, and a race in progress is lost.'),
    );
    question.hidden = false;
    keep.focus();
  }
  function close(): void {
    question.hidden = true;
    question.replaceChildren();
    said.textContent = '';
  }

  input.addEventListener('change', async () => {
    const file = input.files?.[0];
    if (!file) return;
    const text = await file.text().catch(() => '');
    const found = inspectSave(text);
    if (typeof found === 'string') {
      close();
      said.textContent = found;
    } else ask(file.name, found, load, () => importSave(text));
  });

  return {
    el: h('div', { class: 'page saves' }, save, load, input, back, kept, said, question),
    refresh() {
      close();
      const found = inspectBackup();
      back.hidden = found === null;
      note.textContent = found ? `${dated(found)}${contents(found)}` : '';
      kept.replaceChildren(...(keptSaves?.() ?? []).map(({ kind, file }, i) => {
        const number = i === 0 ? '' : ` ${i + 1}`;
        return item(`Download kept save${number}`, () => download(file, `velox-kept-save${number.replace(' ', '-')}.json`), KEPT[kind]);
      }));
    },
  };
}
