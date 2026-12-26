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
  private boosting = false;
  private lastHit = -1;
  private scraping = 0;
  /** Smoothed turbine speed, 0..1.3. */
  private spin = 0.3;

  constructor(
    private readonly synth: Synth,
    private readonly buses: Buses,
  ) {
    const s = synth;
    const { engine, effects, ambience } = buses;

    // Jets: a low growl, a turbine whine above it, and roaring air. The pods add a steady hum.
    const growl = s.gain(0, engine);
    const growlTone = s.filter('lowpass', 300, 1.5, growl);
    const whine = s.gain(0, engine);
    const roar = s.gain(0, engine);
    const roarBand = s.filter('bandpass', 300, 0.5, roar);
    const hum = s.gain(0, engine);
    this.engine = {
      growl, growlTone, whine, roar, roarBand, hum,
      saws: [s.tone('sawtooth', 55, growlTone, -7), s.tone('sawtooth', 55, growlTone, 8), s.tone('square', 27.5, growlTone)],
      whines: [s.tone('sine', 600, whine), s.tone('triangle', 906, s.gain(0.35, whine))],
      hums: [s.tone('triangle', 92, hum), s.tone('sine', 184, hum, 5)],
    };
    s.hiss(roarBand, 0.8);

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

    // The pods' field losing its hold in a slide: a strained electric growl.
    const slide = s.gain(0, effects);
    const slideBand = s.filter('bandpass', 700, 3, slide);
    s.tone('sawtooth', 118, slideBand);
    s.tone('sawtooth', 123, slideBand);
    s.hiss(slideBand, 0.7);
    this.slide = { level: slide, band: slideBand };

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

    const wanted = 0.22 + 0.45 * clamp(speed / 70, 0, 1.2) + 0.3 * player.thrust + 0.25 * player.boost;
    this.spin += (wanted - this.spin) * (1 - Math.exp(-dt * 5));
    const { spin, engine, wind, rain } = this;
    // Bumps load the pods, and the engine note strains with them.
    const load = player.pods.reduce((sum, pod) => sum + pod.load, 0) / Math.max(1, player.pods.length);
    const strain = clamp((load - 1) * 0.06, -0.05, 0.08);
    const pitch = 38 + 78 * spin * (1 + strain);
    engine.saws.forEach((osc, i) => to(osc.frequency, i === 2 ? pitch / 2 : pitch));
    to(engine.growlTone.frequency, 160 + 900 * player.thrust * spin + 900 * player.boost);
    to(engine.growl.gain, on * (0.045 + 0.075 * player.thrust + 0.07 * feel.speed + 0.08 * player.boost));
    const whine = 420 + 1500 * spin ** 1.4;
    to(engine.whines[0]!.frequency, whine);
    to(engine.whines[1]!.frequency, whine * 1.51);
    to(engine.whine.gain, on * (0.008 + 0.022 * feel.speed + 0.012 * player.thrust));
    to(engine.roarBand.frequency, 220 + 700 * spin + 500 * player.boost);
    to(engine.roar.gain, on * (0.04 + 0.35 * player.thrust * (0.25 + feel.speed) + 0.45 * player.boost));
    engine.hums.forEach((osc, i) => to(osc.frequency, (88 + 26 * clamp(speed / 70, 0, 1)) * (i + 1) * (1 + strain)));
    to(engine.hum.gain, on * 0.05 * clamp(load, 0.4, 2));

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

    const skid = clamp((Math.abs(player.slip) - 0.09) / 0.35, 0, 1) * clamp(speed / 15, 0, 1);
    to(this.slide.level.gain, on * skid * 0.16);
    to(this.slide.band.frequency, 450 + 25 * speed);

    this.scraping *= Math.exp(-dt * 14);
    to(this.scrape.level.gain, on * clamp(this.scraping, 0, 1) * 0.5, 0.015);
    to(this.scrape.band.frequency, 1500 + 28 * speed);

    if (live && player.boost > 0.3 && !this.boosting) this.ignite(now);
    this.boosting = player.boost > 0.3;
    this.pass(sim, on, now);
    if (live) this.posts(player.s, player.x, feel.speed, speed, now);
  }

  private ignite(at: number): void {
    const { engine } = this.buses;
    this.synth.burst(engine, at, 0.9, 0.7, 180, 1500, 0.7, 0.05);
    this.synth.ping(engine, at, 0.55, 0.6, 95, 34);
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

  nearMiss({ combo }: GameEvents['game:nearMiss']): void {
    const now = this.synth.ctx.currentTime;
    const root = 660 * 2 ** (Math.min(combo, 9) / 12);
    this.synth.ping(this.buses.effects, now, 0.18, 0.07, root, root, 'triangle');
    this.synth.ping(this.buses.effects, now + 0.07, 0.3, 0.07, root * 1.5, root * 1.5, 'triangle');
  }
}
