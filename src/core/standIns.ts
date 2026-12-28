import type { BufferGeometry, Material } from 'three';

/**
 * What the road mirror and the street reflections may draw in place of a mesh while the option `simple` is on (see
 * trials.ts). Only those two passes use it: the picture itself and the shadows are drawn from the mesh as it is.
 * A new geometry needs the same attributes as the old one; `hidden` leaves the mesh out.
 */
export type StandIn = { readonly geometry?: BufferGeometry; readonly material?: Material } | 'hidden';

/** Put on `mesh.userData.standIn`. Asked when the option is first on, so that nothing is built without it. */
export type MakeStandIn = () => StandIn;
