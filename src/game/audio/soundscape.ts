import type { GameEvents } from '../../core/events';
import type { SimState, TrafficCarState } from '../../core/types';
import { TRAFFIC_SPECS } from '../../core/vehicleSpecs';
import { Synth } from './synth';

const SOUND_SPEED = 343;
/** Traffic cars that can be heard at once. */
const VOICES = 4;
/** Lamps and gantries that swish past, metres apart on each side. */
const POST_SPACING = 32;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export interface Buses {
  readonly engine: AudioNode;
  readonly effects: AudioNode;
  readonly ambience: AudioNode;
}

export interface Weather {
  /** 0 dry .. 1 pouring. */
  rain: number;
  /** 0..1 standing water under the car. */
  puddle: number;
  /** 0..1 how far the car is in loose grit. */
  grit: number;
}

interface PassingVoice {
  car: TrafficCarState | null;
  level: GainNode;
  pan: StereoPannerNode;
  tones: OscillatorNode[];
  body: BiquadFilterNode;
  /** Whether it was ahead at the last look, for the whoosh as it goes by. */
  ahead: boolean;
}

/** Every continuous sound of driving, plus the short ones set off by events. Knows the simulation state, not the DOM. */
export class Soundscape {
  private readonly engine;
  private readonly wind;
  private readonly rain;
  private readonly scrape;
  private readonly slide;
  private readonly voices: PassingVoice[] = [];
  private lastPost = 0;
  private gas = 0;
  private lastGas = 0;
  private lastGear = 1;
  private lastPop = 0;
  private lastHit = -1;
  private lastCone = -1;
  private scraping = 0;

  constructor(
    private readonly synth: Synth,
    private readonly buses: Buses,
  ) {
    const s = synth;
    const { engine, effects, ambience } = buses;

    // Six cylinders: the firing order gives a note at three times the crankshaft speed, with a rougher half order below
    // it and harmonics above. The exhaust opens up with the throttle; intake noise rides on top.
    const exhaust = s.gain(0, engine);
    const exhaustTone = s.filter('lowpass', 500, 0.9, exhaust);
    const rasp = s.gain(0, engine);
    const raspBand = s.filter('bandpass', 1400, 0.8, rasp);
    const intake = s.gain(0, engine);
    const intakeBand = s.filter('bandpass', 500, 0.7, intake);
    const whine = s.gain(0, engine);
    this.engine = {
      exhaust, exhaustTone, rasp, raspBand, intake, intakeBand, whine,
      /** Each oscillator with its multiple of the crankshaft speed. */
      orders: [
        [s.tone('sawtooth', 45, exhaustTone, -4), 3], [s.tone('sawtooth', 45, exhaustTone, 5), 3],
        [s.tone('square', 22, s.gain(0.45, exhaustTone)), 1.5], [s.tone('triangle', 15, s.gain(0.6, exhaustTone)), 1],
        [s.tone('sawtooth', 90, raspBand, 3), 6], [s.tone('square', 135, s.gain(0.5, raspBand)), 9],
      ] as const,
      gear: s.tone('sine', 400, whine),
    };
    s.hiss(intakeBand, 0.8);

    const wind = s.gain(0, ambience);
    const windBand = s.filter('bandpass', 500, 0.6, wind);
    s.hiss(windBand);
    // Slow flutter, so that wind never sounds like a constant hiss.
    const flutter = s.gain(0, wind.gain);
    s.tone('sine', 5.3, flutter);
    const buffet = s.gain(0, ambience);
    s.hiss(s.filter('lowpass', 110, 1, buffet), 0.5);
    this.wind = { level: wind, band: windBand, flutter, buffet };

    const rain = s.gain(0, ambience);
    s.hiss(s.filter('highpass', 2600, 0.3, rain), 1.1);
    const patter = s.gain(0, ambience);
    s.hiss(s.filter('bandpass', 950, 2.5, patter), 0.33);
    const spray = s.gain(0, ambience);
    const sprayBand = s.filter('bandpass', 1800, 0.5, spray);
    s.hiss(sprayBand, 0.9);
    this.rain = { level: rain, patter, spray, sprayBand };

    const scrape = s.gain(0, effects);
    const scrapeBand = s.filter('bandpass', 2300, 5, scrape);
    s.hiss(scrapeBand);
    s.hiss(s.filter('bandpass', 3700, 9, scrape), 1.3);
    this.scrape = { level: scrape, band: scrapeBand };

    // Tyres at their limit: a squeal on dry ground, mostly hiss on a wet one.
    const squeal = s.gain(0, effects);
    const squealBand = s.filter('bandpass', 900, 9, squeal);
    s.tone('sawtooth', 640, squealBand);
    s.tone('sawtooth', 677, squealBand);
    s.hiss(squealBand, 0.9);
    const scrub = s.gain(0, effects);
    const scrubBand = s.filter('bandpass', 1500, 0.8, scrub);
    s.hiss(scrubBand, 0.7);
    // Tread on asphalt, always there while rolling.
    const tread = s.gain(0, ambience);
    s.hiss(s.filter('bandpass', 420, 0.7, tread), 0.5);
    this.slide = { squeal, squealBand, scrub, scrubBand, tread };

    for (let i = 0; i < VOICES; i++) {
      const pan = s.pan(effects);
      const level = s.gain(0, pan);
      const body = s.filter('lowpass', 420, 0.8, level);
      const tones = [s.tone('sawtooth', 70, body, i * 9), s.tone('sawtooth', 105, body, -i * 7)];
      s.hiss(s.gain(0.5, body), 0.6 + i * 0.1);
      this.voices.push({ car: null, level, pan, tones, body, ahead: true });
    }
  }

