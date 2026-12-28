import { MAX_PLAYERS } from '../core/online';
import type { HudMode } from '../core/params';
import type { Preferences } from '../core/preferences';
import type { GameContext, SimState } from '../core/types';
import type { SessionView, TyreView } from '../core/ui';
import { Digits, Flag, h, Reading, Ticks } from './dom';
import { clock, delta, lapTime, longDistance, speedUnit, speedValue, thousands } from './format';
import { keyLabel, padLabel, VIEW_NAMES } from './labels';
import { Stuck } from './stuck';
import { TrackMap } from './trackMap';
import './hud.css';

/** Steps of the line that shows the engine speed. */
const REV_STEPS = 100;
/** How long a split stays up. */
const SPLIT_SECONDS = 4;
/** By DriftView.grade. */
const DRIFT_WORDS = ['Drift', 'Good', 'Great', 'Superb'] as const;

export interface Hud {
  /** `onPad` tells which device to name in prompts. */
  update(sim: SimState, session: SessionView | null, visible: boolean, onPad: boolean): void;
  /** After a change of units or keys. */
  relabel(): void;
}

const hide = (el: HTMLElement) => new Flag(el, 'hidden');

/** A lamp for one driving aid: faint while it is only switched on, lit while it is working. */
function lamp(label: string): { el: HTMLElement; set(state: boolean | null): void } {
  const el = h('span', { class: 'lamp' }, label);
  const working = new Flag(el, 'data-on');
  const off = hide(el);
  return {
    el,
    set(state) {
      off.set(state === null);
      working.set(state === true);
    },
  };
}

/** One tyre: the fill is what is left of it, the colour its temperature. */
class Tyre {
  readonly el = h('i', { class: 'tyre' });
  private readonly cold = new Flag(this.el, 'data-cold');
  private readonly hot = new Flag(this.el, 'data-hot');
  private left = -1;

  set({ temperature, ideal, wear }: TyreView): void {
    this.cold.set(temperature < ideal[0]);
    this.hot.set(temperature > ideal[1]);
    const left = Math.round((1 - wear) * 20);
    if (left === this.left) return;
    this.left = left;
    this.el.style.setProperty('--left', String(left / 20));
  }
}

