import { BufferGeometry, Float32BufferAttribute, PlaneGeometry } from 'three';
import type { SurfaceExtension } from '../core/types';
import { around, bindZones, CITY_DRY, CITY_NOISE, CITY_RAINING, LAMP_LIGHT } from './glsl';

/** People on the pavement, steam and dripping water. All motion is worked out in the vertex shader. */

export const PEOPLE_ATTRIBUTES = ['aWalk', 'aDress'] as const;
export const AIR_ATTRIBUTES = ['aAir'] as const;

type Ring = readonly [y: number, rx: number, rz: number, x: number, z: number];
type Rgb = readonly [number, number, number];

/** Which joint a vertex hangs from. */
const LIMB = { body: 0, legL: 1, legR: 2, armL: 3, armR: 4, /** Only there while it rains. */ umbrella: 5, /** The same arm without an umbrella to hold. */ freeArm: 6 } as const;
/** Fixed colour, coat colour of the person, or trousers. */
const DYE = { own: 0, coat: 1, trousers: 2 } as const;

const SKIN: Rgb = [0.3, 0.19, 0.13];
const HAIR: Rgb = [0.02, 0.016, 0.014];
const SHOE: Rgb = [0.02, 0.02, 0.022];
const WHITE: Rgb = [1, 1, 1];

class Figure {
  private readonly position: number[] = [];
  private readonly color: number[] = [];
  private readonly part: number[] = [];

  private triangle(points: readonly (readonly number[])[], color: Rgb, limb: number, dye: number): void {
    for (const p of points) {
      this.position.push(p[0]!, p[1]!, p[2]!);
      this.color.push(...color);
      this.part.push(limb, dye);
    }
  }

  /** A skin over elliptical rings, from the lowest to the highest. */
  loft(rings: readonly Ring[], sides: number, color: Rgb, limb: number, dye: number): this {
    const points = rings.map(([y, rx, rz, x, z]) =>
      Array.from({ length: sides }, (_, i) => {
        const a = (i / sides) * Math.PI * 2;
        return [x + Math.sin(a) * rx, y, z + Math.cos(a) * rz];
      }),
    );
    for (let k = 0; k < points.length - 1; k++) {
      for (let i = 0; i < sides; i++) {
        const j = (i + 1) % sides;
        const [a, b, c, d] = [points[k]![i]!, points[k]![j]!, points[k + 1]![j]!, points[k + 1]![i]!];
        this.triangle([a, b, c], color, limb, dye);
        this.triangle([a, c, d], color, limb, dye);
      }
    }
    return this;
  }

  build(): BufferGeometry {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new Float32BufferAttribute(this.position, 3));
    geometry.setAttribute('color', new Float32BufferAttribute(this.color, 3));
    geometry.setAttribute('figure', new Float32BufferAttribute(this.part, 2));
    geometry.computeVertexNormals();
    return geometry;
  }
}

/** 1.78 m tall, walking towards -Z, feet at y = 0. */
export function personGeometry(umbrella: boolean): BufferGeometry {
  const f = new Figure();
  f.loft([[0.5, 0.2, 0.17, 0, 0.01], [0.95, 0.18, 0.13, 0, 0], [1.22, 0.21, 0.14, 0, 0], [1.42, 0.2, 0.11, 0, 0.01], [1.5, 0.07, 0.07, 0, 0]], 8, WHITE, LIMB.body, DYE.coat);
  f.loft([[1.47, 0.055, 0.055, 0, 0], [1.56, 0.075, 0.09, 0, -0.015], [1.65, 0.082, 0.1, 0, -0.01]], 7, SKIN, LIMB.body, DYE.own);
  f.loft([[1.6, 0.088, 0.095, 0, 0.02], [1.7, 0.095, 0.112, 0, 0.005], [1.77, 0.06, 0.07, 0, 0.005], [1.79, 0.002, 0.002, 0, 0.005]], 7, HAIR, LIMB.body, DYE.own);
  for (const [side, leg, arm] of [[-1, LIMB.legL, LIMB.armL], [1, LIMB.legR, LIMB.armR]] as const) {
    f.loft([[0.08, 0.05, 0.055, side * 0.09, 0], [0.48, 0.06, 0.065, side * 0.09, 0], [0.9, 0.085, 0.09, side * 0.09, 0]], 5, WHITE, leg, DYE.trousers);
    f.loft([[0, 0.05, 0.13, side * 0.09, -0.05], [0.07, 0.045, 0.1, side * 0.09, -0.03], [0.1, 0.01, 0.01, side * 0.09, 0]], 5, SHOE, leg, DYE.own);
    if (umbrella && side > 0) {
      f.loft([[1.1, 0.05, 0.05, 0.27, -0.03], [1.38, 0.055, 0.06, 0.23, 0]], 5, WHITE, LIMB.umbrella, DYE.coat);
      f.loft([[1.08, 0.045, 0.05, 0.26, -0.02], [1.2, 0.04, 0.045, 0.17, -0.24], [1.26, 0.03, 0.03, 0.15, -0.26]], 5, WHITE, LIMB.umbrella, DYE.coat);
    }
    f.loft([[0.78, 0.035, 0.04, side * 0.27, -0.02], [1.1, 0.045, 0.05, side * 0.26, 0], [1.4, 0.055, 0.06, side * 0.21, 0]], 5, WHITE, umbrella && side > 0 ? LIMB.freeArm : arm, DYE.coat);
  }
  if (umbrella) {
    const pole: Rgb = [0.05, 0.05, 0.05];
    f.loft([[1.15, 0.01, 0.01, 0.15, -0.25], [2.1, 0.01, 0.01, 0.1, -0.12]], 3, pole, LIMB.umbrella, DYE.own);
    const canopy: Rgb = [0.035, 0.037, 0.042];
    f.loft([[1.87, 0.56, 0.56, 0.1, -0.12], [2.0, 0.4, 0.4, 0.1, -0.12], [2.1, 0.005, 0.005, 0.1, -0.12]], 10, canopy, LIMB.umbrella, DYE.own);
    f.loft([[2.08, 0.005, 0.005, 0.1, -0.12], [1.98, 0.39, 0.39, 0.1, -0.12], [1.86, 0.55, 0.55, 0.1, -0.12]], 10, canopy, LIMB.umbrella, DYE.own);
  }
  return f.build();
}