  /** Once per frame. `live` is false in menus and while paused: the car falls silent, the rain goes on. */
  update(sim: SimState, live: boolean, weather: Weather, dt: number): void {
    const now = this.synth.ctx.currentTime;
    const { player, feel } = sim;
    const to = (param: AudioParam, value: number, seconds = 0.06) => param.setTargetAtTime(value, now, seconds);
    const on = live ? 1 : 0;
    const speed = Math.abs(player.speed);

    const { engine, wind, rain } = this;
    // The crankshaft follows the simulation directly: gear changes, wheelspin and the limiter are all audible.
    const revs = Math.max(500, player.rpm) / 60;
    const high = clamp(player.rpm / player.redline, 0, 1.05);
    this.gas += (player.throttle * (player.gear === 0 ? 0.25 : 1) - this.gas) * (1 - Math.exp(-dt * 18));
    const { gas } = this;
    // At the limiter the ignition cuts in and out.
    const cut = player.rpm > player.redline && Math.floor(sim.time * 22) % 2 === 0 ? 0.35 : 1;
    for (const [osc, order] of engine.orders) to(osc.frequency, revs * order, 0.012);
    to(engine.exhaustTone.frequency, 260 + 900 * high + 2100 * gas * high, 0.03);
    to(engine.exhaust.gain, on * cut * (0.05 + 0.05 * high + 0.13 * gas), 0.025);
    to(engine.raspBand.frequency, 700 + 2200 * high, 0.03);
    to(engine.rasp.gain, on * cut * (0.006 + 0.09 * gas * high * high + 0.02 * high), 0.025);
    to(engine.intakeBand.frequency, 260 + 900 * high, 0.03);
    to(engine.intake.gain, on * (0.02 + 0.22 * gas * high), 0.04);
    // Straight-cut gears sing with the road speed.
    to(engine.gear.frequency, 180 + 26 * speed);
    to(engine.whine.gain, on * 0.012 * clamp(speed / 40, 0, 1) * (0.4 + 0.6 * gas));
    // Overrun: a few pops when the throttle shuts at high revs.
    if (live && this.lastGas > 0.6 && player.throttle < 0.2 && high > 0.55 && now - this.lastPop > 0.5) {
      this.lastPop = now;
      for (let i = 0; i < 4; i++) this.synth.burst(this.buses.engine, now + 0.08 + i * 0.085 * (1 + (i % 2) * 0.6), 0.07, 0.3, 420, 130, 1.1, 0.002);
    }
    if (live && player.gear === 0 && this.lastGear !== 0) this.synth.ping(this.buses.engine, now, 0.06, 0.12, 240, 90, 'triangle');
    this.lastGear = player.gear;
    this.lastGas = player.throttle;

    // Air grows with the square of speed; the ear hears it take over from the engine above 150 km/h.
    const air = clamp(speed / 80, 0, 1.1) ** 2;
    to(wind.level.gain, on * (0.03 * air + 0.95 * feel.speed ** 1.4));
    to(wind.flutter.gain, on * 0.16 * feel.speed);
    to(wind.band.frequency, 380 + 700 * air + 1300 * feel.speed);
    to(wind.buffet.gain, on * (0.15 * air + 0.6 * feel.speed));

    to(rain.level.gain, 0.035 * weather.rain * (1 + 0.4 * feel.speed), 0.4);
    to(rain.patter.gain, 0.05 * weather.rain * (live ? 1 + feel.speed : 0.6), 0.4);
    to(rain.spray.gain, on * weather.puddle * clamp(speed / 50, 0, 1.3) * 0.13, 0.04);
    to(rain.sprayBand.frequency, 1100 + 1800 * clamp(speed / 80, 0, 1));

    const { slide } = this;
    const sliding = player.wheels.reduce((sum, wheel) => sum + wheel.slip * Math.min(1.5, wheel.load), 0) / 4;
    const skid = clamp(sliding * 1.8, 0, 1) * clamp((speed + 4) / 12, 0, 1);
    const wet = clamp(weather.rain, 0, 1);
    to(slide.squeal.gain, on * skid * (0.3 - 0.22 * wet), 0.05);
    to(slide.squealBand.frequency, 760 + 260 * skid + 3 * speed);
    // Loose stones: a rush of them against the underside, and the tyres drone.
    const stones = weather.grit * clamp(speed / 30, 0, 1);
    to(slide.scrub.gain, on * (skid * (0.1 + 0.2 * wet) + 0.22 * stones), 0.05);
    to(slide.scrubBand.frequency, 900 + 22 * speed);
    to(slide.tread.gain, on * (0.16 * clamp(speed / 60, 0, 1.2) + 0.3 * stones));

    this.scraping *= Math.exp(-dt * 14);
    to(this.scrape.level.gain, on * clamp(this.scraping, 0, 1) * 0.5, 0.015);
    to(this.scrape.band.frequency, 1500 + 28 * speed);

    this.pass(sim, on, now);
    if (live) this.posts(player.s, player.x, feel.speed, speed, now);
  }

