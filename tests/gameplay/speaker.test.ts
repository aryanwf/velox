import { describe, expect, it } from 'vitest';
import { Speaker } from '../../src/game/audio/speaker';

/** A sound device that can be missing, and the contexts opened on it. */
function setup({ missing = false, refuses = false } = {}) {
  const device = { missing, refuses, opened: 0, time: 0 };
  class FakeContext extends EventTarget {
    state: AudioContextState = 'suspended';
    currentTime = 0;
    constructor() {
      super();
      if (device.refuses) throw new Error('no sound here');
      device.opened++;
    }
    fail() {
      this.state = 'suspended';
      this.dispatchEvent(new Event('error'));
    }
    async resume() {
      if (this.state === 'closed') throw new Error('closed');
      this.state = 'running';
      // What Chrome does with a device that is not there.
      if (device.missing) this.fail();
    }
    async suspend() {
      this.state = 'suspended';
    }
    async close() {
      this.state = 'closed';
    }
  }
  const made: FakeContext[] = [];
  const speaker = new Speaker(() => {
    const context = new FakeContext();
    made.push(context);
    return { context: context as unknown as AudioContext };
  }, () => device.time);
  /** Seconds of frames; the clocks of healthy contexts go on. Returns whether there was sound at the end. */
  const run = async (seconds: number, clock = true) => {
    let sound = false;
    for (let i = 0; i < seconds * 20; i++) {
      device.time += 0.05;
      const last = made.at(-1);
      if (clock && last?.state === 'running') last.currentTime += 0.05;
      sound = speaker.playing(0.05) !== null;
      await Promise.resolve();
    }
    return sound;
  };
  return { device, speaker, made, run };
}

describe('Speaker', () => {
  it('opens the device while loading, stays silent until the first key, and then plays', async () => {
    const { device, speaker, run } = setup();
    expect(device.opened).toBe(1);
    expect(await run(1)).toBe(false);
    speaker.wake();
    expect(await run(1)).toBe(true);
    speaker.wake();
    expect(device.opened).toBe(1);
  });

  it('starts without a device, does not hammer it, and plays with the next key once there is one', async () => {
    for (const how of [{ missing: true }, { refuses: true }]) {
      const { device, speaker, made, run } = setup(how);
      // Somebody drives for a minute with keys going down all the time.
      let sound = false;
      for (let i = 0; i < 120; i++) {
        speaker.wake();
        sound ||= await run(0.5);
      }
      expect(sound).toBe(false);
      expect(made.length).toBeLessThan(11);
      Object.assign(device, { missing: false, refuses: false });
      device.time += 31;
      speaker.wake();
      expect(await run(1)).toBe(true);
    }
  });

  it('comes back when a device is plugged in, and without any key after a failure', async () => {
    const { device, speaker, made, run } = setup({ missing: true });
    for (let i = 0; i < 20; i++) {
      speaker.wake();
      await run(0.5);
    }
    device.missing = false;
    speaker.devicesChanged();
    expect(await run(1)).toBe(true);
    made.at(-1)!.fail();
    expect(await run(0.2)).toBe(false);
    expect(await run(2)).toBe(true);
  });

  it('tries again by itself while nobody touches a key, less and less often', async () => {
    const { device, speaker, made, run } = setup();
    speaker.wake();
    expect(await run(1)).toBe(true);
    device.missing = true;
    made.at(-1)!.fail();
    expect(await run(120)).toBe(false);
    expect(made.length).toBeLessThan(11);
    device.missing = false;
    expect(await run(32)).toBe(true);
  });

  it('gives the same context a second chance first', async () => {
    const { device, speaker, made, run } = setup();
    speaker.wake();
    await run(5);
    made[0]!.fail();
    expect(await run(2)).toBe(true);
    expect(device.opened).toBe(1);
    // Failing again at once, it has to go.
    made[0]!.fail();
    expect(await run(3)).toBe(true);
    expect(device.opened).toBe(2);
  });

  it('replaces a context that claims to run while its clock stands, but waits for a slow one', async () => {
    const { device, speaker, run } = setup();
    speaker.wake();
    await run(2, false);
    speaker.wake();
    expect(device.opened).toBe(1);
    await run(1);
    await run(3.8, false);
    expect(device.opened).toBe(2);
    expect(await run(1)).toBe(true);
  });

  it('rests while the page is out of sight, and never before the first key', async () => {
    const { speaker, made, run } = setup();
    speaker.show(false);
    speaker.show(true);
    expect(made[0]!.state).toBe('suspended');
    speaker.wake();
    await run(1);
    speaker.show(false);
    expect(await run(5)).toBe(false);
    speaker.show(true);
    expect(await run(1)).toBe(true);
    expect(made).toHaveLength(1);
  });
});
