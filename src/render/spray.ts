import { AdditiveBlending, InstancedBufferAttribute, Vector4, type IUniform } from 'three';
import { lerpState, type FrameInfo, type GameContext } from '../core/types';
import { HERO_ATTACH } from '../core/vehicleSpecs';
import { quadGeometry, type Particles } from './particles';
import { MAX_VEHICLES, type VehicleBoxes } from './vehicleBoxes';

const PUFFS = { low: 30, medium: 60, high: 110, ultra: 170 } as const;

/** Water thrown up behind the hover pods. Every puff is a function of time and the vehicle's place, so nothing is stored. */
export function createSpray(ctx: GameContext, particles: Particles, boxes: VehicleBoxes): (frame: FrameInfo) => void {
  const rng = ctx.rng.fork('spray');
  const perVehicle = PUFFS[ctx.quality.name];
  const count = perVehicle * MAX_VEHICLES;
  const puff = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) puff.set([Math.floor(i / perVehicle), rng.next(), rng.next(), rng.next()], i * 4);
  const geometry = quadGeometry();
  geometry.setAttribute('puff', new InstancedBufferAttribute(puff, 4));
  const { uTime, uRain } = ctx.uniforms;
  /** 0..1 water under each vehicle. */
  const wet = new Float32Array(MAX_VEHICLES);
  const uFeel: IUniform<number> = { value: 0 };
  particles.add('spray', 1, geometry, {
    uniforms: { uTime, uRain, uFeel, uPlace: { value: boxes.place }, uBox: { value: boxes.size }, uWet: { value: wet } },
    vertexShader: /* glsl */ `
      attribute vec4 puff;
      uniform float uTime;
      uniform float uFeel;
      uniform vec4 uPlace[${MAX_VEHICLES}];
      uniform vec4 uBox[${MAX_VEHICLES}];
      uniform float uWet[${MAX_VEHICLES}];
      varying vec2 vCorner;
      varying float vAlpha;
      varying float vRed;
      varying float vSeed;
      void main() {
        int id = int(puff.x + 0.5);
        vec4 place = uPlace[id];
        vec4 box = uBox[id];
        bool hero = id == 0;
        float life = 0.45 + 0.35 * puff.z;
        float clock = uTime / life + puff.y;
        float age = fract(clock);
        float seed = fract(puff.w + floor(clock) * 0.618);
        float side = fract(puff.w * 31.0) < 0.5 ? -1.0 : 1.0;
        float pace = clamp(box.w / 60.0, 0.0, 1.5);
        // Thrown outwards and up, then left behind as the air slows it down.
        float back = box.w * life * (age - 0.3 * age * age) * (hero ? 0.3 : 0.6);
        float out_ = box.x * (0.55 + 0.4 * seed) + age * (0.5 + 1.5 * fract(seed * 9.7)) * pace;
        vec3 local = vec3(side * out_, 0.12 + age * (0.35 + 1.3 * fract(seed * 5.3)) * pace, box.z * (hero ? 0.75 : 0.9) + back);
        vec3 p = vec3(place.x + local.x * place.w + local.z * place.z, local.y, place.y - local.x * place.z + local.z * place.w);
        float radius = (hero ? 0.2 : 0.3) + age * (hero ? 0.9 : 1.7) * (0.6 + 0.8 * seed);
        vec4 view = viewMatrix * vec4(p, 1.0);
        float far = -view.z;
        view.x += position.x * radius * 1.1;
        view.y += (position.y * 2.0 - 1.0) * radius;
        gl_Position = projectionMatrix * view;
        vCorner = vec2(position.x, position.y * 2.0 - 1.0);
        vSeed = seed;
        vAlpha = uWet[id] * pace * pace * smoothstep(0.0, 0.12, age) * (1.0 - age) * (1.0 - age);
        vAlpha *= smoothstep(1.0, 2.6, far) * smoothstep(110.0, 40.0, far) * (hero ? 0.2 + 0.3 * uFeel : 0.42);
        vRed = (1.0 - age) * (hero ? 0.35 : 0.6);
        if (vAlpha < 0.002) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec2 vCorner;
      varying float vAlpha;
      varying float vRed;
      varying float vSeed;
      uniform float uRain;
      void main() {
        float r = dot(vCorner, vCorner);
        float a = atan(vCorner.y, vCorner.x) + vSeed * 40.0;
        float ragged = 0.85 + 0.15 * sin(a * 2.0);
        float shape = exp(-r * 3.0 / ragged) - 0.05;
        if (shape <= 0.0) discard;
        vec3 color = mix(vec3(0.42, 0.42, 0.38), vec3(0.9, 0.25, 0.13), vRed * 0.6);
        gl_FragColor = vec4(color, shape * vAlpha * min(uRain, 1.4) * softness(0.35));
      }
    `,
  });

  const jets = createJets(ctx, particles);
  return (frame) => {
    const { player, traffic, feel } = frame.sim;
    geometry.instanceCount = boxes.count * perVehicle;
    uFeel.value = feel.speed;
    const under = (x: number, s: number) => {
      let sum = 0;
      for (let i = 0; i < 4; i++) sum += ctx.wetness.puddleAt(x, s - i * 1.5);
      return 0.35 + 0.65 * (sum / 4);
    };
    wet[0] = under(player.x, player.s);
    traffic.forEach((car, i) => {
      if (i + 1 < MAX_VEHICLES) wet[i + 1] = under(car.x, car.s);
    });
    jets(frame);
  };
}