export function createHud(root: HTMLElement, ctx: GameContext, preferences: Preferences, mode: HudMode, calm: () => boolean): Hud {
  const hud = h('div', { class: 'hud', 'aria-hidden': 'true' });
  if (mode === 'speed') hud.toggleAttribute('data-only-speed', true);

  /* Lower right: engine speed, gear, road speed, aids, on one plate */
  const revLine = h('div', { class: 'revs' }, h('i'));
  const speed = new Digits(3);
  const unit = h('div', { class: 'unit' });
  const gear = new Reading((n) => (n < 0 ? 'R' : n === 0 ? 'N' : String(n)));
  const gearBox = h('div', { class: 'gear' }, gear.node);
  const abs = lamp('ABS');
  const traction = lamp('TC');
  const stability = lamp('SC');
  const lampRow = h('div', { class: 'lamps' }, abs.el, traction.el, stability.el);
  const speedRow = h('div', { class: 'row' }, gearBox, h('div', { class: 'value' }, speed.el), unit);
  const speedBlock = h('div', { class: 'hud-speed' }, revLine, speedRow, lampRow);
  const shift = new Flag(speedBlock, 'data-shift');
  let revs = -1;
  let redline = -1;

  /* Upper left: position */
  const place = new Reading();
  const placeOf = new Reading((n) => `/${n}`);
  const lap = new Reading();
  const laps = new Reading((n) => `/${n}`);
  const ahead = new Reading((tenths) => (tenths / 10).toFixed(1));
  const behind = new Reading((tenths) => (tenths / 10).toFixed(1));
  const placeRow = h('div', {}, h('span', { class: 'big' }, place.node), h('span', { class: 'of' }, placeOf.node));
  const lapRow = h('div', { class: 'lap' }, 'Lap ', lap.node, laps.node);
  const aheadRow = h('div', { class: 'gap' }, h('span', {}, 'Ahead'), h('b', {}, ahead.node));
  const behindRow = h('div', { class: 'gap' }, h('span', {}, 'Behind'), h('b', {}, behind.node));
  /* Online: everybody by name. Made once, one line per seat. */
  const runners = Array.from({ length: MAX_PLAYERS }, () => {
    const name = document.createTextNode('');
    const el = h('li', {}, name);
    return { name, el, off: hide(el), you: new Flag(el, 'data-you'), gone: new Flag(el, 'data-gone'), over: new Flag(el, 'data-over') };
  });
  const runnerList = h('ol', { class: 'runners' }, ...runners.map((r) => r.el));
  const placeBlock = h('div', { class: 'hud-place' }, placeRow, lapRow, aheadRow, behindRow, runnerList);

  /* Top: time */
  const time = new Digits(7, (tenths) => clock(tenths / 10));
  const timeRow = h('div', { class: 'time' }, time.el);
  const split = h('div', { class: 'split' });
  /* Against the ghost, in tenths: any finer and it could not be read at speed. */
  const ghost = new Reading((tenths) => delta(tenths / 10, 1));
  const ghostRow = h('div', { class: 'split' }, 'Ghost', h('b', {}, ghost.node));
  const ghostTone = new Flag(ghostRow.lastElementChild as HTMLElement, 'data-slower');
  const clockBlock = h('div', { class: 'hud-clock' }, timeRow, split, ghostRow);
  const urgent = new Flag(timeRow, 'data-urgent');

  /* Upper right: score, or best and last lap */
  const points = new Digits(11, thousands);
  const pointsRow = h('div', {}, h('div', { class: 'label' }, 'Score'), h('div', { class: 'points' }, points.el));
  const best = new Reading((ms) => lapTime(ms / 1000));
  const last = new Reading((ms) => lapTime(ms / 1000));
  const bestRow = h('div', { class: 'lap-time' }, 'Best ', h('b', {}, best.node));
  const lastRow = h('div', { class: 'lap-time' }, 'Last ', h('b', {}, last.node));
  const distance = new Reading((hundreds) => longDistance(hundreds * 100, preferences.units));
  const goal = new Reading((metres) => (metres > 0 ? ` of ${longDistance(metres, preferences.units)}` : ''));
  const distanceRow = h('div', { class: 'distance' }, distance.node, goal.node);
  const camera = new Reading((hundreds) => longDistance(hundreds * 100, preferences.units));
  const cameraRow = h('div', { class: 'distance' }, 'Next camera ', h('b', {}, camera.node));
  const combo = new Reading((n) => (n > 0 ? `x${n}` : ''));
  const comboLeft = new Ticks(12);
  const comboRow = h('div', { class: 'combo' }, comboLeft.el, h('span', { class: 'times' }, combo.node));
  const open = new Digits(9, thousands);
  const multiplier = new Reading((n) => `x${n}`);
  const bankTicks = new Ticks(12);
  const word = new Reading((n) => (n < 0 ? 'Close!' : DRIFT_WORDS[n]!));
  const driftRow = h('div', { class: 'drift' }, h('div', { class: 'open' }, open.el, h('span', { class: 'times' }, multiplier.node)), bankTicks.el, h('div', { class: 'word' }, word.node));
  const noDrift = new Flag(driftRow, 'data-off');
  const closeWord = new Flag(driftRow, 'data-close');
  const scoreBlock = h('div', { class: 'hud-score' }, pointsRow, driftRow, bestRow, lastRow, distanceRow, cameraRow, comboRow);
  const noCombo = new Flag(comboRow, 'data-off');

  /* Lower left: police, map, tyres, damage */
  const heatTicks = new Ticks(5);
  const heatRow = h('div', { class: 'meter hud-heat' }, 'Police', heatTicks.el);
  const bustTicks = new Ticks(12);
  const bustRow = h('div', { class: 'hud-bust' }, 'Drive or be arrested', bustTicks.el);
  const map = new TrackMap();
  const mapBox = h('div', { class: 'map' }, map.el);
  const tyres = [new Tyre(), new Tyre(), new Tyre(), new Tyre()];
  const tyreState = new Reading((sliding) => (sliding ? 'Sliding' : 'Tyres'));
  const tyreLabel = h('span', { class: 'tyre-state' }, tyreState.node);
  const sliding = new Flag(tyreLabel, 'data-sliding');
  const tyreRow = h('div', { class: 'meter' }, tyreLabel, h('div', { class: 'tyres' }, ...tyres.map((t) => t.el)));
  const damageTicks = new Ticks(17);
  const damageRow = h('div', { class: 'meter damage' }, 'Damage', damageTicks.el);
  const stateBlock = h('div', { class: 'hud-state' }, heatRow, mapBox, h('div', { class: 'body' }, damageRow, tyreRow));
  const bad = new Flag(damageRow, 'data-bad');

  /* Middle: only for a moment, or when something is wrong */
  const call = h('div', { class: 'hud-call' });
  const lostCall = new Flag(call, 'data-bad');
  const big = h('div', { class: 'hud-big' });
  const promptKey = h('kbd');
  const promptText = document.createTextNode('');
  const prompt = h('div', { class: 'hud-prompt' }, promptKey, promptText);
  const stuck = new Stuck();

  hud.append(speedBlock, placeBlock, clockBlock, scoreBlock, stateBlock, call, big, prompt, bustRow);
  root.append(hud);

  const hidden = {
    revs: hide(revLine), gear: hide(gearBox), lamps: hide(lampRow),
    runners: hide(runnerList), place: hide(placeBlock), placeRow: hide(placeRow), lapRow: hide(lapRow), ahead: hide(aheadRow), behind: hide(behindRow),
    clock: hide(clockBlock), split: hide(split), ghost: hide(ghostRow), distance: hide(distanceRow), camera: hide(cameraRow),
    score: hide(pointsRow), combo: hide(comboRow), best: hide(bestRow), last: hide(lastRow), drift: hide(driftRow),
    map: hide(mapBox), tyres: hide(tyreRow), damage: hide(damageRow), heat: hide(heatRow), state: hide(stateBlock),
    big: hide(big), prompt: hide(prompt), bust: hide(bustRow),
  };
  const away = new Flag(hud, 'data-away');

  let shown = false;
  let scored = false;
  let lapSeen = 0;
  let splitSeen = -1;
  let splitUntil = 0;
  /** Where the next speed camera stands, and how many are behind the player. */
  let cameraAt = 0;
  let camerasPassed = 0;
  let bigText = '';
  let goUntil = 0;
  let shownPrompt = '';
  let viewSeen = preferences.cameraView;
  /** Drift combos banked and lost when last looked at; -1 outside a drift run. */
  let bankedSeen = -1;
  let lostSeen = -1;

  const setBig = (text: string) => {
    if (text === bigText) return;
    bigText = text;
    big.textContent = text;
    if (text && !calm()) big.animate([{ transform: 'scale(1.25)', opacity: 0.4 }, { transform: 'none', opacity: 1 }], { duration: 160, easing: 'ease-out' });
  };

  const announce = (title: string, detail = '', bad = false) => {
    lostCall.set(bad);
    call.replaceChildren(title, ...(detail ? [h('span', {}, detail)] : []));
    call.animate(
      calm()
        ? { opacity: [1, 1, 0] }
        : [
            { opacity: 0, transform: 'scale(1.18)' },
            { opacity: 1, transform: 'none', offset: 0.1, easing: 'ease-out' },
            { opacity: 1, transform: 'none', offset: 0.8 },
            { opacity: 0, transform: 'none' },
          ],
      1400,
    );
  };

  const relabel = () => {
    unit.textContent = speedUnit(preferences.units);
    speed.forget();
    distance.forget();
    goal.forget();
    camera.forget();
    shownPrompt = '';
  };
  relabel();

  if (mode === 'full') {
    ctx.bus.on('game:nearMiss', ({ gap }) => {
      if (shown && scored) announce('Near miss', `${Math.max(0, gap).toFixed(1)} m`);
    });
    ctx.bus.on('game:crash', ({ impact }) => {
      if (!shown || calm()) return;
      const kick = Math.min(1, impact / 20) * 0.8;
      const at = (x: number, y: number) => ({ transform: `translate(${x * kick}vh, ${y * kick}vh)` });
      speedBlock.animate([at(0, 0), at(-1, 0.8), at(0.8, -0.5), at(-0.4, 0.2), at(0, 0)], 320);
    });
  }

  function engine(session: SessionView | null): void {
    const dash = session?.dashboard;
    hidden.revs.set(!dash);
    hidden.gear.set(!dash);
    hidden.lamps.set(!dash);
    if (!dash) return;
    const lit = Math.round((Math.min(dash.rpm, dash.maxRpm) / dash.maxRpm) * REV_STEPS);
    if (lit !== revs) {
      revs = lit;
      revLine.style.setProperty('--revs', String(lit / REV_STEPS));
    }
    const red = Math.round((dash.redline / dash.maxRpm) * REV_STEPS);
    if (red !== redline) {
      redline = red;
      revLine.style.setProperty('--red', String(red / REV_STEPS));
    }
    gear.set(dash.gear);
    shift.set(dash.gear > 0 && dash.rpm >= dash.shiftAt);
    abs.set(dash.abs);
    traction.set(dash.traction);
    stability.set(dash.stability);
  }

  function position(session: SessionView | null): void {
    const at = session?.place;
    const round = session?.lap;
    const gapAhead = session?.gap?.ahead ?? null;
    const gapBehind = session?.gap?.behind ?? null;
    hidden.place.set(!at && !round);
    hidden.placeRow.set(!at);
    hidden.lapRow.set(!round);
    hidden.ahead.set(gapAhead === null);
    hidden.behind.set(gapBehind === null);
    if (at) {
      place.set(at.now);
      placeOf.set(at.of);
    }
    if (round) {
      lap.set(round.now);
      laps.set(round.of);
      if (round.now !== lapSeen && round.now === round.of && lapSeen > 0) announce('Final lap');
    }
    lapSeen = round?.now ?? 0;
    if (gapAhead !== null) ahead.set(Math.round(gapAhead * 10));
    if (gapBehind !== null) behind.set(Math.round(gapBehind * 10));
    const order = session?.order;
    hidden.runners.set(!order);
    if (!order) return;
    for (let i = 0; i < runners.length; i++) {
      const row = runners[i]!;
      const runner = order[i];
      row.off.set(!runner);
      if (!runner) continue;
      // As text: a name is whatever its owner typed.
      if (row.name.data !== runner.name) row.name.data = runner.name;
      row.you.set(runner.player);
      row.gone.set(runner.status === 'gone');
      row.over.set(runner.status === 'finished');
    }
  }

  function times(sim: SimState, session: SessionView | null): void {
    const timing = session?.timing;
    const seconds = timing?.current ?? session?.clock?.seconds ?? null;
    hidden.clock.set(seconds === null);
    if (seconds !== null) time.set(Math.floor(seconds * 10 + 1e-6));
    urgent.set(!timing && session?.clock?.countdown === true && session.clock.seconds < 10);

    const passed = timing?.split;
    const id = passed ? passed.lap * 100 + passed.number : -1;
    if (passed && id !== splitSeen) {
      splitUntil = sim.time + SPLIT_SECONDS;
      split.replaceChildren(
        `Split ${passed.number}  ${lapTime(passed.seconds)}`,
        ...(passed.delta === null ? [] : [h('b', { class: passed.delta < 0 ? 'faster' : 'slower' }, delta(passed.delta))]),
      );
    }
    splitSeen = id;
    const splitShown = passed != null && sim.time <= splitUntil;
    hidden.split.set(!splitShown);
    // A split says the same and more precisely, so the two take turns.
    const against = splitShown ? null : (session?.delta ?? null);
    hidden.ghost.set(against === null);
    if (against !== null) {
      const tenths = Math.round(against * 10);
      ghost.set(tenths);
      ghostTone.set(tenths > 0);
    }

    scored = session?.scored === true;
    hidden.score.set(!scored);
    // A drift run has no traffic to miss, and its own combo needs the room.
    hidden.combo.set(!scored || Boolean(session?.drift));
    if (session && scored) {
      points.set(Math.floor(sim.score));
      // Keeps the last combo while it fades out.
      if (sim.combo > 0) combo.set(sim.combo);
      noCombo.set(sim.combo < 1);
      comboLeft.set(session.comboLeft);
    }
    const bestLap = timing?.best ?? null;
    const lastLap = timing?.last ?? null;
    hidden.best.set(bestLap === null);
    hidden.last.set(lastLap === null);
    if (bestLap !== null) best.set(Math.round(bestLap * 1000));
    if (lastLap !== null) last.set(Math.round(lastLap * 1000));

    // Laps say how far it is; without them the distance does.
    const far = session?.lap ? null : session?.distance;
    const toCamera = session?.modeId === 'trap' && far?.of != null ? far.of : 0;
    hidden.camera.set(toCamera === 0);
    // Back before a camera: a new run, or a rewind, which never reaches past more than one.
    if (toCamera < cameraAt) camerasPassed = toCamera > 0 && sim.time > 1 ? Math.max(0, camerasPassed - 1) : 0;
    else if (toCamera > cameraAt && cameraAt > 0) announce(`Camera ${++camerasPassed}`, `${speedValue(sim.player.speed, preferences.units)} ${speedUnit(preferences.units)}`);
    cameraAt = toCamera;
    if (toCamera > 0) camera.set(Math.max(0, Math.ceil((toCamera - far!.now) / 100)));
    hidden.distance.set(!far || toCamera > 0);
    if (far && toCamera === 0) {
      distance.set(Math.floor(far.now / 100));
      goal.set(far.of ?? 0);
    }
  }

  function drifting(session: SessionView | null, onPad: boolean): void {
    const drift = session?.drift;
    hidden.drift.set(!drift);
    if (!drift) {
      bankedSeen = lostSeen = -1;
      return;
    }
    // Fades out where it stood, like the combo.
    if (drift.points >= 1) {
      open.set(Math.floor(drift.points));
      multiplier.set(drift.times);
      word.set(drift.close ? -1 : drift.grade);
      closeWord.set(drift.close);
    }
    noDrift.set(drift.points < 1);
    bankTicks.set(drift.left);
    if (bankedSeen < 0) {
      const code = preferences.keys.handbrake[0];
      const key = onPad ? padLabel(preferences.pad.handbrake) : code ? keyLabel(code) : '';
      announce('Slide into the bends', key && `Handbrake: ${key}`);
    } else if (drift.lost > lostSeen) announce('Lost', thousands(drift.last), true);
    else if (drift.banked > bankedSeen) announce('Banked', `+${thousands(drift.last)}`);
    bankedSeen = drift.banked;
    lostSeen = drift.lost;
  }

  function condition(sim: SimState, session: SessionView | null): void {
    const heat = session?.heat ?? null;
    const hurt = session?.damage ? sim.player.damage : 0;
    const wheels = session?.dashboard?.tyres ?? [];
    const track = session?.map;
    hidden.state.set(heat === null && hurt <= 0 && wheels.length === 0 && !track);
    hidden.heat.set(heat === null);
    hidden.damage.set(hurt <= 0);
    hidden.tyres.set(wheels.length === 0);
    hidden.map.set(!track);
    if (heat !== null) heatTicks.set(heat / 5);
    damageTicks.set(hurt);
    bad.set(hurt > 0.6);
    let slides = false;
    for (let i = 0; i < wheels.length && i < tyres.length; i++) {
      tyres[i]!.set(wheels[i]!);
      if (wheels[i]!.slip > 0.6) slides = true;
    }
    tyreState.set(slides ? 1 : 0);
    sliding.set(slides);
    if (track) {
      map.show(track.track);
      map.mark(track.markers);
    }
  }

  function middle(sim: SimState, session: SessionView | null, onPad: boolean): void {
    const startsIn = session?.startsIn ?? 0;
    if (startsIn > 0) goUntil = sim.time + startsIn + 1;
    else if (!session || session.grid) goUntil = 0;
    setBig(startsIn > 0 ? String(Math.ceil(startsIn)) : sim.time < goUntil ? 'Go' : session?.finished != null ? 'Finished' : session?.wrongWay ? 'Wrong way' : '');
    hidden.big.set(bigText === '');

    const bust = session?.bust ?? 0;
    hidden.bust.set(bust <= 0);
    bustTicks.set(bust);

    if (!session || session.grid || startsIn > 0) stuck.reset();
    // The throttle is what reaches the engine: open in reverse as well, and never quite shut by traction control.
    const { time, player } = sim;
    const helpless = session !== null && !session.grid && session.finished == null && startsIn === 0 && stuck.update(time, player.s, player.x, player.throttle > 0.02 && !player.handbrake);
    const rewind = session?.rewind;
    const back = rewind?.active === true || rewind?.suggested === true;
    // Not over the warning of an arrest, which stands in the same place.
    const reset = !back && helpless && bust <= 0 && (onPad || preferences.keys.recover.length > 0);
    hidden.prompt.set(!back && !reset);
    if (!back && !reset) return;
    const action = back ? 'rewind' : 'recover';
    const left = rewind?.left ?? null;
    const text = reset ? 'Stuck? Reset the car' : `${rewind?.active ? 'Let go to drive on from here' : 'Hold to rewind'}${left === null ? '' : `, ${left} left`}`;
    const id = onPad ? `${text} pad` : text;
    if (id === shownPrompt) return;
    shownPrompt = id;
    promptKey.textContent = onPad ? padLabel(preferences.pad[action]) : keyLabel(preferences.keys[action][0] ?? 'No key');
    promptText.data = text;
  }

  return {
    relabel,
    update(sim, session, visible, onPad) {
      away.set(!visible);
      shown = visible;
      if (preferences.cameraView !== viewSeen) {
        viewSeen = preferences.cameraView;
        if (visible && mode === 'full') announce(VIEW_NAMES[viewSeen]);
      }
      if (!visible) return;
      speed.set(speedValue(sim.player.speed, preferences.units));
      if (mode !== 'full') return;
      engine(session);
      position(session);
      times(sim, session);
      drifting(session, onPad);
      condition(sim, session);
      middle(sim, session, onPad);
    },
  };
}