  private pass(sim: SimState, on: number, now: number): void {
    const { player } = sim;
    const near = sim.traffic
      .filter((c) => Math.abs(c.s - player.s) < 70)
      .sort((a, b) => Math.abs(a.s - player.s) - Math.abs(b.s - player.s))
      .slice(0, VOICES);
    // A car keeps its voice while it stays near, or its sound would jump.
    for (const voice of this.voices) if (voice.car && !near.includes(voice.car)) voice.car = null;
    for (const car of near) {
      if (this.voices.some((v) => v.car === car)) continue;
      const free = this.voices.find((v) => !v.car);
      if (free) {
        free.car = car;
        free.ahead = car.s > player.s;
      }
    }
    for (const voice of this.voices) {
      const { car } = voice;
      if (!car) {
        voice.level.gain.setTargetAtTime(0, now, 0.08);
        continue;
      }
      const ds = car.s - player.s;
      const dx = car.x - player.x;
      const distance = Math.hypot(ds, dx, 2);
      const approach = ((player.speed - car.speed) * ds) / distance;
      const doppler = clamp(1 + (1.6 * approach) / SOUND_SPEED, 0.7, 1.4);
      const heavy = (TRAFFIC_SPECS[car.type]?.mass ?? 1500) > 5000;
      const base = (heavy ? 44 : 72) + car.variant * 14 + car.speed * 0.6;
      voice.tones.forEach((osc, i) => osc.frequency.setTargetAtTime(base * (1 + i * 0.5) * doppler, now, 0.03));
      voice.body.frequency.setTargetAtTime((260 + 2600 / distance) * doppler, now, 0.03);
      voice.pan.pan.setTargetAtTime(clamp(dx / (3 + Math.abs(ds) * 0.35), -0.95, 0.95), now, 0.03);
      const level = car.wrecked ? 0.02 : heavy ? 0.42 : 0.26;
      voice.level.gain.setTargetAtTime((on * level * 4) / (4 + distance * 0.9 + distance * distance * 0.06), now, 0.04);
      const ahead = ds > 0;
      if (on && ahead !== voice.ahead) {
        const rush = clamp(Math.abs(player.speed - car.speed) / 45, 0, 1.2);
        const wide = heavy ? 1.6 : 1;
        if (rush > 0.12) this.whoosh(now, clamp(dx / 4, -1, 1), rush * 0.55 * wide * clamp(2.6 / Math.abs(dx || 1), 0.3, 1), 1200 + 1400 * rush, 0.3 * wide);
      }
      voice.ahead = ahead;
    }
  }

