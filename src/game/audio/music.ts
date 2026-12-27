import { DRUMS, frequency, LAYERS, type Drum, type Note, type Tone, type Track } from './score';
import type { Band, Deck } from './sequencer';
import { drumSound, waveTable } from './instruments';
import type { Synth } from './synth';

/** Notes that may sound or wait to sound at once; more are left out. */
export const VOICES = 160;
/** Volume of all music, set by measuring it against the engine. */
const LEVEL = 1.3;

/** Plays the notes of the sequencer on Web Audio. */
export class Music implements Band {
  private readonly out: AudioNode;
  private readonly drums: Readonly<Record<Drum, AudioBuffer>>;
  private readonly waves = new Map<string, PeriodicWave>();
  /** When each voice is free again. */
  private readonly voices = new Float64Array(VOICES);

  constructor(
    private readonly synth: Synth,
    out: AudioNode,
  ) {
    const { ctx } = synth;
    // Leaves the low middle to the engine.
    const room = synth.filter('peaking', 330, 0.8, synth.gain(LEVEL, out));
    room.gain.value = -3;
    this.out = room;
    this.drums = Object.fromEntries(DRUMS.map((drum) => [drum, drumSound(ctx, drum)])) as Record<Drum, AudioBuffer>;
    for (const name of ['organ', 'glass', 'reed'] as const) this.waves.set(name, waveTable(ctx, name));
  }

  /** Takes a voice for the time given, if one is free. */
  private voice(from: number, to: number): boolean {
    const free = this.voices.findIndex((end) => end <= from);
    if (free < 0) return false;
    this.voices[free] = to;
    return true;
  }

  deck(track: Track): Deck {
    const { synth } = this;
    const { ctx } = synth;
    const { sounds, kit, echo } = track.score;
    const whole = synth.gain(0, this.out);

    const delay = ctx.createDelay(2);
    delay.delayTime.value = echo.steps * track.step;
    const feedback = synth.gain(echo.feedback, delay);
    delay.connect(synth.filter('lowpass', 2400, 0.5, feedback));
    delay.connect(synth.gain(0.7, whole));

    const volumes = LAYERS.map(() => synth.gain(0, whole));
    const inputs = LAYERS.map((layer, i) => {
      if (layer === 'drums' || layer === 'beat') {
        const full = synth.gain(kit[layer], volumes[i]!);
        return { full, soft: synth.gain(0.4 * kit[layer], volumes[i]!), sides: null };
      }
      const tone = sounds[layer];
      const filter = synth.filter('lowpass', tone.cutoff, tone.q ?? 0.7, volumes[i]!);
      if (tone.echo) volumes[i]!.connect(synth.gain(tone.echo, delay));
      let sides: readonly [AudioNode, AudioNode] | null = null;
      if (tone.spread) {
        const left = synth.pan(filter);
        const right = synth.pan(filter);
        left.pan.value = -tone.spread;
        right.pan.value = tone.spread;
        sides = [left, right];
      }
      return { full: filter, soft: filter, sides };
    });

    const ramp = (param: AudioParam, level: number, at: number, seconds: number) => {
      param.cancelScheduledValues(at);
      if (seconds > 0) param.setTargetAtTime(level, at, seconds / 3);
      else param.setValueAtTime(level, at);
    };

    return {
      play: (note, at, seconds) => {
        const input = inputs[note.layer]!;
        if (note.drum) this.hit(note.drum, at, note.velocity < 1 ? input.soft : input.full);
        else this.sing(note, sounds[LAYERS[note.layer] as keyof typeof sounds], at, seconds, input.sides ?? [input.full, input.full]);
      },
      layer: (index, level, at, seconds) => ramp(volumes[index]!.gain, level, at, seconds),
      fade: (level, at, seconds) => ramp(whole.gain, level, at, seconds),
      close: () => {
        whole.disconnect();
        delay.disconnect();
        feedback.disconnect();
      },
    };
  }

  private hit(drum: Drum, at: number, to: AudioNode): void {
    const buffer = this.drums[drum];
    if (!this.voice(at, at + buffer.duration)) return;
    const source = this.synth.ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(to);
    source.start(at);
    source.onended = () => source.disconnect();
  }

  /** One note: one or two oscillators, or one bent by another, under an envelope. */
  private sing(note: Note, tone: Tone, at: number, seconds: number, [left, right]: readonly [AudioNode, AudioNode]): void {
    const { synth } = this;
    const { ctx } = synth;
    // A note that dies away by itself needs no longer than that.
    const held = Math.max(tone.attack, tone.sustain > 0 ? seconds : Math.min(seconds, tone.attack + 5 * tone.decay));
    const off = at + held;
    const end = off + tone.release;
    if (!this.voice(at, end)) return;
    const pitch = frequency(note.pitch);
    const peak = tone.level * note.velocity;

    const envelope = (to: AudioNode) => {
      const node = synth.gain(0, to);
      node.gain.setValueAtTime(0, at);
      node.gain.linearRampToValueAtTime(peak, at + tone.attack);
      node.gain.setTargetAtTime(peak * tone.sustain, at + tone.attack, tone.decay);
      node.gain.setTargetAtTime(0, off, tone.release / 5);
      return node;
    };
    const oscillator = (to: AudioNode | AudioParam, detune: number, hz = pitch, wave = tone.wave) => {
      const node = ctx.createOscillator();
      const table = this.waves.get(wave);
      if (table) node.setPeriodicWave(table);
      else node.type = wave as OscillatorType;
      node.frequency.value = hz;
      node.detune.value = detune;
      if (to instanceof AudioParam) node.connect(to);
      else node.connect(to);
      node.start(at);
      node.stop(end);
      return node;
    };

    const first = envelope(left);
    const half = (tone.detune ?? 0) / 2;
    const main = oscillator(first, -half);
    let second: GainNode | null = null;
    let bend: GainNode | null = null;
    if (tone.detune) {
      second = tone.spread ? envelope(right) : null;
      oscillator(second ?? first, half);
    }
    if (tone.fm) {
      const { ratio, index, decay } = tone.fm;
      bend = synth.gain(0, main.frequency);
      bend.gain.setValueAtTime(pitch * index, at);
      bend.gain.setTargetAtTime(pitch * index * 0.2, at, decay);
      oscillator(bend, 0, pitch * ratio, 'sine');
    }
    main.onended = () => {
      first.disconnect();
      second?.disconnect();
      bend?.disconnect();
    };
  }
}