/**
 * aWalk: phase 0..1, metres to each side of the middle of the walk, speed, step phase.
 * aDress: coat colour, brightness of the trousers.
 * People walk up and down their stretch along local z, so any placement of the street keeps them on the pavement.
 */
export const peopleExtension: SurfaceExtension = {
  key: 'city-people',
  patch(shader) {
    bindZones(shader);
    let vertex = around(
      shader.vertexShader,
      'beginnormal_vertex',
      '',
      /* glsl */ `
      float walkU = fract(aWalk.x + uTime * aWalk.z / (4.0 * aWalk.y + 0.001));
      float walkTurn = walkU < 0.5 ? 1.0 : -1.0;
      float walkMoves = step(0.05, aWalk.z);
      float stride = uTime * aWalk.z * 4.6 + aWalk.w * 6.28;
      float swing = sin(stride) * 0.52 * walkMoves;
      float limbAngle = figure.x < 0.5 ? 0.0 : figure.x < 1.5 ? swing : figure.x < 2.5 ? -swing : figure.x < 3.5 ? -swing * 0.8 : figure.x < 4.5 || figure.x > 5.5 ? swing * 0.8 : 0.0;
      float limbC = cos(limbAngle);
      float limbS = sin(limbAngle);
      objectNormal.yz = vec2(objectNormal.y * limbC - objectNormal.z * limbS, objectNormal.y * limbS + objectNormal.z * limbC);
      objectNormal.xz *= walkTurn;
      `,
    );
    vertex = around(
      vertex,
      'begin_vertex',
      '',
      /* glsl */ `
      float joint = figure.x > 2.5 ? 1.38 : 0.9;
      vec2 hung = vec2(transformed.y - joint, transformed.z);
      if (figure.x > 0.5) transformed.yz = vec2(joint + hung.x * limbC - hung.y * limbS, hung.x * limbS + hung.y * limbC);
      // Folded into one point inside the body.
      float raining = ${CITY_RAINING};
      if (figure.x > 4.5 && (figure.x < 5.5) != (raining > 0.5)) transformed = vec3(0.0, 1.2, 0.0);
      transformed.y += abs(cos(stride)) * 0.035 * walkMoves;
      transformed.x += 0.012 * sin(uTime * 0.7 + aWalk.w * 20.0) * transformed.y * (1.0 - walkMoves);
      transformed.xz *= walkTurn;
      transformed.z += (abs(walkU * 2.0 - 1.0) * 2.0 - 1.0) * aWalk.y;
      vCloth = figure.y < 0.5 ? color.rgb : figure.y < 1.5 ? aDress.rgb : vec3(aDress.a);
      `,
    );
    shader.vertexShader = `uniform float uTime;\nuniform float uWetness;\nattribute vec4 aWalk;\nattribute vec4 aDress;\nattribute vec2 figure;\nattribute vec3 color;\nvarying vec3 vCloth;\n${vertex}`;
    let fragment = around(shader.fragmentShader, 'map_fragment', 'diffuseColor.rgb = vCloth;');
    fragment = around(
      fragment,
      'emissivemap_fragment',
      /* glsl */ `
      vec3 personNormal = inverseTransformDirection(normal, viewMatrix);
      float personAway = distance(vNsrWorld, cameraPosition);
      totalEmissiveRadiance = diffuseColor.rgb * cityLampLight(vNsrStraight, nsrStraighten(personNormal), personAway);
      // Wet cloth catches the shop windows on one side and the haze behind.
      float personRim = pow(1.0 - clamp(dot(personNormal, normalize(cameraPosition - vNsrWorld)), 0.0, 1.0), 3.0);
      totalEmissiveRadiance += uNight * (vec3(0.08, 0.095, 0.12) * (0.4 + 0.6 * uWetness) * personRim + diffuseColor.rgb * vec3(0.5, 0.34, 0.18) * max(nsrStraighten(personNormal).x * sign(vNsrStraight.x), 0.0));`,
    );
    shader.fragmentShader = `uniform float uNight;\nvarying vec3 vCloth;\n${CITY_NOISE}\n${LAMP_LIGHT}\n${fragment}`;
  },
};

