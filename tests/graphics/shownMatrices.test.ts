import { BoxGeometry, Color, Group, Mesh, MeshBasicMaterial, PerspectiveCamera, Scene, Vector2, type Matrix4, type Object3D } from 'three';
import { describe, expect, it } from 'vitest';
import { trackPoint } from '../../src/core/track';
import { lerpState, type GameContext } from '../../src/core/types';
import { updateShownMatrices } from '../../src/render/shownMatrices';
import { createGarage } from '../../src/vehicles/garage';
import { LooseParts } from '../../src/vehicles/looseParts';
import { standOnRoad } from '../../src/vehicles/stance';
import { InstanceList, Pool } from '../../src/world/pools';
import { longDrive, type Moment } from '../longDrive';

const box = () => new Mesh(new BoxGeometry(1.8, 0.4, 0.6).translate(0, 0.4, -2), new MeshBasicMaterial());

/** A scene made the way the game's is: cars of which one shows, pools of instances, the showroom, a camera. */
function stage(space: GameContext['space'], track: GameContext['track']) {
  const scene = new Scene();
  scene.matrixWorldAutoUpdate = false;
  const material = new MeshBasicMaterial();
  const ctx = { scene, space, surfaces: { standard: () => new MeshBasicMaterial() }, uniforms: { uIndoors: { value: 0 } } } as unknown as GameContext;

  const hero = new Group();
  const cars = [0, 1, 2].map(() => {
    const body = new Group();
    const nodes = new Map<string, Object3D[]>();
    for (const name of ['frontBumper_stock', 'rearBumper_stock', 'spoiler_stock', 'hood_stock', 'rims_stock']) {
      const node = box();
      node.position.set(name.startsWith('rear') ? 0.1 : -0.1, 0.2, name.startsWith('rear') ? 4 : 0);
      node.add(new Group().add(box()));
      body.add(node);
      nodes.set(name, [node]);
    }
    hero.add(body);
    return { body, nodes, loose: new LooseParts(nodes) };
  });
  scene.add(hero);
  // A kind of object with its own way of updating. On the car, which the showroom does not hide.
  const camera = new PerspectiveCamera();
  hero.add(camera);
  const pools = [3, 6].map((reach) => new Pool(scene, new BoxGeometry(), material, 0, 4, reach, []));
  const others = [0, 1, 2, 3].map(() => {
    const mesh = box();
    mesh.add(new Group().add(box()));
    scene.add(mesh);
    return mesh;
  });
  const pool = { uGlow: { value: new Color(0) }, uGlowBox: { value: new Vector2(1, 2.3) } };
  const garage = createGarage(ctx, { value: 0 }, { value: hero.matrix.clone() }, pool, () => ({ eye: [-0.3, 1, 0.2], drop: 0 }));
  const road = trackPoint();
  const list = new InstanceList(0);

  /** What a frame does before the picture is drawn. */
  function play({ frame: { sim, alpha, time }, index }: Moment): void {
    const { player } = sim;
    const { s, x, yaw } = lerpState(player, alpha);
    const chosen = Math.floor(index / 700) % cars.length;
    cars.forEach(({ body }, i) => (body.visible = i === chosen));
    const { grade, bank } = track.sample(s, road);
    standOnRoad(hero, x, space.toZ(s), grade, bank, { yaw, pitch: player.pitch, roll: player.roll, bob: player.bob });
    // Hidden cars keep their parts where they were left, and have them back when they are chosen again.
    cars[chosen]!.loose.update(player.hits ?? [], player.speed, time);
    cars[chosen]!.body.children[4]!.rotation.x = player.wheels[0]!.spin;
    cars[chosen]!.body.children[3]!.visible = index % 190 < 60;

    pools.forEach((pool, p) => {
      if (index % 97 === 0) {
        list.clear();
        for (let i = 0; i < (index / 97 + p) % 3; i++) list.add(i, 0, -i, 1, 1, 1);
        pool.begin(s);
        pool.appendChunk(0, list, 0);
        pool.commit();
      }
      pool.placeFor((at) => space.toZ(at));
    });
    others.forEach((mesh, i) => {
      mesh.visible = (index + i * 40) % 300 < 120;
      const car = sim.traffic[i]!;
      mesh.position.set(car.x, car.bob, space.toZ(car.s));
      mesh.rotation.set(car.pitch, car.yaw, -car.roll);
    });
    // Moved to another parent while it is out of sight, and back again.
    const mover = others[0]!.children[0]!;
    if (index % 500 === 250) others[1]!.add(mover);
    if (index % 500 === 0) others[0]!.add(mover);
    camera.position.set(x, 2, space.toZ(s - 6));
    camera.lookAt(x, 1, space.toZ(s + 10));

    if (index % 1100 === 400) garage.enter();
    if (index % 1100 === 640) garage.exit();
    garage.orbit(index / 90, 0.2, 6);
    garage.pose(hero);
    garage.aim(camera);
  }

  return { scene, hero, camera, play };
}

/** Every object that the renderer goes through, with its world matrix. */
function shown(object: Object3D, out: [Object3D, Matrix4][] = []): [Object3D, Matrix4][] {
  out.push([object, object.matrixWorld]);
  for (const child of object.children) if (child.visible) shown(child, out);
  return out;
}

describe('matrices of what is shown', () => {
  it('are those of working out every matrix, through a long drive', () => {
    const drive = longDrive('lantern-mile');
    const [ours, three] = [stage(drive.space, drive.track), stage(drive.space, drive.track)];
    let compared = 0;
    let left = 0;
    for (const moment of drive.frames()) {
      ours.play(moment);
      three.play(moment);
      // What hero.ts and garage.ts need before the picture: the car itself.
      ours.hero.updateWorldMatrix(false, false);
      three.hero.updateMatrixWorld();
      expect(ours.hero.matrixWorld.equals(three.hero.matrixWorld)).toBe(true);
      updateShownMatrices(ours.scene);
      three.scene.updateMatrixWorld();
      const a = shown(ours.scene);
      const b = shown(three.scene);
      expect(a.length).toBe(b.length);
      for (let i = 0; i < a.length; i++) {
        const [got, wanted] = [a[i]![1].elements, b[i]![1].elements];
        for (let k = 0; k < 16; k++) {
          if (got[k] !== wanted[k]) expect.fail(`frame ${moment.index}, ${moment.part}: ${a[i]![0].type} ${i} is out of date`);
        }
      }
      expect(ours.camera.matrixWorldInverse.equals(three.camera.matrixWorldInverse)).toBe(true);
      compared += a.length;
      left += ours.scene.getObjectsByProperty('isObject3D', true).length - a.length;
    }
    // Both happened a lot, or the drive shows nothing.
    expect(compared).toBeGreaterThan(50_000);
    expect(left).toBeGreaterThan(50_000);
  });
});
