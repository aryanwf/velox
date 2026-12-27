/**
 * A simulated computer for the automatic resolution. The card's time has a fixed part and a part per pixel (the share
 * below is assumed, not measured), the processor runs beside it, and with vsync a frame waits for the next refresh.
 */
export interface Machine {
  /** Card time at full size, milliseconds. */
  card: number;
  processor?: number;
  /** Refreshes per second. */
  hz?: number;
  /** A display with variable refresh shows a frame as soon as it is done. */
  variable?: boolean;
  /** Share of the frame times that comes and goes at random. */
  noise?: number;
  /** A single long frame in about every this many. */
  hitchEvery?: number;
}

export const FIXED_SHARE = 0.45;

export function frameTime({ card, processor = 6, hz = 60, variable = false }: Machine, scale: number, noise = 1): number {
  const cost = Math.max(processor, card * (FIXED_SHARE + (1 - FIXED_SHARE) * scale * scale)) * noise;
  const refresh = 1000 / hz;
  return variable ? Math.max(refresh, cost) : Math.ceil(cost / refresh - 0.001) * refresh;
}

export interface Run {
  /** Every scale it went through. */
  seen: number[];
  /** Mean over the whole run. */
  fps: number;
}

export function run(governor: { readonly scale: number; frame(ms: number): boolean }, seconds: number, machine: Machine): Run {
  const seen = [governor.scale];
  let state = 1;
  const random = () => (state = (state * 48271) % 2147483647) / 2147483647;
  let t = 0;
  let frames = 0;
  for (; t < seconds; frames++) {
    const noise = 1 + (machine.noise ?? 0) * (2 * random() - 1);
    let ms = frameTime(machine, governor.scale, noise);
    if (machine.hitchEvery && random() < 1 / machine.hitchEvery) ms += 60 + 300 * random();
    t += ms / 1000;
    if (governor.frame(ms)) seen.push(governor.scale);
  }
  return { seen, fps: frames / t };
}
