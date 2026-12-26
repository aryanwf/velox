import type { HudMode } from '../core/params';
import type { Preferences } from '../core/preferences';
import type { GameContext, SimState } from '../core/types';
import type { SessionView } from '../core/ui';
import { Digits, Flag, h, Reading, Ticks } from './dom';
import { clock, longDistance, speedUnit, speedValue, thousands } from './format';
import './hud.css';

/** Steps of 1/30 are finer than anyone sees, and most frames then write nothing. */
const STEPS = 30;

export interface Hud {
  update(sim: SimState, session: SessionView | null, visible: boolean): void;
  /** After a change of units. */
  relabel(): void;
}

export function createHud(root: HTMLElement, ctx: GameContext, preferences: Preferences, mode: HudMode, calm: () => boolean): Hud {
  const hud = h('div', { class: 'hud', 'aria-hidden': 'true' });
  if (mode === 'speed') hud.toggleAttribute('data-only-speed', true);

  const speed = new Digits(3);
  const unit = h('div', { class: 'unit' });
  const charge = new Ticks(18);
  const boost = h('div', { class: 'hud-boost' }, charge.el, 'Boost');
  const speedBlock = h('div', { class: 'hud-speed' }, h('div', { class: 'row' }, h('div', { class: 'value' }, speed.el), unit), boost);
  const firing = new Flag(boost, 'data-firing');
  const low = new Flag(boost, 'data-low');

  const place = new Reading();
  const placeOf = new Reading((n) => `/${n}`);
  const lap = new Reading();
  const laps = new Reading((n) => `/${n}`);
  const placeRow = h('div', {}, h('span', { class: 'big' }, place.node), h('span', { class: 'of' }, placeOf.node));
  const lapRow = h('div', { class: 'lap' }, 'Lap ', lap.node, laps.node);
  const placeBlock = h('div', { class: 'hud-place' }, placeRow, lapRow);

  const time = new Digits(7, (tenths) => clock(tenths / 10));
  const timeRow = h('div', { class: 'time' }, time.el);
  const distance = new Reading((hundreds) => longDistance(hundreds * 100, preferences.units));
  const goal = new Reading((metres) => (metres > 0 ? ` of ${longDistance(metres, preferences.units)}` : ''));
  const distanceRow = h('div', { class: 'distance' }, distance.node, goal.node);
  const clockBlock = h('div', { class: 'hud-clock' }, timeRow, distanceRow);
  const urgent = new Flag(timeRow, 'data-urgent');

  const points = new Digits(11, thousands);
  const combo = new Reading((n) => (n > 0 ? `x${n}` : ''));
  const comboLeft = new Ticks(12);
  const comboRow = h('div', { class: 'combo' }, comboLeft.el, h('span', { class: 'times' }, combo.node));
  const scoreBlock = h('div', { class: 'hud-score' }, h('div', { class: 'label' }, 'Score'), h('div', { class: 'points' }, points.el), comboRow);
  const noCombo = new Flag(comboRow, 'data-off');

  const damageTicks = new Ticks(17);
  const damageRow = h('div', { class: 'damage' }, 'Damage', damageTicks.el);
  const heatTicks = new Ticks(5);
  const heatRow = h('div', { class: 'hud-heat' }, 'Police', heatTicks.el);
  const stateBlock = h('div', { class: 'hud-state' }, heatRow, damageRow);
  const bad = new Flag(damageRow, 'data-bad');

  const callText = h('span');
  const call = h('div', { class: 'hud-call' }, 'Near miss', callText);

  hud.append(speedBlock, placeBlock, clockBlock, scoreBlock, stateBlock, call);
  root.append(hud);

  const hide = (el: HTMLElement) => new Flag(el, 'hidden');
  const hidden = {
    boost: hide(boost), place: hide(placeBlock), placeRow: hide(placeRow), lapRow: hide(lapRow), clock: hide(clockBlock), time: hide(timeRow),
    distance: hide(distanceRow), score: hide(scoreBlock), damage: hide(damageRow), heat: hide(heatRow), state: hide(stateBlock),
  };
  const away = new Flag(hud, 'data-away');

  const relabel = () => {
    unit.textContent = speedUnit(preferences.units);
    speed.forget();
    distance.forget();
    goal.forget();
  };
  relabel();

  let shown = false;
  if (mode === 'full') {
    ctx.bus.on('game:nearMiss', ({ gap }) => {
      if (!shown) return;
      callText.textContent = `${Math.max(0, gap).toFixed(1)} m`;
      call.animate(
        calm()
          ? { opacity: [1, 1, 0] }
          : [
              { opacity: 0, transform: 'scale(1.18)' },
              { opacity: 1, transform: 'none', offset: 0.12, easing: 'ease-out' },
              { opacity: 1, transform: 'none', offset: 0.75 },
              { opacity: 0, transform: 'none' },
            ],
        1000,
      );
      // The call takes the place of the distance for a moment.
      if (!timeRow.hidden) distanceRow.animate({ opacity: [0, 0, 1] }, 1100);
    });
    ctx.bus.on('game:crash', ({ impact }) => {
      if (!shown || calm()) return;
      const kick = Math.min(1, impact / 20) * 0.8;
      const at = (x: number, y: number) => ({ transform: `translate(${x * kick}vh, ${y * kick}vh)` });
      speedBlock.animate([at(0, 0), at(-1, 0.8), at(0.8, -0.5), at(-0.4, 0.2), at(0, 0)], 320);
    });
  }

  let swell = -1;
  return {
    relabel,
    update(sim, session, visible) {
      away.set(!visible);
      shown = visible;
      if (!visible) return;
      const { player, feel } = sim;
      speed.set(speedValue(player.speed, preferences.units));
      if (mode !== 'full') return;

      charge.set(player.boostCharge);
      firing.set(player.boost > 0.1);
      low.set(player.boostCharge < 0.15);
      // The digits grow a little with boost: a transform, so nothing is laid out again.
      const step = calm() ? 0 : Math.round(feel.boost * STEPS);
      if (step !== swell) {
        swell = step;
        speedBlock.style.transform = step === 0 ? '' : `scale(${1 + (0.07 * step) / STEPS})`;
      }

      hidden.boost.set(session === null || player.boostCharge === 0);
      hidden.place.set(!session?.place && !session?.lap);
      hidden.placeRow.set(!session?.place);
      hidden.lapRow.set(!session?.lap);
      if (session?.place) {
        place.set(session.place.now);
        placeOf.set(session.place.of);
      }
      if (session?.lap) {
        lap.set(session.lap.now);
        laps.set(session.lap.of);
      }

      hidden.clock.set(!session?.clock);
      hidden.time.set(!session?.clock);
      hidden.distance.set(!session?.distance);
      if (session?.clock) {
        time.set(Math.floor(session.clock.seconds * 10 + 1e-6));
        urgent.set(session.clock.countdown && session.clock.seconds < 10);
      }
      if (session?.distance) {
        // Beside the clock when there is one, otherwise with the score, so that there is one place to look.
        const home = session.clock ? clockBlock : scoreBlock;
        if (distanceRow.parentElement !== home) home.insertBefore(distanceRow, session.clock ? null : comboRow);
        distance.set(Math.floor(session.distance.now / 100));
        goal.set(session.distance.of ?? 0);
      }

      hidden.score.set(!session?.scored);
      if (session?.scored) {
        points.set(Math.floor(sim.score));
        // Keeps the last combo while it fades out.
        if (sim.combo > 0) combo.set(sim.combo);
        noCombo.set(sim.combo < 1);
        comboLeft.set(session.comboLeft);
      }

      const heat = session?.heat ?? null;
      const hurt = session?.damage ? (player.damage ?? 0) : 0;
      hidden.state.set(heat === null && hurt <= 0);
      hidden.heat.set(heat === null);
      hidden.damage.set(hurt <= 0);
      if (heat !== null) heatTicks.set(heat / 5);
      damageTicks.set(hurt);
      bad.set(hurt > 0.6);
    },
  };
}
