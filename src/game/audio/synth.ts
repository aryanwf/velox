import { Rng } from '../../core/rng';

/** Small building blocks over Web Audio. Everything is synthesised; there are no sound files. */
export class Synth {
  /** Two seconds of white noise, shared by every sound that needs it. */
  readonly noise: AudioBuffer;

  constructor(readonly ctx: BaseAudioContext) {
    const rng = new Rng(7).fork('noise');
    const length = ctx.sampleRate * 2;
    this.noise = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < length; i++) data[i] = rng.next() * 2 - 1;
  }

  gain(value: number, to: AudioNode | AudioParam): GainNode {
    const node = this.ctx.createGain();
    node.gain.value = value;
    if (to instanceof AudioParam) node.connect(to);
    else node.connect(to);
    return node;
  }

  filter(type: BiquadFilterType, frequency: number, q: number, to: AudioNode): BiquadFilterNode {
    const node = this.ctx.createBiquadFilter();
    node.type = type;
    node.frequency.value = frequency;
    node.Q.value = q;
    node.connect(to);
    return node;
  }

  pan(to: AudioNode): StereoPannerNode {
    const node = this.ctx.createStereoPanner();
    node.connect(to);
    return node;
  }

  /** Runs until the page closes. */
  tone(type: OscillatorType, frequency: number, to: AudioNode, detune = 0): OscillatorNode {
    const node = this.ctx.createOscillator();
    node.type = type;
    node.frequency.value = frequency;
    node.detune.value = detune;
    node.connect(to);
    node.start();
    return node;
  }

  hiss(to: AudioNode, rate = 1): AudioBufferSourceNode {
    const node = this.ctx.createBufferSource();
    node.buffer = this.noise;
    node.loop = true;
    node.playbackRate.value = rate;
    node.connect(to);
    // Different places in the loop, so that layers do not add up in phase.
    node.start(0, (rate * 0.73) % 1.9);
    return node;
  }

  /** A burst of filtered noise that sweeps from one frequency to another. */
  burst(to: AudioNode, at: number, seconds: number, level: number, from: number, until: number, q = 0.8, attack = 0.005): void {
    const envelope = this.gain(0, to);
    const filter = this.filter('bandpass', from, q, envelope);
    filter.frequency.setValueAtTime(from, at);
    filter.frequency.exponentialRampToValueAtTime(until, at + seconds);
    envelope.gain.setValueAtTime(0, at);
    envelope.gain.linearRampToValueAtTime(level, at + attack);
    envelope.gain.exponentialRampToValueAtTime(0.0001, at + seconds);
    const source = this.ctx.createBufferSource();
    source.buffer = this.noise;
    source.loop = true;
    source.connect(filter);
    source.start(at, (at * 0.37) % 1.5);
    source.stop(at + seconds);
    source.onended = () => envelope.disconnect();
  }

  /** A tone with a sharp start that dies away, optionally falling in pitch. */
  ping(to: AudioNode, at: number, seconds: number, level: number, from: number, until = from, type: OscillatorType = 'sine', attack = 0.003): void {
    const envelope = this.gain(0, to);
    envelope.gain.setValueAtTime(0, at);
    envelope.gain.linearRampToValueAtTime(level, at + attack);
    envelope.gain.exponentialRampToValueAtTime(0.0001, at + seconds);
    const source = this.ctx.createOscillator();
    source.type = type;
    source.frequency.setValueAtTime(from, at);
    source.frequency.exponentialRampToValueAtTime(until, at + seconds);
    source.connect(envelope);
    source.start(at);
    source.stop(at + seconds);
    source.onended = () => envelope.disconnect();
  }
}
