import type { BufferGeometry, Material, Mesh, Object3D } from 'three';
import type { MakeStandIn, StandIn } from '../core/standIns';

interface Entry {
  readonly mesh: Mesh;
  readonly to: StandIn;
  /** What the mesh has of its own, while the stand-in is in place. */
  geometry: BufferGeometry;
  material: Material | Material[];
  visible: boolean;
}

/** Puts the stand-ins of core/standIns.ts in place for one pass, and takes them out again. */
export class StandIns {
  private on = false;
  private found: Entry[] | null = null;
  private applied = false;
  private readonly made = new WeakMap<Object3D, StandIn>();
  /** They are on the graphics card. Until then render has to draw everything once more. */
  sent = false;

  constructor(private readonly scene: Object3D) {}

  setOn(on: boolean): void {
    this.on = on;
  }

  get unsent(): boolean {
    return this.on && !this.sent;
  }

  sceneChanged(): void {
    this.found = null;
    this.sent = false;
  }

  /** False, and nothing done, while the option is off. Call restore() after the pass. */
  apply(): boolean {
    if (!this.on) return false;
    for (const entry of (this.found ??= this.find())) {
      const { mesh, to } = entry;
      entry.geometry = mesh.geometry;
      entry.material = mesh.material;
      entry.visible = mesh.visible;
      if (to === 'hidden') mesh.visible = false;
      else {
        if (to.geometry) mesh.geometry = to.geometry;
        if (to.material) mesh.material = to.material;
      }
    }
    this.applied = true;
    return true;
  }

  restore(): void {
    if (!this.applied) return;
    this.applied = false;
    for (const { mesh, geometry, material, visible } of this.found!) {
      mesh.geometry = geometry;
      mesh.material = material;
      mesh.visible = visible;
    }
  }

  private find(): Entry[] {
    const found: Entry[] = [];
    this.scene.traverse((object) => {
      const make = object.userData['standIn'] as MakeStandIn | undefined;
      if (!make) return;
      let to = this.made.get(object);
      if (to === undefined) this.made.set(object, (to = make()));
      const mesh = object as Mesh;
      found.push({ mesh, to, geometry: mesh.geometry, material: mesh.material, visible: mesh.visible });
    });
    return found;
  }
}