/** The flare around the hero's two jets when the boost fires. */
function createJets(ctx: GameContext, particles: Particles): (frame: FrameInfo) => void {
  const geometry = quadGeometry();
  geometry.setAttribute('which', new InstancedBufferAttribute(new Float32Array([0, 1]), 1));
  geometry.instanceCount = 2;
  const places = [new Vector4(), new Vector4()];
  const uFire: IUniform<number> = { value: 0 };
  particles.add('jets', 3, geometry, {
    blending: AdditiveBlending,
    uniforms: { uJet: { value: places }, uFire, uTime: ctx.uniforms.uTime },
    vertexShader: /* glsl */ `
      attribute float which;
      uniform vec4 uJet[2];
      uniform float uFire;
      varying vec2 vCorner;
      void main() {
        vCorner = vec2(position.x, position.y * 2.0 - 1.0);
        vec4 view = viewMatrix * vec4(uJet[which < 0.5 ? 0 : 1].xyz, 1.0);
        view.xy += vCorner * vec2(1.5, 0.75) * (0.35 + 0.65 * uFire);
        gl_Position = uFire < 0.01 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * view;
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec2 vCorner;
      uniform float uFire;
      uniform float uTime;
      void main() {
        float flicker = 0.88 + 0.12 * sin(uTime * 91.0) * sin(uTime * 57.0);
        float r = length(vCorner * vec2(2.0, 1.0));
        float core = exp(-r * r * 9.0);
        // The horizontal smear of a wide-screen lens.
        float smear = exp(-abs(vCorner.y) * 26.0) * exp(-abs(vCorner.x) * 3.2);
        float edge = smoothstep(1.0, 0.6, max(abs(vCorner.x), abs(vCorner.y)));
        gl_FragColor = vec4(vec3(0.35, 0.8, 1.0) * (core * 1.3 + smear * 0.55) * uFire * flicker * edge * softness(0.15), 1.0);
      }
    `,
  });
  return (frame) => {
    const { player } = frame.sim;
    uFire.value = player.boost;
    const { s, x, yaw } = lerpState(player, frame.alpha);
    const z = ctx.space.toZ(s);
    (['thruster_L', 'thruster_R'] as const).forEach((name, i) => {
      const [px, py, pz] = HERO_ATTACH[name];
      places[i]!.set(x + px * Math.cos(yaw) + pz * Math.sin(yaw), py + player.bob - px * Math.sin(player.roll), z + pz * Math.cos(yaw) + 0.12, 1);
    });
  };
}
