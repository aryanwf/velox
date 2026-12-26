import { LinearMipmapLinearFilter, NoColorSpace, RepeatWrapping, SRGBColorSpace, Texture } from 'three';
import type { GameContext, WorldModule } from '../../core/types';
import { lerpState } from '../../core/types';
// Files only, no code: both maps use the same asphalt pictures.
import albedoUrl from '../assets/asphalt_albedo.webp';
import detailUrl from '../assets/asphalt_orm.webp';
import { createUniforms, MAX_CARS } from './glsl';
import { createGround } from './ground';
import { crossSection, VIEW } from './section';

const [asphaltAlbedo, asphaltDetail] = await Promise.all([load(albedoUrl, true), load(detailUrl, false)]);

async function load(url: string, srgb: boolean): Promise<Texture> {
  const response = await fetch(url);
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

/** The winter motorway: a closed route with two carriageways. Everything beside the road is built once for the whole lap. */
export function createWorld(ctx: GameContext): WorldModule {
  const { track, space, camera } = ctx;
  const c = crossSection(track);
  const uniforms = createUniforms();
  const strips = createGround(ctx, track, c, uniforms, { asphaltAlbedo, asphaltDetail });
  camera.far = VIEW.ahead + 800;

  return {
    stats: { chunks: strips.length },
    update({ sim, alpha }) {
      const player = lerpState(sim.player, alpha);
      const from = player.s - VIEW.behind;
      const lap = Math.floor(from / c.lap) * c.lap;
      for (const strip of strips) strip.show(space.toZ(lap), from - lap);

      uniforms.uHwOrigin.value = track.wrap(space.originS);
      const cars = uniforms.uHwCars.value;
      cars[0]!.set(player.x, space.toZ(player.s), sim.player.brake, 1);
      let count = 1;
      for (const car of sim.traffic) {
        if (count === MAX_CARS) break;
        const at = lerpState(car, alpha);
        if (at.s < player.s - 30 || at.s > player.s + 260) continue;
        cars[count++]!.set(at.x, space.toZ(at.s), Math.max(0, car.brake), Math.abs(at.yaw) > Math.PI / 2 ? -1 : 1);
      }
      uniforms.uHwCarCount.value = count;
    },
  };
}
