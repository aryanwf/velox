import { HemisphereLight, PerspectiveCamera, PointLight, Scene, type Light, type WebGLRenderer } from 'three';
import { describe, expect, it } from 'vitest';
import { createEnvironment } from '../../src/core/environment';
import type { GameContext } from '../../src/core/types';
import { MapShadows } from '../../src/render/mapShadows';

describe('MapShadows', () => {
  it('lets the pass that draws the shadow maps see every light, or all materials are worked out again after it', () => {
    const scene = new Scene();
    scene.add(new HemisphereLight(), new PointLight());
    const camera = new PerspectiveCamera();
    const counted: boolean[] = [];
    const renderer = {
      shadowMap: {},
      setRenderTarget: () => {},
      // As three.js picks the lights of a pass.
      render: () => scene.traverseVisible((o) => void ((o as Light).isLight && counted.push(o.layers.test(camera.layers)))),
    } as unknown as WebGLRenderer;
    const map = createEnvironment({ shadows: { mapSize: 1024, reach: [20, 90], softness: 0.05 } });
    const shadows = new MapShadows(renderer, { scene, camera, quality: { name: 'high' } } as unknown as GameContext, map);
    shadows.update();
    shadows.render();
    expect(counted).toEqual([true, true, true]);
  });
});