  /** Air pushed aside by something going by: rises for a moment, then falls in pitch. */
  private whoosh(at: number, side: number, level: number, from: number, seconds: number): void {
    const pan = this.synth.pan(this.buses.effects);
    pan.pan.value = clamp(side, -0.9, 0.9);
    this.synth.burst(pan, at, seconds, level, from, from * 0.3, 0.9, seconds * 0.25);
  }

  /** Lamp posts, alternating sides: the rhythm that tells speed even with closed eyes. */
  private posts(s: number, x: number, feel: number, speed: number, now: number): void {
    const post = Math.floor(s / (POST_SPACING / 2));
    if (post === this.lastPost) return;
    const jumped = Math.abs(post - this.lastPost) > 2;
    this.lastPost = post;
    if (jumped || feel < 0.08) return;
    const side = post % 2 === 0 ? -1 : 1;
    const distance = Math.abs(side * 7 - x);
    this.whoosh(now, side * 0.8, (0.2 * feel * 4) / (2 + distance), 700 + 14 * speed, clamp(9 / speed, 0.09, 0.3));
  }

  contact({ impact, slide, player, s }: GameEvents['game:contact'], sim: SimState): void {
    const now = this.synth.ctx.currentTime;
    const distance = player ? 0 : Math.abs(s - sim.player.s);
    if (distance > 80) return;
    const near = 1 / (1 + distance * 0.08);
    if (slide > 4) this.scraping = Math.max(this.scraping, clamp(slide / 45, 0.15, 1) * near);
    if (impact < 1.2 || now - this.lastHit < 0.09) return;
    this.lastHit = now;
    const force = clamp(impact / 22, 0.08, 1.2) * near;
    const { effects } = this.buses;
    const { synth } = this;
    // Body thump, crunching panels, then ringing metal and falling glass for the hard ones.
    synth.ping(effects, now, 0.32, 1.1 * force, 120, 32);
    synth.burst(effects, now, 0.14 + 0.25 * force, 1.3 * force, 1700, 260, 0.6);
    [311, 523, 787, 1240].forEach((f, i) => synth.ping(effects, now, 0.2 + 0.5 * force, 0.09 * force, f * (1 + ((i * 7) % 3) * 0.013), f * 0.98, 'triangle'));
    if (impact > 11) for (let i = 0; i < 7; i++) synth.burst(effects, now + 0.06 + i * 0.05 * (1 + (i % 3)), 0.09, 0.2 * force, 5200 + ((i * 1700) % 3900), 4200, 9);
  }

  /** The short, hollow knock of a plastic cone. */
  cone({ impact, player, s }: GameEvents['game:cone'], sim: SimState): void {
    const now = this.synth.ctx.currentTime;
    const distance = player ? 0 : Math.abs(s - sim.player.s);
    if (distance > 60 || now - this.lastCone < 0.05) return;
    this.lastCone = now;
    const force = clamp(0.25 + impact / 60, 0.25, 1) / (1 + distance * 0.12);
    const { effects } = this.buses;
    this.synth.ping(effects, now, 0.11, 0.5 * force, 230, 150, 'triangle');
    this.synth.burst(effects, now, 0.07, 0.8 * force, 780, 520, 4);
  }

  honk({ x, s }: GameEvents['game:honk'], sim: SimState): void {
    const now = this.synth.ctx.currentTime;
    const { player } = sim;
    const pan = this.synth.pan(this.buses.effects);
    pan.pan.value = clamp((x - player.x) / 8, -0.8, 0.8);
    const muffle = this.synth.filter('lowpass', 1900, 0.7, pan);
    const level = 0.16 / (1 + Math.abs(s - player.s) * 0.04);
    const doppler = s > player.s ? 1.05 : 0.93;
    for (const f of [392, 494]) this.synth.ping(muffle, now, 0.55, level, f * doppler, f * doppler * 0.97, 'sawtooth', 0.02);
  }

  /** A rising pair of notes, higher the longer the combo. */
  chime(combo: number): void {
    const now = this.synth.ctx.currentTime;
    const root = 660 * 2 ** (Math.min(combo, 9) / 12);
    this.synth.ping(this.buses.effects, now, 0.18, 0.07, root, root, 'triangle');
    this.synth.ping(this.buses.effects, now + 0.07, 0.3, 0.07, root * 1.5, root * 1.5, 'triangle');
  }
}
