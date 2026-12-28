import { describe, expect, it } from 'vitest';
import { EventBus } from '../../src/core/events';
import { Rng } from '../../src/core/rng';
import { loadTrack } from '../../src/core/tracks';
import type { Body } from '../../src/game/contact';
import { Traffic } from '../../src/game/traffic';

const at = (s: number, speed: number) => ({ s, x: 0, yaw: 0, speed, vx: 0, halfLength: 2.3, halfWidth: 1 }) as Body;

describe('traffic that comes back far ahead of the player', () => {
  it('does not appear just in front of an opponent who has got that far', () => {
    const traffic = new Traffic(new EventBus(), loadTrack('boulevard'), () => Infinity);
    traffic.reset(new Rng(1), 12, 0);
    const player = at(1000, 30);
    const opponent = at(1330, 48);
    for (let i = 0; i < 60; i++) {
      const car = traffic.cars[i % traffic.cars.length]!;
      car.s = player.s - 100;
      traffic.step(1 / 120, [player, opponent]);
      const ahead = car.s - opponent.s;
      expect(ahead <= -15 || ahead > opponent.speed * 1.9, `${ahead.toFixed(0)} m from the opponent`).toBe(true);
    }
  });
});