export const airGeometry = (): BufferGeometry => new PlaneGeometry(1, 1).translate(0, 0.5, 0);

/** aAir: kind (0 steam, 1 drips), seed, width, height. Steam turns towards the camera; drips hang along the wall. */
export const airExtension: SurfaceExtension = {
  key: 'city-air',
  patch(shader) {
    const vertex = around(
      shader.vertexShader,
      'begin_vertex',
      '',
      /* glsl */ `
      vec3 airAt = instanceMatrix[3].xyz;
      // Turned to the camera as drawn, then back by the heading of the road, which is added afterwards.
      NsrRoad airRoad = nsrRoad((modelMatrix * vec4(airAt, 1.0)).z);
      vec2 airFrom = cameraPosition.xz - airRoad.at - airAt.x * vec2(airRoad.turn.y, airRoad.turn.x);
      airFrom = vec2(airFrom.x * airRoad.turn.y + airFrom.y * airRoad.turn.x, airFrom.y * airRoad.turn.y - airFrom.x * airRoad.turn.x);
      vec2 airView = normalize(airFrom + vec2(0.001));
      vec3 airRight = aAir.x < 0.5 ? transpose(mat3(instanceMatrix)) * vec3(airView.y, 0.0, -airView.x) : vec3(0.0, 0.0, 1.0);
      transformed = airRight * position.x * aAir.z + vec3(0.0, position.y * aAir.w, 0.0);
      vAir = vec4(position.x + 0.5, position.y, aAir.xy);
      vAirSize = aAir.zw;
      `,
    );
    shader.vertexShader = `attribute vec4 aAir;\nvarying vec4 vAir;\nvarying vec2 vAirSize;\n${vertex}`;
    let fragment = around(
      shader.fragmentShader,
      'map_fragment',
      /* glsl */ `
      vec2 airUv = vAir.xy;
      vec3 airGlow;
      float airNear = smoothstep(2.0, 7.0, distance(vNsrWorld, cameraPosition));
      if (vAir.z < 0.5) {
        // Two layers of rolling noise, thinner and wider towards the top.
        float rise = uTime * 0.55;
        vec2 p = vec2((airUv.x - 0.5) * vAirSize.x, airUv.y * vAirSize.y);
        p.x += 0.35 * airUv.y * sin(uTime * 0.6 + vAir.w * 9.0);
        float puff = cityNoise(vec2(p.x * 1.6 + vAir.w * 17.0, p.y * 1.1 - rise * 1.6)) * 0.6
          + cityNoise(vec2(p.x * 3.7 - 5.0, p.y * 2.3 - rise * 2.9 + vAir.w * 31.0)) * 0.4;
        float spread = mix(0.17, 0.5, smoothstep(0.0, 0.8, airUv.y));
        float shape = smoothstep(spread, spread * 0.25, abs(airUv.x - 0.5)) * smoothstep(0.0, 0.05, airUv.y) * smoothstep(1.0, 0.25, airUv.y);
        diffuseColor.a = 0.9 * shape * smoothstep(0.2, 0.7, puff) * airNear * (1.0 - 0.6 * ${CITY_DRY});
        airGlow = mix(vec3(0.2, 0.235, 0.28), vec3(0.13, 0.15, 0.18), airUv.y);
      } else {
        // Drops that let go of the edge at their own moment and speed up as they fall.
        float column = floor(airUv.x * vAirSize.x * 7.0);
        vec4 drop = cityHash4(vec2(column, vAir.w * 71.0));
        float fall = fract(uTime * (0.7 + 0.5 * drop.x) + drop.y);
        float y = 1.0 - fall * fall * 1.15;
        float across = abs(fract(airUv.x * vAirSize.x * 7.0) - 0.5) / 7.0;
        float streak = smoothstep(0.008, 0.003, across) * step(y, airUv.y) * step(airUv.y, y + 0.05 + 0.09 * fall);
        diffuseColor.a = 0.5 * streak * step(drop.z, 0.6) * airNear * ${CITY_RAINING};
        airGlow = vec3(0.34, 0.38, 0.43);
      }
      // By day steam is lit by the sky; at night its glow stands for the lamps.
      diffuseColor.rgb = vec3(0.7 * (1.0 - uNight));
      if (diffuseColor.a < 0.004) discard;`,
    );
    fragment = around(fragment, 'emissivemap_fragment', 'totalEmissiveRadiance = airGlow * uNight;');
    shader.fragmentShader = `uniform float uNight;\nvarying vec4 vAir;\nvarying vec2 vAirSize;\n${CITY_NOISE}\n${fragment}`;
  },
};
