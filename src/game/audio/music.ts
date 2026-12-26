import { Synth } from './synth';

const BPM = 104;
const STEP = 60 / BPM / 4;
/** Seconds of notes prepared ahead, longer than a slow frame. */
const AHEAD = 0.25;

const note = (semitones: number) => 55 * 2 ** (semitones / 12);
/** Four bars, one chord each: A minor, F, C, G as [bass, ...pad]. Semitones above A1. */
const CHORDS = [
  [0, 12, 15, 19, 24],
  [-4, 12, 15, 20, 24],
  [3, 10, 15, 19, 22],
  [-2, 10, 14, 17, 22],
] as const;
const BASS = [1, 0, 0, 1, 0, 0, 1, 0, 1, 0, 0, 1, 0, 1, 0, 1];
const ARP = [1, 3, 2, 4, 1, 3, 4, 2, 1, 3, 2, 4, 3, 1, 4, 2];

/** A quiet night-drive loop: pulsing bass, a slow pad and an arpeggio that opens up with speed. */
export class Music {
  private step = 0;
  private next = 0;
  private readonly bass: BiquadFilterNode;
  private readonly arp: BiquadFilterNode;
  private readonly pad: BiquadFilterNode;
  private readonly drums: GainNode;

  constructor(
    private readonly synth: Synth,
    out: AudioNode,
  ) {
    this.bass = synth.filter('lowpass', 260, 3, synth.gain(0.9, out));
    const echo = synth.ctx.createDelay(1);
    echo.delayTime.value = STEP * 3;
    const wet = synth.gain(0.7, out);
    echo.connect(wet);
    echo.connect(synth.gain(0.38, echo));
    const dry = synth.gain(1.1, out);
    dry.connect(echo);
    this.arp = synth.filter('lowpass', 900, 1, dry);
    this.pad = synth.filter('lowpass', 700, 0.5, synth.gain(1.2, out));
    this.drums = synth.gain(0.8, out);
  }

  /** `energy` 0..1 adds drums and brightness. Call every frame. */
  update(energy: number): void {
    const now = this.synth.ctx.currentTime;
    this.bass.frequency.setTargetAtTime(220 + 420 * energy, now, 0.4);
    this.arp.frequency.setTargetAtTime(600 + 2400 * energy, now, 0.4);
    // After a pause or in a background tab, start again rather than play all missed notes at once.
    if (this.next < now) this.next = now + 0.05;
    for (; this.next < now + AHEAD; this.next += STEP, this.step++) this.play(this.next, energy);
  }

  private play(at: number, energy: number): void {
    const { synth, step } = this;
    const beat = step % 16;
    const chord = CHORDS[Math.floor(step / 16) % CHORDS.length]!;
    if (BASS[beat]) synth.ping(this.bass, at, STEP * 1.7, 0.42, note(chord[0]), note(chord[0]), 'sawtooth', 0.008);
    if (energy > 0.08) synth.ping(this.arp, at, STEP * 2.2, 0.05 + 0.07 * energy, note(chord[ARP[beat]!]! + 12), undefined, 'square', 0.006);
    if (beat === 0) for (const tone of chord.slice(1)) synth.ping(this.pad, at, STEP * 17, 0.05, note(tone + 12), undefined, 'sawtooth', STEP * 5);
    if (energy > 0.45) {
      if (beat % 4 === 0) synth.ping(this.drums, at, 0.22, 0.75, 130, 38);
      if (beat % 8 === 4) synth.burst(this.drums, at, 0.16, 0.45, 1900, 900, 0.7);
      if (beat % 2 === 0) synth.burst(this.drums, at, 0.04, 0.12, 8500, 7000, 1.2);
    }
  }
}
