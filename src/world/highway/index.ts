import { LinearMipmapLinearFilter, NoColorSpace, RepeatWrapping, SRGBColorSpace, Texture } from 'three';
import { fileUrl } from '../../core/download';
import type { GameContext, ParkedVehicle, WorldModule } from '../../core/types';
import { lerpState, pictureStands } from '../../core/types';
// Files only, no code: both maps use the same asphalt pictures.
import albedoUrl from '../assets/asphalt_albedo.webp';
import detailUrl from '../assets/asphalt_orm.webp';
import { SIM_DT } from '../../core/config';
import { loadConifers } from '../shared/conifers';
import { Forest, plantForest } from './forest';
import { speedCameras } from '../../core/speedCameras';
import { createFlashes } from './cameras';
import { createUniforms, MAX_CARS } from './glsl';
import { createGround, createGroundAt } from './ground';
import { TUNNEL, valleyTrees } from './landmarks';
import { createLamps } from './lamps';
import { createLight, weatherNamed } from './light';
import { junctions } from './ramps';
import { createRoadside } from './roadside';
import { crossSection, VIEW } from './section';
import { standingVehicles } from './shoulder';
import { createSky } from './sky';

const [asphaltAlbedo, asphaltDetail, conifers] = await Promise.all([load(albedoUrl, true), load(detailUrl, false), loadConifers()]);

async function load(url: string, srgb: boolean): Promise<Texture> {
  const response = await fetch(fileUrl(url));
  if (!response.ok) throw new Error(`Texture ${url}: HTTP ${response.status}`);
  const texture = new Texture(
    await createImageBitmap(await response.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none', imageOrientation: 'flipY' }),
  );
  texture.colorSpace = srgb ? SRGBColorSpace : NoColorSpace;
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.anisotropy = 16;
  texture.flipY = false;
  texture.needsUpdate = true;
  return texture;
}

/** Metres ahead at which the vehicles at the services appear, a few pixels in size. */
const PARKED_REACH = 1500;
/** Cars across the median whose headlights reach the road. */
const ONCOMING_BEAMS = 5;

/** The winter motorway: a closed route with two carriageways. Everything beside the road is built once for the whole lap. */
export function createWorld(ctx: GameContext): WorldModule {
  const { track, space } = ctx;
  const c = crossSection(track);
  const uniforms = createUniforms();
  const list = junctions(track, c);
  const groundAt = createGroundAt(track, c, list);
  const ground = createGround(ctx, track, c, uniforms, { asphaltAlbedo, asphaltDetail }, groundAt);
  const roadside = createRoadside(ctx, track, c, uniforms, ctx.rng.fork('highway'), list, ground, groundAt);

  const flash = createFlashes(ctx, track, speedCameras(track.id), uniforms, roadside.flash);

  const sky = createSky(ctx);
  const light = createLight(weatherNamed(new URLSearchParams(location.search).get('weather')), sky, uniforms);

  // Beside a bridge its embankment and road take the place of the trees.
  const clear = (s: number, _: -1 | 1, off: number) => off > 100 || !roadside.bridges.some((at) => Math.abs(at - s) < 34);
  const trees = plantForest(track, c, list, ctx.rng.fork('highway-forest'), ctx.quality.propDensity, groundAt, clear,
    valleyTrees(track, ctx.rng.fork('highway-valley'), 1600));
  const forest = new Forest(ctx, c.lap, trees, conifers, light.environment.shadows ? { value: light.environment.sun.direction } : null);
  const moveLamps = createLamps(ctx, c, uniforms.uHwLamps.value);

  const parked: ParkedVehicle[] = [];
  let parkedLap = Number.NaN;
  const services: ParkedVehicle[] = [];
  const standing = standingVehicles(track, parked);

  return {
    stats: { chunks: ground.strips.length },
    parked,
    oncoming: roadside.oncoming.vehicles,
    environment: light.environment,
    drawDistance: VIEW.ahead,
    update({ sim, alpha, time }) {
      const player = lerpState(sim.player, alpha);
      light.turn(space.heading);
      forest.update(player.s);
      // Those at the services, while they are in view: Vehicles draws whatever is on the list, however far away.
      const nearby = roadside.parked[0];
      const lapOf = nearby ? Math.round((player.s - nearby.s) / c.lap) : 0;
      const inView = nearby && player.s < nearby.s + lapOf * c.lap + 400 && player.s > nearby.s + lapOf * c.lap - PARKED_REACH;
      const changed = (inView ? lapOf : Number.NaN) !== parkedLap && !(Number.isNaN(parkedLap) && !inView);
      if (changed) {
        parkedLap = inView ? lapOf : Number.NaN;
        services.length = 0;
        if (inView) services.push(...roadside.parked.map((vehicle) => ({ ...vehicle, s: vehicle.s + lapOf * c.lap })));
      }
      standing(player.s, services, changed);
      moveLamps(player.s);
      flash(sim, alpha);
      const from = player.s - VIEW.behind;
      const lap = Math.floor(from / c.lap) * c.lap;
      for (const part of [...ground.strips, ...roadside.parts]) part.show(space.toZ(lap), from - lap);
      // The cones go by the time on screen, which lies between two steps while things move.
      const still = pictureStands(sim) || sim.cones.back > 0;
      roadside.cones.show(sim.cones, sim.time - sim.cones.back - (still ? 0 : (1 - alpha) * SIM_DT), Math.floor(from / c.lap));

      // The tunnel ahead, or the one just left, keeps out rain and snow.
      const nearest = Math.ceil((player.s - TUNNEL.to - 100) / c.lap) * c.lap;
      ctx.uniforms.uShelter.value.set(space.toZ(nearest + TUNNEL.to), space.toZ(nearest + TUNNEL.from));

      uniforms.uHwOrigin.value = track.wrap(space.originS);
      const cars = uniforms.uHwCars.value;
      cars[0]!.set(player.x, space.toZ(player.s), sim.player.brake, 1);
      let count = 1;
      for (const car of sim.traffic) {
        if (count === MAX_CARS - ONCOMING_BEAMS) break;
        const at = lerpState(car, alpha);
        if (at.s < player.s - 30 || at.s > player.s + 260) continue;
        cars[count++]!.set(at.x, space.toZ(at.s), Math.max(0, car.brake), Math.abs(at.yaw) > Math.PI / 2 ? -1 : 1);
      }
      uniforms.uHwCarCount.value = roadside.oncoming.update(time, player.s, (s) => space.toZ(s), cars, count);
    },
  };
}
